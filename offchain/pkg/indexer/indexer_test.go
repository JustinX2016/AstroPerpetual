package indexer

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/astroperpetual/offchain/pkg/gno"
	"github.com/astroperpetual/offchain/pkg/store"
)

type fakeGno struct {
	failQEval bool
}

func (f *fakeGno) Status(context.Context) (gno.StatusInfo, error) {
	return gno.StatusInfo{ChainID: "onyx-1", BlockHeight: 100, BlockTime: time.Unix(1700000100, 0)}, nil
}

func (f *fakeGno) BlockTime(_ context.Context, h int64) (time.Time, error) {
	return time.Unix(1700000000+h, 0), nil
}

func (f *fakeGno) QEvalJSON(_ context.Context, expr string, dst any) error {
	if f.failQEval {
		return errors.New("rpc https://secret-node.internal:443 HTTP 502: internal trace")
	}
	var raw string
	switch {
	case expr == "r/engine.ExportMarketsJSON()":
		raw = `{"markets":[{"market_id":"BTC-USD","feed_id":"BTC/USD"}]}`
	case expr == `r/vault.ExportVaultJSON("")`:
		raw = `{"lp_pool_ausdc":100000000000,"alp_total_supply":100000000000,"insurance_ausdc":5000000000,"loss_rebate_ausdc":250000000,"senior_pool_ausdc":60000000000,"junior_pool_ausdc":40000000000,"salp_total_supply":60000000000}`
	default:
		raw = `{}`
	}
	return json.Unmarshal([]byte(raw), dst)
}

func (f *fakeGno) BlockEvents(_ context.Context, h int64) ([]gno.GnoEvent, error) {
	if h == 100 {
		return []gno.GnoEvent{
			{
				Type:    "OrderExecuted",
				PkgPath: "r/engine",
				Attrs: map[string]string{
					"order_id":        "9",
					"trader":          "g1bob",
					"market_id":       "BTC-USD",
					"side":            "SHORT",
					"reduce_only":     "false",
					"size_usd":        "500000000000",
					"exec_price":      "5000000000000",
					"fee_usd":         "0",
					"cow_matched_usd": "200000000000",
					"rebate_usd":      "50000000",
					"fee_mode":        "PNL_SHARE",
					"clearing_mode":   "cow_batch",
					"realized_pnl":    "0",
				},
			},
			{
				Type:    "PositionSoftLiquidated",
				PkgPath: "r/engine",
				Attrs: map[string]string{
					"trader":       "g1alice",
					"market_id":    "ETH-BTC",
					"side":         "LONG",
					"closed_usd":   "250000000000",
					"mark_price":   "3500000",
					"bonus_usd":    "50000000",
					"realized_pnl": "-1200000000",
				},
			},
			{
				Type:    "PositionLiquidated",
				PkgPath: "r/engine",
				Attrs: map[string]string{
					"trader":     "g1charlie",
					"market_id":  "BTC-USD",
					"side":       "SHORT",
					"kind":       "hard",
					"mark_price": "5500000000000",
				},
			},
			{
				Type:    "OrderExecuted",
				PkgPath: "",
				Attrs: map[string]string{
					"order_id":  "999",
					"trader":    "g1spoof",
					"market_id": "BTC-USD",
					"side":      "LONG",
					"size_usd":  "100",
				},
			},
		}, nil
	}
	return nil, nil
}

