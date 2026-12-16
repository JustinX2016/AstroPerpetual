// Package rfq implements an indicative / Ed25519-signed off-chain RFQ quoter
// compatible with AstroPerp's ASTROPERP_RFQ_V1 domain-separated quote digest.
package rfq

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math/big"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/astroperpetual/offchain/pkg/oracle"
)

const (
	DomainV1              = "ASTROPERP_RFQ_V1"
	maxQuoteBodyBytes     = 16 << 10
	defaultSpreadBps      = uint64(4)
	defaultQuoteTTL       = 15 * time.Second
	defaultMaxQuoteUSD    = uint64(500_000) * 100_000_000 // $500K (1e8)
	defaultCacheTTL       = 15 * time.Second
	maxAllowedSpreadBps   = uint64(250)
	maxAllowedOracleDevBp = uint64(500)
	maxRateBuckets        = 8192
	gnoAddrPattern        = `^g1[0-9a-z]{38}$`
)

var (
	gnoAddrRE = regexp.MustCompile(gnoAddrPattern)
	priceScale = big.NewInt(100_000_000)
)

type GnoReader interface {
	QEvalJSON(ctx context.Context, expr string, dst any) error
	QEval(ctx context.Context, expr string) (string, error)
}

type MarketMeta struct {
	MarketID        string `json:"market_id"`
	FeedID          string `json:"feed_id"`
	QuoteFeedID     string `json:"quote_feed_id"`
	IsRatio         bool   `json:"is_ratio"`
	MinOrderSizeUSD uint64 `json:"min_order_size_usd"`
	MaxLegSkewSec   int64  `json:"max_leg_skew_sec"`
	Paused          bool   `json:"paused"`
}

type EngineSnapshot struct {
	ChainID           string `json:"chain_id"`
	RFQEnabled        bool   `json:"rfq_enabled"`
	RFQTakerFeeBps    uint64 `json:"rfq_taker_fee_bps"`
	RFQMakerFeeBps    uint64 `json:"rfq_maker_fee_bps"`
	RFQMaxOracleDevBp uint64 `json:"rfq_max_oracle_dev_bps"`
}

type Config struct {
	ChainID            string
	EngineRealm        string
	AusdcRealm         string
	MakerAddress       string
	PrivateKeyHex      string
	SpreadBps          uint64
	QuoteTTL           time.Duration
	MaxSizeUSD         uint64
	MaxOpenNotionalUSD uint64
	MakerCollateralBps uint64
	APIKey             string
	TrustedProxies     string
	CORSOrigin         string
	NowFunc            func() time.Time
}

type rateBucket struct {
	tokens float64
	last   time.Time
}

type openQuoteEntry struct {
	expiry  int64
	sizeUSD uint64
}

type Service struct {
	cfg         Config
	rpc         GnoReader
	ora         *oracle.Client
	privKey     ed25519.PrivateKey
	pubKeyHex   string
	signed      bool
	nonce       atomic.Uint64
	nowFn       func() time.Time
	trustedNets []*net.IPNet

	cacheFetchMu sync.Mutex
	cacheMu      sync.Mutex
	cachedAt     time.Time
	cachedEng    EngineSnapshot
	cachedMkts   map[string]MarketMeta
	hasCache     bool

	makerVerifyMu       sync.RWMutex
	makerPubKeyVerified bool
	makerVerifyChecked  time.Time
	makerAusdcBalance   uint64
	makerAusdcAllowance uint64
	makerVerifyErr      string

	openQuotesMu sync.Mutex
	openQuotes   []openQuoteEntry

	inFlight    chan struct{}
	rateMu      sync.Mutex
	rateBuckets map[string]*rateBucket

	quotesIssued atomic.Uint64
	quoteErrors  atomic.Uint64
	rateLimited  atomic.Uint64
	authRejected atomic.Uint64
}

type QuoteRequest struct {
	MarketID        string `json:"market_id"`
	TakerIsBuy      bool   `json:"taker_is_buy"`
	FillSizeUSD     uint64 `json:"fill_size_usd"`
	TakerReduceOnly bool   `json:"taker_reduce_only"`
	BoundTaker      string `json:"bound_taker"`
}

