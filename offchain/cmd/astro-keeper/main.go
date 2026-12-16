package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/astroperpetual/offchain/pkg/gno"
	"github.com/astroperpetual/offchain/pkg/keeper"
	"github.com/astroperpetual/offchain/pkg/oracle"
)

func readPasswordFile(path string) (string, error) {
	info, err := os.Stat(path)
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() {
		return "", fmt.Errorf("password-file %s is not a regular file", path)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm()&0o077 != 0 {
		return "", fmt.Errorf("password-file %s permissions %04o too permissive (require 0600)", path, info.Mode().Perm())
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(string(raw)), nil
}

func envOr(k, def string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return def
}

func envOrBool(k string, def bool) bool {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			return b
		}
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
	vaultRealm := flag.String("vault", envOr("ASTROPERP_VAULT_REALM", "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/lp_vault"), "LP vault realm path")
	boltURL := flag.String("bolt-url", envOr("ASTRO_BOLT_URL", "https://astro-oracle-six.vercel.app/api/bolt"), "Comma-separated AstroOracle Bolt URLs")
	aggURL := flag.String("agg-url", envOr("ASTRO_AGGREGATOR_URL", "https://astro-oracle-six.vercel.app/api/pull"), "Comma-separated AstroOracle Pull Aggregator URLs")
	gnokeyBin := flag.String("gnokey-bin", envOr("ASTROPERP_GNOKEY_BIN", "gnokey"), "Path to gnokey binary (v1.7.1+ / v1.8.1+)")
	keyName := flag.String("key", envOr("ASTROPERP_KEEPER_KEY", ""), "gnokey account name")
	password := flag.String("password", os.Getenv("ASTROPERP_KEEPER_PASSWORD"), "gnokey password")
	passwordFile := flag.String("password-file", envOr("ASTROPERP_KEEPER_PASSWORD_FILE", ""), "Path to 0600 file containing gnokey password")
	homeDir := flag.String("home", os.Getenv("GNOHOME"), "gnokey home dir")
	gasFee := flag.String("gas-fee", envOr("ASTROPERP_GAS_FEE", "1000000ugnot"), "Transaction gas fee")
	gasWanted := flag.Uint64("gas-wanted", envOrUint64("ASTROPERP_GAS_WANTED", 45_000_000), "Transaction gas wanted")
	maxDeposit := flag.String("max-deposit", envOr("ASTROPERP_MAX_DEPOSIT", "10000000ugnot"), "Transaction max storage deposit")
	dryRun := flag.Bool("dry-run", envOrBool("ASTROPERP_KEEPER_DRY_RUN", true), "Dry-run mode (no broadcast)")
	listen := flag.String("listen", envOr("ASTROPERP_KEEPER_LISTEN", "127.0.0.1:8091"), "HTTP health/metrics address")
	poll := flag.Duration("poll", envOrDuration("ASTROPERP_KEEPER_POLL", 2*time.Second), "Poll interval")
	marketFailBackoff := flag.Duration("market-fail-backoff", envOrDuration("ASTROPERP_KEEPER_MARKET_FAIL_BACKOFF", 2*time.Second), "Failure backoff duration for MARKET order batches")
	fundingInterval := flag.Duration("funding-interval", envOrDuration("ASTROPERP_KEEPER_FUNDING_INTERVAL", 60*time.Minute), "Periodic SettleFunding interval for active markets (0 disables)")
	minRebalanceUgnot := flag.Uint64("min-rebalance-ugnot", envOrUint64("ASTROPERP_KEEPER_MIN_REBALANCE_UGNOT", 0), "Min treasury ugnot threshold before calling BuyTreasuryUgnot (requires pre-approved aUSDC allowance on VaultRealm; 0 disables)")
	rebalanceSlippageBps := flag.Uint64("rebalance-slippage-bps", envOrUint64("ASTROPERP_KEEPER_REBALANCE_SLIPPAGE_BPS", 50), "Slippage tolerance in bps for BuyTreasuryUgnot")
	minLiqBonusUSD := flag.Uint64("min-liq-bonus-usd", envOrUint64("ASTROPERP_KEEPER_MIN_LIQ_BONUS_USD", 1_00000000), "Min estimated liquidation bonus in USD (1e8) before broadcasting (0 disables)")
	flag.Parse()

	resolvedPassword := *password
	if pf := strings.TrimSpace(*passwordFile); pf != "" {
		p, err := readPasswordFile(pf)
		if err != nil {
			log.Fatal(err)
		}
		resolvedPassword = p
	}
	if !*dryRun && strings.TrimSpace(*keyName) == "" {
		log.Fatal("astro-keeper: -dry-run=false requires a non-empty -key / ASTROPERP_KEEPER_KEY")
	}
	isDryRun := *dryRun || strings.TrimSpace(*keyName) == ""

	eps := strings.Split(*rpcCSV, ",")
	rpcCli, err := gno.NewClient(eps, 8*time.Second)
	if err != nil {
		log.Fatal(err)
	}
	if strings.TrimSpace(*chainID) != "" {
		stCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		stInfo, stErr := rpcCli.Status(stCtx)
		cancel()
		if stErr != nil {
			log.Fatalf("astro-keeper: failed to verify RPC chain-id %q: %v", *chainID, stErr)
		}
		if stInfo.ChainID != *chainID {
			log.Fatalf("astro-keeper: chain-id mismatch: configured %q, RPC reported %q", *chainID, stInfo.ChainID)
		}
	}
	oraCli := oracle.NewClient(*boltURL, *aggURL, 5*time.Second)
	oraCli.SetMaxTickAge(30 * time.Second)
	tx := gno.NewBroadcaster(gno.BroadcasterConfig{
		GnokeyBin:  *gnokeyBin,
		KeyName:    *keyName,
		Password:   resolvedPassword,
		HomeDir:    *homeDir,
		ChainID:    *chainID,
		Remote:     strings.TrimSpace(eps[0]),
		Remotes:    eps,
		GasFee:     *gasFee,
		GasWanted:  *gasWanted,
		MaxDeposit: *maxDeposit,
		DryRun:     isDryRun,
	})

	svc := keeper.NewService(keeper.Config{
		EngineRealm:               *engineRealm,
		VaultRealm:                *vaultRealm,
		PollInterval:              *poll,
		MarketFailBackoff:         *marketFailBackoff,
		FundingInterval:           *fundingInterval,
		MinTreasuryRebalanceUgnot: *minRebalanceUgnot,
		RebalanceSlippageBps:      *rebalanceSlippageBps,
		MinLiqBonusUSD:            *minLiqBonusUSD,
		DryRun:                    isDryRun,
	}, rpcCli, oraCli, tx)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	srv := &http.Server{
		Addr:              *listen,
		Handler:           svc.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}
	go func() {
		log.Printf("astro-keeper listening on %s (dry_run=%v, engine=%s)", *listen, isDryRun, *engineRealm)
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