func TestIndexerSyncAndHTTP(t *testing.T) {
	st, err := store.NewFileStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	svc := NewService(Config{EngineRealm: "r/engine", VaultRealm: "r/vault", StartHeight: 100}, &fakeGno{}, nil, st)
	if err := svc.SyncOnce(context.Background()); err != nil {
		t.Fatal(err)
	}

	req := httptest.NewRequest(http.MethodGet, "/v1/trades?market=BTC-USD", nil)
	rec := httptest.NewRecorder()
	svc.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var out struct {
		Trades []store.Trade `json:"trades"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || len(out.Trades) != 2 ||
		out.Trades[1].OrderID != 9 || out.Trades[1].CowMatchedUSD != 200000000000 ||
		out.Trades[1].RebateUSD != 50000000 || out.Trades[1].FeeMode != "PNL_SHARE" ||
		out.Trades[1].ClearingMode != "cow_batch" ||
		out.Trades[0].OrderType != "LIQ" || out.Trades[0].ClearingMode != "hard" {
		t.Fatalf("unexpected /v1/trades response: %s", rec.Body.String())
	}
	if spoof := st.Trades("BTC-USD", "g1spoof", 10); len(spoof) != 0 {
		t.Fatalf("expected empty PkgPath event to be rejected, got %+v", spoof)
	}

	softTrades := st.Trades("ETH-BTC", "", 10)
	if len(softTrades) != 1 || softTrades[0].OrderType != "SOFT_LIQ" || softTrades[0].SizeUSD != 250000000000 {
		t.Fatalf("expected indexed PositionSoftLiquidated trade, got %+v", softTrades)
	}

	vStats := st.VaultStats(5)
	if len(vStats) != 1 || vStats[0].LossRebateAusdc != 250000000 || vStats[0].SeniorPoolAusdc != 60000000000 || vStats[0].SALPSupply != 60000000000 {
		t.Fatalf("expected v2 vault snapshot fields, got %+v", vStats)
	}
}

func TestIndexerHTTPValidationCORSAndSSECap(t *testing.T) {
	t.Setenv("ASTROPERP_CORS_ORIGIN", "https://app.astroperp.example")
	st, err := store.NewFileStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rpc := &fakeGno{}
	svc := NewService(Config{EngineRealm: "r/engine", VaultRealm: "r/vault"}, rpc, nil, st)
	h := svc.Handler()

	// Method restriction.
	postRec := httptest.NewRecorder()
	h.ServeHTTP(postRec, httptest.NewRequest(http.MethodPost, "/v1/trades", nil))
	if postRec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405 on POST, got %d", postRec.Code)
	}
	if got := postRec.Header().Get("Access-Control-Allow-Origin"); got != "https://app.astroperp.example" {
		t.Fatalf("unexpected CORS origin header: %q", got)
	}

	// Address validation.
	badAddr := httptest.NewRecorder()
	h.ServeHTTP(badAddr, httptest.NewRequest(http.MethodGet, "/v1/positions/invalid", nil))
	if badAddr.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on invalid address, got %d", badAddr.Code)
	}
	validAddr := httptest.NewRecorder()
	h.ServeHTTP(validAddr, httptest.NewRequest(http.MethodGet, "/v1/positions/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x", nil))
	if validAddr.Code != http.StatusOK {
		t.Fatalf("expected 200 on valid address, got %d", validAddr.Code)
	}

	// Upstream RPC errors are masked.
	rpc.failQEval = true
	errRec := httptest.NewRecorder()
	h.ServeHTTP(errRec, httptest.NewRequest(http.MethodGet, "/v1/markets", nil))
	if errRec.Code != http.StatusBadGateway || strings.Contains(errRec.Body.String(), "secret-node") {
		t.Fatalf("expected masked 502 error, got %d body=%q", errRec.Code, errRec.Body.String())
	}

	// SSE client cap returns 503.
	svc.mu.Lock()
	for i := 0; i < maxSSEClients; i++ {
		svc.subs[make(chan store.Trade)] = struct{}{}
	}
	svc.mu.Unlock()
	sseRec := httptest.NewRecorder()
	h.ServeHTTP(sseRec, httptest.NewRequest(http.MethodGet, "/v1/stream", nil))
	if sseRec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when SSE subscribers full, got %d", sseRec.Code)
	}
}

type v31FakeGno struct {
	exprs []string
}

func (f *v31FakeGno) Status(context.Context) (gno.StatusInfo, error) {
	return gno.StatusInfo{ChainID: "onyx-1", BlockHeight: 205, BlockTime: time.Unix(1700000205, 0)}, nil
}

func (f *v31FakeGno) BlockTime(_ context.Context, h int64) (time.Time, error) {
	return time.Unix(1700000000+h, 0), nil
}

func (f *v31FakeGno) QEvalJSON(_ context.Context, expr string, dst any) error {
	f.exprs = append(f.exprs, expr)
	switch {
	case strings.Contains(expr, "ExportPendingOrdersJSON(10,25)"):
		return json.Unmarshal([]byte(`{"total":11,"orders":[{"order_id":5}]}`), dst)
	case strings.Contains(expr, "ExportPendingLPRequestsJSON(2,50)"):
		return json.Unmarshal([]byte(`{"total":3,"requests":[{"request_id":9,"action":"DEPOSIT"}]}`), dst)
	case strings.Contains(expr, "ExportRecentTradesJSON"):
		return json.Unmarshal([]byte(`{"trades":[{"trader":"g1liq","market_id":"BTC-USD","side":"LONG","size_usd":400000000000,"exec_price":5000000000000,"fee_usd":200000000,"realized_pnl":"-100000000"}]}`), dst)
	case strings.Contains(expr, "ExportVaultJSON"):
		return json.Unmarshal([]byte(`{"lp_pool_ausdc":1000}`), dst)
	default:
		return json.Unmarshal([]byte(`{"markets":[]}`), dst)
	}
}

func (f *v31FakeGno) BlockEvents(_ context.Context, h int64) ([]gno.GnoEvent, error) {
	if h == 201 {
		return []gno.GnoEvent{
			{
				Type:    "RFQFilled",
				PkgPath: "r/engine",
				Attrs: map[string]string{
					"market_id":     "ETH-USD",
					"maker":         "g1maker",
					"taker":         "g1taker",
					"maker_is_buy":  "true",
					"quote_price":   "320000000000",
					"fill_size_usd": "100000000000",
					"nonce":         "42",
				},
			},
			{
				Type:    "PositionLiquidated",
				PkgPath: "r/engine",
				Attrs: map[string]string{
					"trader":     "g1liq",
					"market_id":  "BTC-USD",
					"side":       "LONG",
					"kind":       "hard",
					"mark_price": "5000000000000",
				},
			},
		}, nil
	}
	return nil, nil
}

func TestIndexerV31RFQFilledPaginationAndMultiCORS(t *testing.T) {
	t.Setenv("ASTROPERP_CORS_ORIGIN", "https://perp.astroteam.site, http://localhost:5173")
	st, err := store.NewFileStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rpc := &v31FakeGno{}
	svc := NewService(Config{EngineRealm: "r/engine", VaultRealm: "r/vault", StartHeight: 201}, rpc, nil, st)
	if err := svc.SyncOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	rfqTrades := st.Trades("ETH-USD", "", 10)
	if len(rfqTrades) != 2 || rfqTrades[0].Timestamp != 1700000201 || rfqTrades[0].Nonce != 42 {
		t.Fatalf("expected 2 RFQ trades at historical blockTime=1700000201, got %+v", rfqTrades)
	}
	liqTrades := st.Trades("BTC-USD", "g1liq", 10)
	if len(liqTrades) != 1 || liqTrades[0].SizeUSD != 400000000000 {
		t.Fatalf("expected backfilled legacy Onyx PositionLiquidated trade, got %+v", liqTrades)
	}

	h := svc.Handler()
	req := httptest.NewRequest(http.MethodGet, "/v1/orders?offset=10&limit=25", nil)
	req.Header.Set("Origin", "http://localhost:5173")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Header().Get("Access-Control-Allow-Origin") != "http://localhost:5173" {
		t.Fatalf("unexpected orders response or CORS header: code=%d origin=%q", rec.Code, rec.Header().Get("Access-Control-Allow-Origin"))
	}

	lpReq := httptest.NewRequest(http.MethodGet, "/v1/lp-requests?offset=2&limit=50", nil)
	lpReq.Header.Set("Origin", "https://evil.example")
	lpRec := httptest.NewRecorder()
	h.ServeHTTP(lpRec, lpReq)
	if lpRec.Code != http.StatusOK || lpRec.Header().Get("Access-Control-Allow-Origin") != "" || !strings.Contains(lpRec.Body.String(), `"request_id":9`) {
		t.Fatalf("unexpected lp-requests response or disallowed CORS: code=%d origin=%q body=%s", lpRec.Code, lpRec.Header().Get("Access-Control-Allow-Origin"), lpRec.Body.String())
	}
}
