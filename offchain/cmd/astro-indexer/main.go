package main

import (
	"context"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/astroperpetual/offchain/pkg/gno"
	"github.com/astroperpetual/offchain/pkg/indexer"
	"github.com/astroperpetual/offchain/pkg/oracle"
	"github.com/astroperpetual/offchain/pkg/store"
)

func envOr(k, def string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return def
}

const defaultRPCCSV = "https://gno.rpc.testnet.cumulo.me:443,https://gnoland-testnet-rpc.itrocket.net:443,https://rpc.onyx.testnets.gno.land:443"

func main() {
	rpcCSV := flag.String("rpc", envOr("ASTROPERP_GNO_RPC", defaultRPCCSV), "Comma-separated Gno RPC endpoints")
	chainID := flag.String("chain-id", envOr("ASTROPERP_CHAIN_ID", "onyx-1"), "Expected Gno chain ID (empty skips startup check)")
	engineRealm := flag.String("engine", envOr("ASTROPERP_ENGINE_REALM", "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine"), "Engine realm path")
	vaultRealm := flag.String("vault", envOr("ASTROPERP_VAULT_REALM", "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/lp_vault"), "LP vault realm path")
	boltURL := flag.String("bolt-url", envOr("ASTRO_BOLT_URL", "https://astro-oracle-six.vercel.app/api/bolt"), "AstroOracle Bolt URL")
	aggURL := flag.String("agg-url", envOr("ASTRO_AGGREGATOR_URL", "https://astro-oracle-six.vercel.app/api/pull"), "AstroOracle Pull Aggregator URL")
	dataDir := flag.String("data", envOr("ASTROPERP_DATA_DIR", "./data/indexer"), "Indexer store directory")
	startHeight := flag.Int64("start-height", 0, "Optional start block height")
	listen := flag.String("listen", envOr("ASTROPERP_INDEXER_LISTEN", "127.0.0.1:8092"), "HTTP REST + SSE listen address")
	poll := flag.Duration("poll", 3*time.Second, "Poll interval")
	flag.Parse()

	rpcCli, err := gno.NewClient(strings.Split(*rpcCSV, ","), 8*time.Second)
	if err != nil {
		log.Fatal(err)
	}
	if strings.TrimSpace(*chainID) != "" {
		stCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		stInfo, stErr := rpcCli.Status(stCtx)
		cancel()
		if stErr != nil {
			log.Fatalf("astro-indexer: failed to verify RPC chain-id %q: %v", *chainID, stErr)
		}
		if stInfo.ChainID != *chainID {
			log.Fatalf("astro-indexer: chain-id mismatch: configured %q, RPC reported %q", *chainID, stInfo.ChainID)
		}
	}
	st, err := store.NewFileStore(*dataDir)
	if err != nil {
		log.Fatal(err)
	}
	oraCli := oracle.NewClient(*boltURL, *aggURL, 5*time.Second)
	svc := indexer.NewService(indexer.Config{
		EngineRealm:  *engineRealm,
		VaultRealm:   *vaultRealm,
		PollInterval: *poll,
		StartHeight:  *startHeight,
	}, rpcCli, oraCli, st)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	srv := &http.Server{
		Addr:              *listen,
		Handler:           svc.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      0, // keep disabled for SSE /v1/stream
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}
	go func() {
		log.Printf("astro-indexer listening on %s (data=%s, engine=%s)", *listen, *dataDir, *engineRealm)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Printf("http server error: %v", err)
			stop()
		}
	}()

	svc.Run(ctx)
	shutCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutCtx)
}