type QuoteResponse struct {
	Signed             bool   `json:"signed"`
	Indicative         bool   `json:"indicative"`
	ChainID            string `json:"chain_id"`
	EngineRealm        string `json:"engine_realm"`
	MarketID           string `json:"market_id"`
	Maker              string `json:"maker"`
	MakerIsBuy         bool   `json:"maker_is_buy"`
	MakerReduceOnly    bool   `json:"maker_reduce_only"`
	MakerCollateralBps uint64 `json:"maker_collateral_bps"`
	QuotePrice         uint64 `json:"quote_price"`
	OraclePrice        uint64 `json:"oracle_price"`
	SpreadBps          uint64 `json:"spread_bps"`
	MaxSizeUSD         uint64 `json:"max_size_usd"`
	MinSizeUSD         uint64 `json:"min_size_usd"`
	Nonce              uint64 `json:"nonce"`
	Expiry             int64  `json:"expiry"`
	TTLSec             int64  `json:"ttl_sec"`
	BoundTaker         string `json:"bound_taker"`
	DigestHex          string `json:"digest_hex"`
	SigHex             string `json:"sig_hex"`
	TakerFeeBps        uint64 `json:"taker_fee_bps"`
	MakerFeeBps        uint64 `json:"maker_fee_bps"`
	MaxOracleDevBps    uint64 `json:"max_oracle_dev_bps"`
	PackedFeedObs      string `json:"packed_feed_obs"`
}

// QuoteDigest computes the exact SHA-256 domain-separated digest matching
// engine.RFQQuoteDigest in gno/r/astroperp/engine/rfq.gno.
func QuoteDigest(
	chainID string,
	enginePkgPath string,
	marketID string,
	maker string,
	makerIsBuy bool,
	makerReduceOnly bool,
	makerCollateralBps uint64,
	quotePrice uint64,
	maxSizeUSD uint64,
	minSizeUSD uint64,
	nonce uint64,
	expiry int64,
	boundTaker string,
) []byte {
	sideStr := "SELL"
	if makerIsBuy {
		sideStr = "BUY"
	}
	msg := DomainV1 + "|" +
		chainID + "|" +
		enginePkgPath + "|" +
		marketID + "|" +
		maker + "|" +
		sideStr + "|" +
		strconv.FormatBool(makerReduceOnly) + "|" +
		strconv.FormatUint(makerCollateralBps, 10) + "|" +
		strconv.FormatUint(quotePrice, 10) + "|" +
		strconv.FormatUint(maxSizeUSD, 10) + "|" +
		strconv.FormatUint(minSizeUSD, 10) + "|" +
		strconv.FormatUint(nonce, 10) + "|" +
		strconv.FormatInt(expiry, 10) + "|" +
		boundTaker
	sum := sha256.Sum256([]byte(msg))
	out := make([]byte, len(sum))
	copy(out, sum[:])
	return out
}

