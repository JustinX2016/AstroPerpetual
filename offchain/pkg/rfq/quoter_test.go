package rfq

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/astroperpetual/offchain/pkg/oracle"
)

type stubGnoReader struct {
	stateJSON   string
	marketsJSON string
	minNonceRaw string
}

func (s *stubGnoReader) QEvalJSON(_ context.Context, expr string, dst any) error {
	switch {
	case len(expr) >= len(".ExportStateJSON()") && expr[len(expr)-len(".ExportStateJSON()"):] == ".ExportStateJSON()":
		return json.Unmarshal([]byte(s.stateJSON), dst)
	case len(expr) >= len(".ExportMarketsJSON()") && expr[len(expr)-len(".ExportMarketsJSON()"):] == ".ExportMarketsJSON()":
		return json.Unmarshal([]byte(s.marketsJSON), dst)
	default:
		return nil
	}
}

func (s *stubGnoReader) QEval(_ context.Context, _ string) (string, error) {
	if s.minNonceRaw != "" {
		return s.minNonceRaw, nil
	}
	return "(0 uint64)", nil
}

func newTestOracleServer(t *testing.T, btcPrice, gnotPrice uint64) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		feed := r.URL.Path[len("/v1/ticks/"):]
		price := btcPrice
		if feed == "GNOT/USD" {
			price = gnotPrice
		}
		_ = json.NewEncoder(w).Encode(oracle.Tick{
			FeedID:             feed,
			Decimals:           8,
			MarkPrice:          price,
			Timestamp:          1_760_000_000,
			Threshold:          2,
			SignerCount:        3,
			QuorumMet:          true,
			PackedObservations: "obs:" + feed,
		})
	}))
}

func TestQuoteDigestCanonicalVector(t *testing.T) {
	const (
		chainID = "onyx-1"
		realm   = "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine"
		maker   = "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"
		taker   = "g12345678901234567890123456789012345678a"
	)
	digest := QuoteDigest(
		chainID, realm, "BTC-USD", maker,
		true, false, 2000,
		9_000_000_000_000, 10_000_000_000_000, 1_000_000_000,
		42, 1_760_000_999, taker,
	)
	wantRaw := "ASTROPERP_RFQ_V1|" + chainID + "|" + realm + "|BTC-USD|" + maker + "|BUY|false|2000|9000000000000|10000000000000|1000000000|42|1760000999|" + taker
	want := sha256.Sum256([]byte(wantRaw))
	if !bytes.Equal(digest, want[:]) {
		t.Fatalf("digest mismatch: got %x want %x", digest, want)
	}
}

