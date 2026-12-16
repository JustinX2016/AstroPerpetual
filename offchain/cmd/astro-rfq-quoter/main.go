// astro-rfq-quoter serves HTTP /health, /v1/info, and POST /v1/quote endpoints
// for AstroPerp's ASTROPERP_RFQ_V1 off-chain maker quoting engine.
// Without -key-file and -maker, it runs strictly in unsigned indicative mode.
package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/astroperpetual/offchain/pkg/gno"
	"github.com/astroperpetual/offchain/pkg/oracle"
	"github.com/astroperpetual/offchain/pkg/rfq"
)

func envOr(k, def string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return def
}

func envOrUint64(k string, def uint64) uint64 {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		if n, err := strconv.ParseUint(v, 10, 64); err == nil {
			return n
		}
	}
	return def
}

func envOrDuration(k string, def time.Duration) time.Duration {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		if d, err := time.ParseDuration(v); err == nil {
			return d
		}
	}
	return def
}

const defaultRPCCSV = "https://gno.rpc.testnet.cumulo.me:443,https://gnoland-testnet-rpc.itrocket.net:443,https://rpc.onyx.testnets.gno.land:443"

func main() {
	rpcCSV := flag.String("rpc", envOr("ASTROPERP_GNO_RPC", defaultRPCCSV), "Comma-separated Gno RPC endpoints")
	chainID := flag.String("chain-id", envOr("ASTROPERP_CHAIN_ID", "onyx-1"), "Gno chain ID")
	engineRealm := flag.String("engine", envOr("ASTROPERP_ENGINE_REALM", "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine"), "Engine realm path")
	ausdcRealm := flag.String("ausdc", envOr("ASTROPERP_AUSDC_REALM", "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/ausdc"), "aUSDC realm path for maker balance/allowance checks")
	boltURL := flag.String("bolt-url", envOr("ASTRO_BOLT_URL", "https://astro-oracle-six.vercel.app/api/bolt"), "Comma-separated AstroOracle Bolt URLs")
	aggURL := flag.String("agg-url", envOr("ASTRO_AGGREGATOR_URL", "https://astro-oracle-six.vercel.app/api/pull"), "Comma-separated AstroOracle Pull Aggregator URLs")
	listen := flag.String("listen", envOr("ASTROPERP_RFQ_LISTEN", "127.0.0.1:8093"), "HTTP listen address")
	corsOrigin := flag.String("cors-origin", envOr("ASTROPERP_CORS_ORIGIN", "https://perp.astroteam.site"), "Allowed CORS origins (comma-separated or *)")
	maker := flag.String("maker", envOr("ASTROPERP_RFQ_MAKER", ""), "Registered Gno maker g1... address (empty = indicative mode)")
	keyFile := flag.String("key-file", envOr("ASTROPERP_RFQ_KEY_FILE", ""), "Path to 0600 file containing hex Ed25519 32-byte seed or 64-byte private key")
	spreadBps := flag.Uint64("spread-bps", envOrUint64("ASTROPERP_RFQ_SPREAD_BPS", 4), "Total bid/ask RFQ spread in bps around live oracle mark")
	quoteTTL := flag.Duration("quote-ttl", envOrDuration("ASTROPERP_RFQ_QUOTE_TTL", 15*time.Second), "Signed/indicative quote TTL")
	maxSizeUSD := flag.Uint64("max-size-usd", envOrUint64("ASTROPERP_RFQ_MAX_SIZE_USD", 500_000*100_000_000), "Max USD size (1e8) per RFQ quote")
	maxOpenNotional := flag.Uint64("max-open-notional-usd", envOrUint64("ASTROPERP_RFQ_MAX_OPEN_NOTIONAL_USD", 0), "Max aggregate in-flight signed RFQ notional in USD (1e8; 0 disables)")
	makerCollBps := flag.Uint64("maker-collateral-bps", envOrUint64("ASTROPERP_RFQ_MAKER_COLLATERAL_BPS", 2000), "Maker collateralization ratio in bps")
	apiKey := flag.String("api-key", envOr("ASTROPERP_RFQ_API_KEY", ""), "Optional Bearer token required on POST /v1/quote")
	trustedProxies := flag.String("trusted-proxies", envOr("ASTROPERP_TRUSTED_PROXIES", ""), "Comma-separated CIDR/IP list allowed to forward client IP headers")
	flag.Parse()

	var privHex string
	if kf := strings.TrimSpace(*keyFile); kf != "" {
		var err error
		privHex, err = rfq.LoadKeyHexFile(kf)
		if err != nil {
			log.Fatal(err)
		}
	}

	rpcCli, err := gno.NewClient(strings.Split(*rpcCSV, ","), 8*time.Second)
	if err != nil {
		log.Fatal(err)
	}
	if strings.TrimSpace(*chainID) != "" {
		stCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		stInfo, stErr := rpcCli.Status(stCtx)
		cancel()
		if stErr != nil {
			log.Fatalf("astro-rfq-quoter: failed to verify RPC chain-id %q: %v", *chainID, stErr)
		}
		if stInfo.ChainID != *chainID {
			log.Fatalf("astro-rfq-quoter: chain-id mismatch: configured %q, RPC reported %q", *chainID, stInfo.ChainID)
		}
	}
	oraCli := oracle.NewClient(*boltURL, *aggURL, 5*time.Second)
	oraCli.SetMaxTickAge(30 * time.Second)

	svc, err := rfq.NewService(rfq.Config{
		ChainID:            *chainID,
		EngineRealm:        *engineRealm,
		AusdcRealm:         *ausdcRealm,
		MakerAddress:       *maker,
		PrivateKeyHex:      privHex,
		SpreadBps:          *spreadBps,
		QuoteTTL:           *quoteTTL,
		MaxSizeUSD:         *maxSizeUSD,
		MaxOpenNotionalUSD: *maxOpenNotional,
		MakerCollateralBps: *makerCollBps,
		APIKey:             *apiKey,
		TrustedProxies:     *trustedProxies,
		CORSOrigin:         *corsOrigin,
	}, rpcCli, oraCli)
	if err != nil {
		log.Fatal(err)
	}
	privHex = "" // clear local reference once held in service

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	initCtx, cancelInit := context.WithTimeout(ctx, 8*time.Second)
	svc.InitMinNonce(initCtx)
	svc.VerifyMakerStatus(initCtx)
	cancelInit()

	srv := &http.Server{
		Addr:              *listen,
		Handler:           svc.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}

	go func() {
		mode := "indicative"
		if strings.TrimSpace(*maker) != "" {
			mode = "signed"
		}
		log.Printf("astro-rfq-quoter listening on %s (mode=%s engine=%s)", *listen, mode, *engineRealm)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()

	<-ctx.Done()
	shutCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutCtx)
}