// LoadKeyHexFile reads a 32-byte seed or 64-byte Ed25519 private key in hex
// from a dedicated secret file, rejecting world-readable files on Unix.
func LoadKeyHexFile(path string) (string, error) {
	clean := filepath.Clean(strings.TrimSpace(path))
	if clean == "" || clean == "." {
		return "", errors.New("rfq: empty key file path")
	}
	info, err := os.Stat(clean)
	if err != nil {
		return "", fmt.Errorf("rfq: stat key file: %w", err)
	}
	if !info.Mode().IsRegular() {
		return "", fmt.Errorf("rfq: key file %s is not a regular file", clean)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm()&0o077 != 0 {
		return "", fmt.Errorf("rfq: key file %s must have 0600/0400 permissions", clean)
	}
	raw, err := os.ReadFile(clean)
	if err != nil {
		return "", fmt.Errorf("rfq: read key file: %w", err)
	}
	trimmed := strings.TrimPrefix(strings.TrimSpace(string(raw)), "0x")
	trimmed = strings.TrimPrefix(trimmed, "0X")
	if _, err := parseEd25519Hex(trimmed); err != nil {
		return "", err
	}
	return trimmed, nil
}

func parseEd25519Hex(hexStr string) (ed25519.PrivateKey, error) {
	norm := strings.TrimSpace(hexStr)
	norm = strings.TrimPrefix(norm, "0x")
	norm = strings.TrimPrefix(norm, "0X")
	raw, err := hex.DecodeString(norm)
	if err != nil {
		return nil, fmt.Errorf("rfq: invalid private key hex: %w", err)
	}
	switch len(raw) {
	case ed25519.SeedSize:
		return ed25519.NewKeyFromSeed(raw), nil
	case ed25519.PrivateKeySize:
		pk := make(ed25519.PrivateKey, ed25519.PrivateKeySize)
		copy(pk, raw)
		return pk, nil
	default:
		return nil, fmt.Errorf("rfq: expected %d-byte seed or %d-byte private key, got %d bytes", ed25519.SeedSize, ed25519.PrivateKeySize, len(raw))
	}
}

func NewService(cfg Config, rpc GnoReader, ora *oracle.Client) (*Service, error) {
	if strings.TrimSpace(cfg.ChainID) == "" {
		cfg.ChainID = "onyx-1"
	}
	if strings.TrimSpace(cfg.EngineRealm) == "" {
		return nil, errors.New("rfq: engine realm is required")
	}
	if cfg.SpreadBps == 0 {
		cfg.SpreadBps = defaultSpreadBps
	}
	if cfg.SpreadBps > maxAllowedSpreadBps {
		cfg.SpreadBps = maxAllowedSpreadBps
	}
	if cfg.QuoteTTL <= 0 {
		cfg.QuoteTTL = defaultQuoteTTL
	}
	if cfg.MaxSizeUSD == 0 {
		cfg.MaxSizeUSD = defaultMaxQuoteUSD
	}
	if cfg.MakerCollateralBps == 0 {
		cfg.MakerCollateralBps = 2000 // 20% collateralization = 5x leverage
	}
	nowFn := cfg.NowFunc
	if nowFn == nil {
		nowFn = time.Now
	}

	var priv ed25519.PrivateKey
	var pubHex string
	signed := false
	keyHex := strings.TrimSpace(cfg.PrivateKeyHex)
	maker := strings.TrimSpace(cfg.MakerAddress)
	if keyHex != "" || maker != "" {
		if keyHex == "" || !gnoAddrRE.MatchString(maker) {
			return nil, errors.New("rfq: signed mode requires both valid -maker g1 address and Ed25519 private key")
		}
		var err error
		priv, err = parseEd25519Hex(keyHex)
		if err != nil {
			return nil, err
		}
		pub := priv.Public().(ed25519.PublicKey)
		pubHex = hex.EncodeToString(pub)
		signed = true
	}

	s := &Service{
		cfg:         cfg,
		rpc:         rpc,
		ora:         ora,
		privKey:     priv,
		pubKeyHex:   pubHex,
		signed:      signed,
		nowFn:       nowFn,
		trustedNets: parseTrustedProxies(cfg.TrustedProxies),
		cachedMkts:  make(map[string]MarketMeta),
		inFlight:    make(chan struct{}, 32),
		rateBuckets: make(map[string]*rateBucket),
	}
	s.nonce.Store(uint64(nowFn().UnixMicro()))
	return s, nil
}

func parseTrustedProxies(csv string) []*net.IPNet {
	var out []*net.IPNet
	for _, raw := range strings.Split(csv, ",") {
		entry := strings.TrimSpace(raw)
		if entry == "" {
			continue
		}
		if strings.Contains(entry, "/") {
			if _, ipNet, err := net.ParseCIDR(entry); err == nil {
				out = append(out, ipNet)
			}
			continue
		}
		if ip := net.ParseIP(entry); ip != nil {
			bits := 128
			if ip4 := ip.To4(); ip4 != nil {
				ip = ip4
				bits = 32
			}
			out = append(out, &net.IPNet{IP: ip, Mask: net.CIDRMask(bits, bits)})
		}
	}
	return out
}

func unwrapQEvalStringLiteral(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if strings.HasPrefix(trimmed, "(") && strings.HasSuffix(trimmed, " string)") {
		inner := strings.TrimSpace(trimmed[1 : len(trimmed)-len(" string)")])
		if unq, err := strconv.Unquote(inner); err == nil {
			return unq
		}
	}
	if strings.HasPrefix(trimmed, `"`) && strings.HasSuffix(trimmed, `"`) {
		if unq, err := strconv.Unquote(trimmed); err == nil {
			return unq
		}
	}
	return trimmed
}

// VerifyMakerStatus verifies on-chain RFQMakerPubKeyHex registration and optional ausdc balance/allowance.
func (s *Service) VerifyMakerStatus(ctx context.Context) {
	if !s.signed || s.rpc == nil {
		return
	}
	var errs []string
	pubVerified := false
	rawPub, err := s.rpc.QEval(ctx, fmt.Sprintf("%s.RFQMakerPubKeyHex(%q)", s.cfg.EngineRealm, s.cfg.MakerAddress))
	if err != nil {
		errs = append(errs, fmt.Sprintf("RFQMakerPubKeyHex query failed: %v", err))
		log.Printf("rfq: warning: %s", errs[len(errs)-1])
	} else {
		onChainPub := strings.ToLower(strings.TrimSpace(unwrapQEvalStringLiteral(rawPub)))
		if onChainPub == "" {
			errs = append(errs, "maker pubkey not registered on-chain")
			log.Printf("rfq: warning: maker %s has empty on-chain RFQMakerPubKeyHex", s.cfg.MakerAddress)
		} else if !strings.EqualFold(onChainPub, s.pubKeyHex) {
			errs = append(errs, "maker pubkey mismatch vs on-chain RFQMakerPubKeyHex")
			log.Printf("rfq: warning: local pubkey %s does not match on-chain %s", s.pubKeyHex, onChainPub)
		} else {
			pubVerified = true
		}
	}

	var bal, allow uint64
	if strings.TrimSpace(s.cfg.AusdcRealm) != "" {
		if rawBal, bErr := s.rpc.QEval(ctx, fmt.Sprintf("%s.BalanceOf(%q)", s.cfg.AusdcRealm, s.cfg.MakerAddress)); bErr == nil {
			bal = parseUintFromQEval(rawBal)
			if bal == 0 {
				errs = append(errs, "maker ausdc balance is 0")
				log.Printf("rfq: warning: maker %s has 0 ausdc balance", s.cfg.MakerAddress)
			}
		} else {
			errs = append(errs, fmt.Sprintf("ausdc BalanceOf failed: %v", bErr))
		}
		if rawAllow, aErr := s.rpc.QEval(ctx, fmt.Sprintf("%s.Allowance(%q,%q)", s.cfg.AusdcRealm, s.cfg.MakerAddress, s.cfg.EngineRealm)); aErr == nil {
			allow = parseUintFromQEval(rawAllow)
		}
	}

	s.makerVerifyMu.Lock()
	s.makerPubKeyVerified = pubVerified
	s.makerAusdcBalance = bal
	s.makerAusdcAllowance = allow
	s.makerVerifyChecked = s.nowFn()
	s.makerVerifyErr = strings.Join(errs, "; ")
	s.makerVerifyMu.Unlock()
}

func (s *Service) InitMinNonce(ctx context.Context) {
	if !s.signed || s.rpc == nil {
		return
	}
	raw, err := s.rpc.QEval(ctx, fmt.Sprintf("%s.RFQMakerMinNonce(%q)", s.cfg.EngineRealm, s.cfg.MakerAddress))
	if err != nil {
		log.Printf("rfq: warning: failed to query RFQMakerMinNonce for %s: %v", s.cfg.MakerAddress, err)
		return
	}
	if m := parseUintFromQEval(raw); m > 0 {
		for {
			cur := s.nonce.Load()
			if cur >= m {
				break
			}
			if s.nonce.CompareAndSwap(cur, m) {
				break
			}
		}
	}
}

func parseUintFromQEval(raw string) uint64 {
	s := strings.TrimSpace(raw)
	if strings.HasPrefix(s, "(") {
		s = strings.TrimPrefix(s, "(")
		if i := strings.IndexByte(s, ' '); i > 0 {
			s = s[:i]
		}
	}
	v, _ := strconv.ParseUint(strings.TrimSpace(s), 10, 64)
	return v
}

func copyMarketMap(src map[string]MarketMeta) map[string]MarketMeta {
	dst := make(map[string]MarketMeta, len(src))
	for k, v := range src {
		dst[k] = v
	}
	return dst
}

func (s *Service) loadChainMeta(ctx context.Context) (EngineSnapshot, map[string]MarketMeta, error) {
	s.cacheMu.Lock()
	if s.hasCache && s.nowFn().Sub(s.cachedAt) < defaultCacheTTL {
		eng := s.cachedEng
		mkts := copyMarketMap(s.cachedMkts)
		s.cacheMu.Unlock()
		return eng, mkts, nil
	}
	s.cacheMu.Unlock()

	// Serialize upstream cache refreshes so concurrent requests do not stampede RPC nodes.
	s.cacheFetchMu.Lock()
	defer s.cacheFetchMu.Unlock()

	s.cacheMu.Lock()
	if s.hasCache && s.nowFn().Sub(s.cachedAt) < defaultCacheTTL {
		eng := s.cachedEng
		mkts := copyMarketMap(s.cachedMkts)
		s.cacheMu.Unlock()
		return eng, mkts, nil
	}
	s.cacheMu.Unlock()

	if s.rpc == nil {
		return EngineSnapshot{}, nil, errors.New("rfq: rpc client unavailable")
	}

	var eng EngineSnapshot
	if err := s.rpc.QEvalJSON(ctx, s.cfg.EngineRealm+".ExportStateJSON()", &eng); err != nil {
		return EngineSnapshot{}, nil, fmt.Errorf("rfq: load engine state: %w", err)
	}
	var mktWrap struct {
		Markets []MarketMeta `json:"markets"`
	}
	if err := s.rpc.QEvalJSON(ctx, s.cfg.EngineRealm+".ExportMarketsJSON()", &mktWrap); err != nil {
		return EngineSnapshot{}, nil, fmt.Errorf("rfq: load markets: %w", err)
	}
	mkts := make(map[string]MarketMeta, len(mktWrap.Markets))
	for _, m := range mktWrap.Markets {
		mkts[strings.ToUpper(m.MarketID)] = m
	}

	s.cacheMu.Lock()
	s.cachedEng = eng
	s.cachedMkts = mkts
	s.cachedAt = s.nowFn()
	s.hasCache = true
	s.cacheMu.Unlock()

	return eng, copyMarketMap(mkts), nil
}

func (s *Service) resolveOraclePriceAndObs(ctx context.Context, m MarketMeta) (uint64, string, error) {
	if s.ora == nil {
		return 0, "", errors.New("rfq: oracle client unavailable")
	}
	baseTk, err := s.ora.FetchLatest(ctx, m.FeedID)
	if err != nil || !baseTk.QuorumMet || baseTk.PackedObservations == "" || baseTk.EffectivePrice() == 0 {
		return 0, "", fmt.Errorf("rfq: missing fresh tick for %s", m.FeedID)
	}
	if !m.IsRatio && strings.TrimSpace(m.QuoteFeedID) == "" {
		return baseTk.EffectivePrice(), baseTk.PackedObservations, nil
	}
	quoteTk, err := s.ora.FetchLatest(ctx, m.QuoteFeedID)
	if err != nil || !quoteTk.QuorumMet || quoteTk.PackedObservations == "" || quoteTk.EffectivePrice() == 0 {
		return 0, "", fmt.Errorf("rfq: missing fresh quote tick for %s", m.QuoteFeedID)
	}
	if m.MaxLegSkewSec > 0 {
		diff := baseTk.EffectiveTimestamp() - quoteTk.EffectiveTimestamp()
		if diff < 0 {
			diff = -diff
		}
		if diff > m.MaxLegSkewSec {
			return 0, "", fmt.Errorf("rfq: ratio leg skew %ds exceeds limit %ds", diff, m.MaxLegSkewSec)
		}
	}
	num := new(big.Int).Mul(new(big.Int).SetUint64(baseTk.EffectivePrice()), priceScale)
	ratio := new(big.Int).Quo(num, new(big.Int).SetUint64(quoteTk.EffectivePrice()))
	if ratio.Sign() <= 0 || !ratio.IsUint64() {
		return 0, "", errors.New("rfq: invalid ratio oracle price")
	}
	packed := fmt.Sprintf("%s|%s\n%s|%s", m.FeedID, baseTk.PackedObservations, m.QuoteFeedID, quoteTk.PackedObservations)
	return ratio.Uint64(), packed, nil
}

func ComputeQuotePrice(oraclePrice uint64, makerIsBuy bool, spreadBps uint64, maxOracleDevBps uint64) (uint64, uint64) {
	if oraclePrice == 0 {
		return 0, 0
	}
	if maxOracleDevBps == 0 || maxOracleDevBps > maxAllowedOracleDevBp {
		maxOracleDevBps = 100
	}
	halfSpread := (spreadBps + 1) / 2
	if halfSpread >= maxOracleDevBps {
		halfSpread = maxOracleDevBps - 1
	}
	// Maker sells slightly above oracle (taker buys) or buys slightly below oracle (taker sells).
	num := new(big.Int).SetUint64(oraclePrice)
	if makerIsBuy {
		num.Mul(num, new(big.Int).SetUint64(10_000-halfSpread))
	} else {
		num.Mul(num, new(big.Int).SetUint64(10_000+halfSpread))
	}
	num.Quo(num, big.NewInt(10_000))
	qp := num.Uint64()
	if qp == 0 {
		qp = 1
	}
	return qp, halfSpread * 2
}

func (s *Service) BuildQuote(ctx context.Context, req QuoteRequest) (QuoteResponse, int, error) {
	marketID := strings.ToUpper(strings.TrimSpace(req.MarketID))
	if marketID == "" {
		return QuoteResponse{}, http.StatusBadRequest, errors.New("market_id is required")
	}
	if req.FillSizeUSD == 0 || req.FillSizeUSD > s.cfg.MaxSizeUSD {
		return QuoteResponse{}, http.StatusBadRequest, fmt.Errorf("fill_size_usd must be in [1, %d]", s.cfg.MaxSizeUSD)
	}
	boundTaker := strings.TrimSpace(req.BoundTaker)
	if boundTaker != "" && !gnoAddrRE.MatchString(boundTaker) {
		return QuoteResponse{}, http.StatusBadRequest, errors.New("bound_taker must be empty or valid g1... address")
	}
	if s.signed && boundTaker == "" {
		return QuoteResponse{}, http.StatusBadRequest, errors.New("bound_taker is required in signed mode")
	}

	eng, mkts, err := s.loadChainMeta(ctx)
	if err != nil {
		return QuoteResponse{}, http.StatusServiceUnavailable, err
	}
	if !eng.RFQEnabled {
		return QuoteResponse{}, http.StatusServiceUnavailable, errors.New("on-chain RFQ is currently disabled")
	}
	m, ok := mkts[marketID]
	if !ok {
		return QuoteResponse{}, http.StatusBadRequest, fmt.Errorf("unknown market_id %q", marketID)
	}
	if m.Paused {
		return QuoteResponse{}, http.StatusServiceUnavailable, fmt.Errorf("market %s is paused", m.MarketID)
	}
	minSize := m.MinOrderSizeUSD
	if minSize == 0 {
		minSize = 1
	}
	if req.FillSizeUSD < minSize {
		return QuoteResponse{}, http.StatusBadRequest, fmt.Errorf("fill_size_usd below min_order_size_usd (%d)", minSize)
	}

	oraclePrice, packedObs, err := s.resolveOraclePriceAndObs(ctx, m)
	if err != nil {
		return QuoteResponse{}, http.StatusServiceUnavailable, err
	}

	makerIsBuy := !req.TakerIsBuy
	quotePrice, effSpread := ComputeQuotePrice(oraclePrice, makerIsBuy, s.cfg.SpreadBps, eng.RFQMaxOracleDevBp)

	chainID := s.cfg.ChainID
	if strings.TrimSpace(eng.ChainID) != "" {
		chainID = eng.ChainID
	}
	maxSize := req.FillSizeUSD
	now := s.nowFn().Unix()
	ttl := int64(s.cfg.QuoteTTL.Seconds())
	if ttl <= 0 {
		ttl = 15
	}
	expiry := now + ttl
	maker := s.cfg.MakerAddress
	makerReduceOnly := false
	nonce := s.nonce.Add(1)

	if s.signed && s.cfg.MaxOpenNotionalUSD > 0 {
		s.openQuotesMu.Lock()
		active := s.openQuotes[:0]
		var openSum uint64
		for _, q := range s.openQuotes {
			if q.expiry > now {
				active = append(active, q)
				openSum += q.sizeUSD
			}
		}
		s.openQuotes = active
		if req.FillSizeUSD > s.cfg.MaxOpenNotionalUSD || openSum > s.cfg.MaxOpenNotionalUSD-req.FillSizeUSD {
			s.openQuotesMu.Unlock()
			return QuoteResponse{}, http.StatusTooManyRequests, errors.New("aggregate open signed quote notional limit exceeded")
		}
		s.openQuotes = append(s.openQuotes, openQuoteEntry{expiry: expiry, sizeUSD: maxSize})
		s.openQuotesMu.Unlock()
	}

	digest := QuoteDigest(
		chainID,
		s.cfg.EngineRealm,
		m.MarketID,
		maker,
		makerIsBuy,
		makerReduceOnly,
		s.cfg.MakerCollateralBps,
		quotePrice,
		maxSize,
		minSize,
		nonce,
		expiry,
		boundTaker,
	)

	var sigHex string
	if s.signed {
		sig := ed25519.Sign(s.privKey, digest)
		sigHex = hex.EncodeToString(sig)
	}
	s.quotesIssued.Add(1)

	devBps := eng.RFQMaxOracleDevBp
	if devBps == 0 {
		devBps = 100
	}

	return QuoteResponse{
		Signed:             s.signed,
		Indicative:         !s.signed,
		ChainID:            chainID,
		EngineRealm:        s.cfg.EngineRealm,
		MarketID:           m.MarketID,
		Maker:              maker,
		MakerIsBuy:         makerIsBuy,
		MakerReduceOnly:    makerReduceOnly,
		MakerCollateralBps: s.cfg.MakerCollateralBps,
		QuotePrice:         quotePrice,
		OraclePrice:        oraclePrice,
		SpreadBps:          effSpread,
		MaxSizeUSD:         maxSize,
		MinSizeUSD:         minSize,
		Nonce:              nonce,
		Expiry:             expiry,
		TTLSec:             ttl,
		BoundTaker:         boundTaker,
		DigestHex:          hex.EncodeToString(digest),
		SigHex:             sigHex,
		TakerFeeBps:        eng.RFQTakerFeeBps,
		MakerFeeBps:        eng.RFQMakerFeeBps,
		MaxOracleDevBps:    devBps,
		PackedFeedObs:      packedObs,
	}, http.StatusOK, nil
}

func (s *Service) withCORS(next http.Handler) http.Handler {
	allowed := strings.TrimSpace(s.cfg.CORSOrigin)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if allowed == "*" {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		} else if allowed != "" {
			origin := r.Header.Get("Origin")
			for _, candidate := range strings.Split(allowed, ",") {
				if strings.TrimSpace(candidate) == origin && origin != "" {
					w.Header().Set("Access-Control-Allow-Origin", origin)
					w.Header().Set("Vary", "Origin")
					break
				}
			}
		}
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Service) isTrustedProxy(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if ip.IsLoopback() {
		return true
	}
	for _, n := range s.trustedNets {
		if n.Contains(ip) {
			return true
		}
	}
	return false
}

func (s *Service) clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(strings.TrimSpace(r.RemoteAddr))
	if err != nil {
		host = strings.TrimSpace(r.RemoteAddr)
	}
	ip := net.ParseIP(host)
	if s.isTrustedProxy(ip) {
		if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
			for _, part := range strings.Split(xff, ",") {
				if parsed := net.ParseIP(strings.TrimSpace(part)); parsed != nil {
					return parsed.String()
				}
			}
		}
		if realIP := strings.TrimSpace(r.Header.Get("X-Real-IP")); realIP != "" {
			if parsed := net.ParseIP(realIP); parsed != nil {
				return parsed.String()
			}
		}
	}
	if host == "" {
		return "unknown"
	}
	return host
}