func TestIndicativeAndSignedQuotes(t *testing.T) {
	oraSrv := newTestOracleServer(t, 9_500_000_000_000, 15_000_000)
	defer oraSrv.Close()

	oraCli := oracle.NewClient(oraSrv.URL, "", 2*time.Second)
	gnoStub := &stubGnoReader{
		stateJSON:   `{"chain_id":"onyx-1","rfq_enabled":true,"rfq_taker_fee_bps":2,"rfq_maker_fee_bps":1,"rfq_max_oracle_dev_bps":100}`,
		marketsJSON: `{"markets":[{"market_id":"BTC-USD","feed_id":"BTC/USD","is_ratio":false,"min_order_size_usd":1000000000,"paused":false},{"market_id":"BTC-GNOT","feed_id":"BTC/USD","quote_feed_id":"GNOT/USD","is_ratio":true,"max_leg_skew_sec":3,"min_order_size_usd":1000000000,"paused":false}]}`,
	}

	// 1. Indicative mode (no signing key / maker configured)
	indSvc, err := NewService(Config{
		ChainID:     "onyx-1",
		EngineRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine",
		SpreadBps:   4,
		QuoteTTL:    15 * time.Second,
		NowFunc:     func() time.Time { return time.Unix(1_760_000_100, 0) },
	}, gnoStub, oraCli)
	if err != nil {
		t.Fatalf("NewService indicative: %v", err)
	}

	q, status, err := indSvc.BuildQuote(context.Background(), QuoteRequest{
		MarketID:    "BTC-USD",
		TakerIsBuy:  true,
		FillSizeUSD: 20_000_000_000, // $200
	})
	if err != nil || status != http.StatusOK {
		t.Fatalf("BuildQuote indicative failed: status=%d err=%v", status, err)
	}
	if q.Signed || !q.Indicative || q.SigHex != "" || q.Maker != "" {
		t.Fatalf("expected indicative unsigned quote, got %+v", q)
	}
	if q.MakerIsBuy {
		t.Fatalf("expected maker_is_buy == false when taker_is_buy == true")
	}
	if q.QuotePrice <= q.OraclePrice {
		t.Fatalf("expected maker sell quote %d > oracle %d", q.QuotePrice, q.OraclePrice)
	}

	// 2. Signed mode + Ed25519 signature verification + ratio market
	seed := sha256.Sum256([]byte("test-rfq-maker-seed"))
	priv := ed25519.NewKeyFromSeed(seed[:])
	pub := priv.Public().(ed25519.PublicKey)

	signedSvc, err := NewService(Config{
		ChainID:       "onyx-1",
		EngineRealm:   "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine",
		MakerAddress:  "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5",
		PrivateKeyHex: hex.EncodeToString(seed[:]),
		SpreadBps:     400, // exceeds dev cap -> must clamp strictly inside max_oracle_dev_bps
		QuoteTTL:      15 * time.Second,
		NowFunc:       func() time.Time { return time.Unix(1_760_000_100, 0) },
	}, gnoStub, oraCli)
	if err != nil {
		t.Fatalf("NewService signed: %v", err)
	}

	sq, status, err := signedSvc.BuildQuote(context.Background(), QuoteRequest{
		MarketID:    "BTC-GNOT",
		TakerIsBuy:  false,
		FillSizeUSD: 25_000_000_000,
		BoundTaker:  "g12345678901234567890123456789012345678a",
	})
	if err != nil || status != http.StatusOK {
		t.Fatalf("BuildQuote signed failed: status=%d err=%v", status, err)
	}
	if !sq.Signed || sq.Indicative || !sq.MakerIsBuy || sq.MaxSizeUSD != 25_000_000_000 {
		t.Fatalf("unexpected signed quote metadata (expected exact FillSizeUSD MaxSizeUSD): %+v", sq)
	}
	devDiff := sq.OraclePrice - sq.QuotePrice
	maxDev := (sq.OraclePrice * sq.MaxOracleDevBps) / 10_000
	if devDiff >= maxDev {
		t.Fatalf("quote price %d exceeded max oracle deviation %d (oracle=%d)", sq.QuotePrice, maxDev, sq.OraclePrice)
	}

	sigBytes, err := hex.DecodeString(sq.SigHex)
	if err != nil || len(sigBytes) != ed25519.SignatureSize {
		t.Fatalf("invalid sigHex len=%d err=%v", len(sigBytes), err)
	}
	digestBytes, err := hex.DecodeString(sq.DigestHex)
	if err != nil {
		t.Fatalf("invalid digestHex: %v", err)
	}
	if !ed25519.Verify(pub, digestBytes, sigBytes) {
		t.Fatalf("Ed25519 signature verification failed")
	}
}

func TestHTTPValidationAndConcurrentNonces(t *testing.T) {
	oraSrv := newTestOracleServer(t, 9_500_000_000_000, 15_000_000)
	defer oraSrv.Close()
	oraCli := oracle.NewClient(oraSrv.URL, "", 2*time.Second)
	gnoStub := &stubGnoReader{
		stateJSON:   `{"chain_id":"onyx-1","rfq_enabled":true,"rfq_taker_fee_bps":2,"rfq_maker_fee_bps":1,"rfq_max_oracle_dev_bps":100}`,
		marketsJSON: `{"markets":[{"market_id":"BTC-USD","feed_id":"BTC/USD","min_order_size_usd":1000000000,"paused":false}]}`,
	}

	svc, err := NewService(Config{
		ChainID:     "onyx-1",
		EngineRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine",
		CORSOrigin:  "https://perp.astroteam.site",
	}, gnoStub, oraCli)
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	h := svc.Handler()

	// Reject GET /v1/quote
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/quote", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("GET /v1/quote expected 405 got %d", rec.Code)
	}

	// Reject zero fill_size_usd
	rec2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodPost, "/v1/quote", bytes.NewBufferString(`{"market_id":"BTC-USD","taker_is_buy":true,"fill_size_usd":0}`))
	req2.Header.Set("Origin", "https://perp.astroteam.site")
	h.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusBadRequest {
		t.Fatalf("zero fill_size_usd expected 400 got %d", rec2.Code)
	}
	if rec2.Header().Get("Access-Control-Allow-Origin") != "https://perp.astroteam.site" {
		t.Fatalf("missing expected CORS header")
	}

	// Concurrent monotonic nonces
	const workers = 16
	nonces := make(chan uint64, workers)
	var wg sync.WaitGroup
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			q, st, err := svc.BuildQuote(context.Background(), QuoteRequest{
				MarketID:    "BTC-USD",
				TakerIsBuy:  true,
				FillSizeUSD: 20_000_000_000,
			})
			if err != nil || st != http.StatusOK {
				t.Errorf("concurrent quote failed: %d %v", st, err)
				return
			}
			nonces <- q.Nonce
		}()
	}
	wg.Wait()
	close(nonces)
	seen := make(map[uint64]bool)
	for n := range nonces {
		if seen[n] {
			t.Fatalf("duplicate nonce generated: %d", n)
		}
		seen[n] = true
	}
}

