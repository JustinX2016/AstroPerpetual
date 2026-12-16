package gno

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestClientFailoverQEvalAndBlockEvents(t *testing.T) {
	var calls atomic.Int32
	bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "upstream down", http.StatusServiceUnavailable)
	}))
	defer bad.Close()

	good := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		var req rpcReq
		_ = json.NewDecoder(r.Body).Decode(&req)
		switch req.Method {
		case "status":
			_, _ = w.Write([]byte(`{"result":{"node_info":{"network":"onyx-1"},"sync_info":{"latest_block_height":"1772956","latest_block_time":"2026-12-11T03:00:00Z"}}}`))
		case "abci_query":
			val := base64.StdEncoding.EncodeToString([]byte(`("{\"paused\":false}" string)`))
			_, _ = w.Write([]byte(`{"result":{"response":{"ResponseBase":{"Data":"` + val + `"}}}}`))
		case "block_results":
			_, _ = w.Write([]byte(`{"result":{"results":{"deliver_tx":[{"ResponseBase":{"Events":[{"type":"OrderExecuted","pkg_path":"gno.land/r/test/engine","attrs":[{"key":"order_id","value":"7"}]}]}}]}}}`))
		}
	}))
	defer good.Close()

	cli, err := NewClient([]string{bad.URL, good.URL}, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	st, err := cli.Status(ctx)
	if err != nil || st.ChainID != "onyx-1" || st.BlockHeight != 1772956 {
		t.Fatalf("unexpected status: %+v err=%v", st, err)
	}

	var decoded struct {
		Paused bool `json:"paused"`
	}
	if err := cli.QEvalJSON(ctx, `test.ExportStateJSON()`, &decoded); err != nil || decoded.Paused {
		t.Fatalf("unexpected qeval json: %+v err=%v", decoded, err)
	}

	evs, err := cli.BlockEvents(ctx, 1772956)
	if err != nil || len(evs) != 1 || evs[0].Type != "OrderExecuted" || evs[0].Attrs["order_id"] != "7" {
		t.Fatalf("unexpected block events: %+v err=%v", evs, err)
	}
	if calls.Load() != 3 {
		t.Fatalf("expected 3 failover calls, got %d", calls.Load())
	}
}

func TestDryRunBroadcaster(t *testing.T) {
	b := NewBroadcaster(BroadcasterConfig{DryRun: true, ChainID: "onyx-1"})
	out, err := b.Call(context.Background(), "gno.land/r/test/engine", "ExecuteOrder", []string{"1", "obs", ""}, "")
	if err != nil || out == "" {
		t.Fatalf("unexpected dry-run output: %q err=%v", out, err)
	}
}

func TestClientStickyCooldownSkipsFailedEndpoint(t *testing.T) {
	var badHits atomic.Int32
	var goodHits atomic.Int32

	bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		badHits.Add(1)
		http.Error(w, "bad gateway", http.StatusBadGateway)
	}))
	defer bad.Close()

	good := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		goodHits.Add(1)
		_, _ = w.Write([]byte(`{"result":{"node_info":{"network":"onyx-1"},"sync_info":{"latest_block_height":"1774000","latest_block_time":"2026-12-11T04:00:00Z"}}}`))
	}))
	defer good.Close()

	cli, err := NewClient([]string{bad.URL, good.URL}, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	for i := 0; i < 3; i++ {
		if _, err := cli.Status(ctx); err != nil {
			t.Fatalf("call %d failed: %v", i, err)
		}
	}
	if badHits.Load() != 1 {
		t.Fatalf("expected bad endpoint to be hit once before cooldown, got %d", badHits.Load())
	}
	if goodHits.Load() != 3 {
		t.Fatalf("expected good endpoint to serve 3 calls, got %d", goodHits.Load())
	}
}

func TestResolveRemotesAndTransientClassifier(t *testing.T) {
	got := resolveRemotes([]string{" https://cumulo.example/ ", "https://itrocket.example", "https://cumulo.example"}, "https://itrocket.example/")
	if len(got) != 2 || got[0] != "https://cumulo.example" || got[1] != "https://itrocket.example" {
		t.Fatalf("unexpected resolveRemotes: %+v", got)
	}

	if !isTransientBroadcastErr("HTTP 502 Bad Gateway", errors.New("exit status 1")) {
		t.Fatal("expected 502 Bad Gateway to be classified transient")
	}
	if !isTransientBroadcastErr("account sequence mismatch", errors.New("exit status 1")) {
		t.Fatal("expected account sequence mismatch to be classified transient")
	}
	if isTransientBroadcastErr("panic: engine: order not found", errors.New("exit status 1")) {
		t.Fatal("expected contract panic not to be classified transient")
	}
}