func (s *Service) allowRate(ip string) bool {
	const (
		refillPerSec = 12.0
		maxBurst     = 30.0
	)
	now := s.nowFn()
	s.rateMu.Lock()
	defer s.rateMu.Unlock()
	if s.rateBuckets == nil {
		s.rateBuckets = make(map[string]*rateBucket)
	}
	if len(s.rateBuckets) >= maxRateBuckets {
		for k, b := range s.rateBuckets {
			if now.Sub(b.last) > 5*time.Minute {
				delete(s.rateBuckets, k)
			}
		}
		for len(s.rateBuckets) >= maxRateBuckets {
			var oldestKey string
			var oldestTime time.Time
			first := true
			for k, b := range s.rateBuckets {
				if first || b.last.Before(oldestTime) {
					oldestKey = k
					oldestTime = b.last
					first = false
				}
			}
			if !first {
				delete(s.rateBuckets, oldestKey)
			} else {
				break
			}
		}
	}
	b, ok := s.rateBuckets[ip]
	if !ok {
		s.rateBuckets[ip] = &rateBucket{tokens: maxBurst - 1, last: now}
		return true
	}
	elapsed := now.Sub(b.last).Seconds()
	if elapsed > 0 {
		b.tokens += elapsed * refillPerSec
		if b.tokens > maxBurst {
			b.tokens = maxBurst
		}
		b.last = now
	}
	if b.tokens < 1.0 {
		return false
	}
	b.tokens -= 1.0
	return true
}