type countingGnoReader struct {
	stubGnoReader
	mu         sync.Mutex
	stateCalls int
}

func (c *countingGnoReader) QEvalJSON(ctx context.Context, expr string, dst any) error {
	if len(expr) >= len(".ExportStateJSON()") && expr[len(expr)-len(".ExportStateJSON()"):] == ".ExportStateJSON()" {
		c.mu.Lock()
		c.stateCalls++
		c.mu.Unlock()
		time.Sleep(15 * time.Millisecond)
	}
	return c.stubGnoReader.QEvalJSON(ctx, expr, dst)
}

func TestCacheSingleflightSanitizedErrorsAndRateLimit(t *testing.T) {
	oraSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "internal secret backend stacktrace", http.StatusInternalServerError)
	}))
	defer oraSrv.Close()
	oraCli := oracle.NewClient(oraSrv.URL, "", 2*time.Second)

	cntRPC := &countingGnoReader{
		stubGnoReader: stubGnoReader{
			stateJSON:   `{"chain_id":"onyx-1","rfq_enabled":true,"rfq_taker_fee_bps":2,"rfq_maker_fee_bps":1,"rfq_max_oracle_dev_bps":100}`,
			marketsJSON: `{"markets":[{"market_id":"BTC-USD","feed_id":"BTC/USD","min_order_size_usd":1000000000,"paused":false}]}`,
		},
	}
	svc, err := NewService(Config{
		ChainID:     "onyx-1",
		EngineRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine",
		NowFunc:     func() time.Time { return time.Unix(1_760_000_000, 0) },
	}, cntRPC, oraCli)
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}

	// Verify loadChainMeta serializes cold-cache RPC refreshes
	var wg sync.WaitGroup
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _, _ = svc.loadChainMeta(context.Background())
		}()
	}
	wg.Wait()
	if cntRPC.stateCalls != 1 {
		t.Fatalf("expected 1 serialized ExportStateJSON call on cold cache, got %d", cntRPC.stateCalls)
	}

	// Verify CORS header is omitted when CORSOrigin is empty and 5xx error strings are sanitized
	h := svc.Handler()
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/quote", bytes.NewBufferString(`{"market_id":"BTC-USD","taker_is_buy":true,"fill_size_usd":10000000000}`))
	req.RemoteAddr = "198.51.100.44:12345"
	req.Header.Set("Origin", "https://evil.example")
	h.ServeHTTP(rec, req)
	if rec.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("expected no wildcard CORS header when CORSOrigin is empty")
	}
	if rec.Code != http.StatusServiceUnavailable || bytes.Contains(rec.Body.Bytes(), []byte("127.0.0.1")) || bytes.Contains(rec.Body.Bytes(), []byte("missing fresh tick")) {
		t.Fatalf("expected sanitized 503 response, got code=%d body=%s", rec.Code, rec.Body.String())
	}

	// Verify per-IP rate limiter rejects abusive burst (>30 requests) with 429
	got429 := false
	for i := 0; i < 35; i++ {
		rRec := httptest.NewRecorder()
		rReq := httptest.NewRequest(http.MethodGet, "/v1/info", nil)
		rReq.RemoteAddr = "198.51.100.99:5555"
		h.ServeHTTP(rRec, rReq)
		if rRec.Code == http.StatusTooManyRequests {
			got429 = true
			break
		}
	}
	if !got429 {
		t.Fatalf("expected HTTP 429 rate limit after burst")
	}
}