func TestClientHardeningAndBroadcasterKeyValidation(t *testing.T) {
	var firstHits, secondHits atomic.Int32
	var mode atomic.Int32 // 0=400, 1=rpcErr, 2=429, 3=badTime, 4=deliverErr

	first := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		firstHits.Add(1)
		switch mode.Load() {
		case 0:
			http.Error(w, "bad request", http.StatusBadRequest)
		case 1:
			_, _ = w.Write([]byte(`{"error":{"code":-32000,"message":"vm panic","data":"boom"}}`))
		case 2:
			http.Error(w, "rate limited", http.StatusTooManyRequests)
		case 3:
			_, _ = w.Write([]byte(`{"result":{"node_info":{"network":"onyx-1"},"sync_info":{"latest_block_height":"10","latest_block_time":"not-a-time"}}}`))
		case 4:
			_, _ = w.Write([]byte(`{"result":{"results":{"deliver_tx":[{"ResponseBase":{"Error":"abci err","Events":[{"type":"OrderExecuted","pkg_path":"r/e"}]}},{"ResponseBase":{"Events":[{"type":"OrderExecuted","pkg_path":"r/e"}]}}]}}}`))
		}
	}))
	defer first.Close()

	second := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		secondHits.Add(1)
		_, _ = w.Write([]byte(`{"result":{"node_info":{"network":"onyx-1"},"sync_info":{"latest_block_height":"11","latest_block_time":"2026-12-11T04:00:00Z"}}}`))
	}))
	defer second.Close()

	cli, err := NewClient([]string{first.URL, second.URL}, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	// HTTP 400 should not fail over or cool down endpoint 0.
	mode.Store(0)
	if _, err := cli.Status(ctx); err == nil {
		t.Fatal("expected error on HTTP 400")
	}
	if secondHits.Load() != 0 {
		t.Fatalf("HTTP 400 must not fail over, secondHits=%d", secondHits.Load())
	}

	// JSON-RPC application error should not fail over or cool down endpoint 0.
	mode.Store(1)
	if _, err := cli.Status(ctx); err == nil {
		t.Fatal("expected error on JSON-RPC error")
	}
	if secondHits.Load() != 0 {
		t.Fatalf("JSON-RPC error must not fail over, secondHits=%d", secondHits.Load())
	}

	// Invalid timestamp returns error cleanly.
	mode.Store(3)
	if _, err := cli.Status(ctx); err == nil {
		t.Fatal("expected error on invalid latest_block_time")
	}

	// Failed DeliverTx events are skipped.
	mode.Store(4)
	evs, err := cli.BlockEvents(ctx, 10)
	if err != nil || len(evs) != 1 {
		t.Fatalf("expected 1 successful tx event, got %d (err=%v)", len(evs), err)
	}

	// HTTP 429 fails over and puts endpoint 0 into cooldown, while candidateOrder keeps it as tail fallback.
	mode.Store(2)
	if st, err := cli.Status(ctx); err != nil || st.BlockHeight != 11 {
		t.Fatalf("expected failover on HTTP 429, got %+v err=%v", st, err)
	}
	order := cli.candidateOrder(time.Now())
	if len(order) != 2 || order[0] != 1 || order[1] != 0 {
		t.Fatalf("expected healthy node followed by cooled fallback [1 0], got %v", order)
	}

	// KeyName starting with '-' is rejected.
	b := NewBroadcaster(BroadcasterConfig{KeyName: " --evil", ChainID: "onyx-1"})
	if _, err := b.Call(ctx, "r/e", "Fn", nil, ""); err == nil {
		t.Fatal("expected error for key name starting with '-'")
	}
}

func TestIsTransientRPCErrAndBlockTimeFailover(t *testing.T) {
	if !isTransientRPCErr(-32603, "internal error", "height is not available") {
		t.Fatal("expected -32603 / pruned to be transient")
	}
	if !isTransientRPCErr(-32000, "could not find results for height #100: pruned", "") {
		t.Fatal("expected pruned height to fail over")
	}
	if isTransientRPCErr(-32000, "vm panic", "division by zero") {
		t.Fatal("expected vm panic not to fail over")
	}

	pruned := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"error":{"code":-32000,"message":"height is not available","data":"pruned"}}`))
	}))
	defer pruned.Close()

	archive := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"result":{"block_meta":{"header":{"time":"2026-12-11T05:06:07Z"}}}}`))
	}))
	defer archive.Close()

	cli, err := NewClient([]string{pruned.URL, archive.URL}, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	bt, err := cli.BlockTime(context.Background(), 12345)
	if err != nil {
		t.Fatalf("expected BlockTime failover to archive node, got err=%v", err)
	}
	if bt.Unix() != 1796965567 {
		t.Fatalf("unexpected block time parsed: %v (%d)", bt, bt.Unix())
	}
}