func (s *Service) guardRoute(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.allowRate(s.clientIP(r)) {
			s.rateLimited.Add(1)
			writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "rate limit exceeded"})
			return
		}
		select {
		case s.inFlight <- struct{}{}:
			defer func() { <-s.inFlight }()
			next(w, r)
		default:
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "server busy"})
		}
	}
}

func (s *Service) checkBearerAuth(r *http.Request) bool {
	expected := strings.TrimSpace(s.cfg.APIKey)
	if expected == "" {
		return true
	}
	auth := strings.TrimSpace(r.Header.Get("Authorization"))
	const prefix = "Bearer "
	if !strings.HasPrefix(auth, prefix) {
		return false
	}
	token := strings.TrimSpace(auth[len(prefix):])
	return subtle.ConstantTimeCompare([]byte(token), []byte(expected)) == 1
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func (s *Service) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
			return
		}
		mode := "indicative"
		if s.signed {
			mode = "signed"
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":           true,
			"mode":         mode,
			"chain_id":     s.cfg.ChainID,
			"engine_realm": s.cfg.EngineRealm,
		})
	})

	mux.HandleFunc("/metrics", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		signedVal := 0
		if s.signed {
			signedVal = 1
		}
		w.Header().Set("Content-Type", "text/plain; version=0.0.4")
		_, _ = fmt.Fprintf(w,
			"astroperp_rfq_signed %d\n"+
				"astroperp_rfq_quotes_issued_total %d\n"+
				"astroperp_rfq_quote_errors_total %d\n"+
				"astroperp_rfq_rate_limited_total %d\n"+
				"astroperp_rfq_auth_rejected_total %d\n",
			signedVal, s.quotesIssued.Load(), s.quoteErrors.Load(), s.rateLimited.Load(), s.authRejected.Load(),
		)
	})

	mux.HandleFunc("/v1/info", s.guardRoute(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
			return
		}
		if s.signed {
			s.makerVerifyMu.RLock()
			stale := s.makerVerifyChecked.IsZero() || s.nowFn().Sub(s.makerVerifyChecked) >= 60*time.Second
			s.makerVerifyMu.RUnlock()
			if stale {
				s.VerifyMakerStatus(r.Context())
			}
		}
		eng, _, err := s.loadChainMeta(r.Context())
		mode := "indicative"
		if s.signed {
			mode = "signed"
		}
		s.makerVerifyMu.RLock()
		pubVerified := s.makerPubKeyVerified
		ausdcBal := s.makerAusdcBalance
		ausdcAllow := s.makerAusdcAllowance
		verifyErr := s.makerVerifyErr
		s.makerVerifyMu.RUnlock()

		resp := map[string]any{
			"mode":                  mode,
			"signed":                s.signed,
			"chain_id":              s.cfg.ChainID,
			"engine_realm":          s.cfg.EngineRealm,
			"maker":                 s.cfg.MakerAddress,
			"pubkey_hex":            s.pubKeyHex,
			"pubkey_registered":     pubVerified,
			"maker_ausdc_balance":   ausdcBal,
			"maker_ausdc_allowance": ausdcAllow,
			"spread_bps":            s.cfg.SpreadBps,
			"quote_ttl_sec":         int64(s.cfg.QuoteTTL.Seconds()),
			"max_size_usd":          s.cfg.MaxSizeUSD,
			"max_open_notional_usd": s.cfg.MaxOpenNotionalUSD,
			"auth_required":         strings.TrimSpace(s.cfg.APIKey) != "",
			"rfq_enabled":           eng.RFQEnabled,
			"taker_fee_bps":         eng.RFQTakerFeeBps,
			"maker_fee_bps":         eng.RFQMakerFeeBps,
			"max_oracle_dev_bps":    eng.RFQMaxOracleDevBp,
		}
		if verifyErr != "" {
			resp["maker_warning"] = verifyErr
		}
		if err != nil {
			log.Printf("rfq: /v1/info loadChainMeta error: %v", err)
			resp["rpc_error"] = "upstream RPC unavailable"
		}
		writeJSON(w, http.StatusOK, resp)
	}))

	mux.HandleFunc("/v1/quote", s.guardRoute(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
			return
		}
		if !s.checkBearerAuth(r) {
			s.authRejected.Add(1)
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, maxQuoteBodyBytes+1))
		if err != nil {
			s.quoteErrors.Add(1)
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "failed to read request body"})
			return
		}
		if len(body) > maxQuoteBodyBytes {
			s.quoteErrors.Add(1)
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "request body too large"})
			return
		}
		var req QuoteRequest
		if err := json.Unmarshal(body, &req); err != nil {
			s.quoteErrors.Add(1)
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON request"})
			return
		}
		resp, status, err := s.BuildQuote(r.Context(), req)
		if err != nil {
			s.quoteErrors.Add(1)
			if status >= http.StatusInternalServerError {
				log.Printf("rfq: /v1/quote internal error (%d): %v", status, err)
				writeJSON(w, status, map[string]string{"error": "market data or RPC temporarily unavailable"})
				return
			}
			writeJSON(w, status, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, status, resp)
	}))

	return s.withCORS(mux)
}