func TestRFQHardeningCapsAuthRateBoundsAndProxies(t *testing.T) {
	oraSrv := newTestOracleServer(t, 9_500_000_000_000, 15_000_000)
	defer oraSrv.Close()
	oraCli := oracle.NewClient(oraSrv.URL, "", 2*time.Second)

	seed := sha256.Sum256([]byte("hardening-seed"))
	pubHex := hex.EncodeToString(ed25519.NewKeyFromSeed(seed[:]).Public().(ed25519.PublicKey))
	gnoStub := &stubGnoReader{
		stateJSON:   `{"chain_id":"onyx-1","rfq_enabled":true,"rfq_taker_fee_bps":2,"rfq_maker_fee_bps":1,"rfq_max_oracle_dev_bps":100}`,
		marketsJSON: `{"markets":[{"market_id":"BTC-USD","feed_id":"BTC/USD","min_order_size_usd":1000000000,"paused":false}]}`,
		minNonceRaw: `("` + pubHex + `" string)`,
	}

	nowSec := int64(1_760_000_100)
	svc, err := NewService(Config{
		ChainID:            "onyx-1",
		EngineRealm:        "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine",
		MakerAddress:       "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5",
		PrivateKeyHex:      hex.EncodeToString(seed[:]),
		MaxOpenNotionalUSD: 30_000_000_000,
		APIKey:             "super-secret-rfq-token",
		TrustedProxies:     "10.0.0.0/8",
		QuoteTTL:           10 * time.Second,
		NowFunc:            func() time.Time { return time.Unix(nowSec, 0) },
	}, gnoStub, oraCli)
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	svc.VerifyMakerStatus(context.Background())

	// 1. Signed mode requires non-empty bound_taker.
	if _, st, err := svc.BuildQuote(context.Background(), QuoteRequest{
		MarketID:    "BTC-USD",
		TakerIsBuy:  true,
		FillSizeUSD: 10_000_000_000,
	}); err == nil || st != http.StatusBadRequest {
		t.Fatalf("expected 400 when bound_taker missing in signed mode, got %d %v", st, err)
	}

	// 2. Bearer auth + MaxOpenNotionalUSD aggregate cap + expiry eviction.
	h := svc.Handler()
	reqBody := `{"market_id":"BTC-USD","taker_is_buy":true,"fill_size_usd":20000000000,"bound_taker":"g12345678901234567890123456789012345678a"}`
	unauthRec := httptest.NewRecorder()
	h.ServeHTTP(unauthRec, httptest.NewRequest(http.MethodPost, "/v1/quote", bytes.NewBufferString(reqBody)))
	if unauthRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without bearer token, got %d", unauthRec.Code)
	}

	for i, wantCode := range []int{http.StatusOK, http.StatusTooManyRequests} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/v1/quote", bytes.NewBufferString(reqBody))
		req.Header.Set("Authorization", "Bearer super-secret-rfq-token")
		req.RemoteAddr = "10.1.2.3:9000"
		req.Header.Set("X-Forwarded-For", "203.0.113.7")
		h.ServeHTTP(rec, req)
		if rec.Code != wantCode {
			t.Fatalf("quote call #%d expected %d got %d (%s)", i, wantCode, rec.Code, rec.Body.String())
		}
	}

	// Advance past expiry -> previous open quote evicted, next succeeds.
	nowSec += 15
	recOk := httptest.NewRecorder()
	reqOk := httptest.NewRequest(http.MethodPost, "/v1/quote", bytes.NewBufferString(reqBody))
	reqOk.Header.Set("Authorization", "Bearer super-secret-rfq-token")
	h.ServeHTTP(recOk, reqOk)
	if recOk.Code != http.StatusOK {
		t.Fatalf("expected open notional freed after TTL expiry, got %d (%s)", recOk.Code, recOk.Body.String())
	}

	// 3. clientIP honors TrustedProxies CIDR and ignores spoofed XFF from untrusted remotes.
	trustedReq := httptest.NewRequest(http.MethodGet, "/v1/info", nil)
	trustedReq.RemoteAddr = "10.5.5.5:1234"
	trustedReq.Header.Set("X-Forwarded-For", "203.0.113.55")
	if got := svc.clientIP(trustedReq); got != "203.0.113.55" {
		t.Fatalf("expected trusted proxy to extract 203.0.113.55, got %q", got)
	}
	untrustedReq := httptest.NewRequest(http.MethodGet, "/v1/info", nil)
	untrustedReq.RemoteAddr = "198.51.100.12:1234"
	untrustedReq.Header.Set("X-Forwarded-For", "203.0.113.55")
	if got := svc.clientIP(untrustedReq); got != "198.51.100.12" {
		t.Fatalf("expected untrusted proxy to keep 198.51.100.12, got %q", got)
	}

	// 4. rateBuckets stays bounded at maxRateBuckets.
	for i := 0; i < maxRateBuckets+50; i++ {
		svc.allowRate("192.0.2." + strconv.Itoa(i))
	}
	if len(svc.rateBuckets) > maxRateBuckets {
		t.Fatalf("rateBuckets exceeded cap %d: got %d", maxRateBuckets, len(svc.rateBuckets))
	}

	// 5. /metrics endpoint returns Prometheus counters.
	mRec := httptest.NewRecorder()
	h.ServeHTTP(mRec, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	if mRec.Code != http.StatusOK || !bytes.Contains(mRec.Body.Bytes(), []byte("astroperp_rfq_quotes_issued_total")) {
		t.Fatalf("unexpected /metrics output: %d %s", mRec.Code, mRec.Body.String())
	}
}
