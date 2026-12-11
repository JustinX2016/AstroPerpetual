package oracle

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestFetchTickAfterAndFallback(t *testing.T) {
	boltSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/ticks/at":
			q := r.URL.Query()
			if q.Get("feed") == "BTC/USD" && q.Get("after_ts") == "1700000105" && q.Get("max_ts") == "1700000130" {
				_, _ = w.Write([]byte(`{"feed_id":"BTC/USD","decimals":8,"mark_price":5000000000000,"timestamp":1700000110,"threshold":3,"signer_count":3,"quorum_met":true,"packed_observations":"obs1"}`))
				return
			}
			http.Error(w, "bad query params", http.StatusBadRequest)
		case "/v1/ticks":
			_, _ = w.Write([]byte(`{"ticks":[{"feed_id":"BTC/USD","decimals":8,"mark_price":5010000000000,"timestamp":1700000120,"threshold":3,"signer_count":3,"quorum_met":true,"packed_observations":"obs-btc"},{"feed_id":"ETH/USD","decimals":8,"mark_price":300000000000,"timestamp":1700000120,"threshold":3,"signer_count":3,"quorum_met":true,"packed_observations":"obs-eth"}]}`))
		default:
			http.Error(w, "miss", http.StatusNotFound)
		}
	}))
	defer boltSrv.Close()

	aggSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"feeds":[{"feed_id":"GNOT/USD","decimals":8,"median_price":4100000,"median_timestamp":1700000115,"threshold":3,"signer_count":3,"quorum_met":true,"packed_observations":"gnot-obs"}]}`))
	}))
	defer aggSrv.Close()

	cli := NewClient(boltSrv.URL, aggSrv.URL, 2*time.Second)
	tk, err := cli.FetchTickAfter(context.Background(), "BTC/USD", 1700000105, 1700000130)
	if err != nil || tk.EffectivePrice() != 5000000000000 || tk.PackedObservations != "obs1" {
		t.Fatalf("unexpected FetchTickAfter result: %+v err=%v", tk, err)
	}

	gnot, err := cli.FetchLatest(context.Background(), "GNOT/USD")
	if err != nil || gnot.EffectivePrice() != 4100000 || gnot.PackedObservations != "gnot-obs" {
		t.Fatalf("unexpected fallback result: %+v err=%v", gnot, err)
	}

	all, err := cli.FetchAllLatest(context.Background())
	if err != nil || len(all) != 2 || all["BTC/USD"].PackedObservations != "obs-btc" || all["ETH/USD"].PackedObservations != "obs-eth" {
		t.Fatalf("unexpected FetchAllLatest result: %+v err=%v", all, err)
	}
}

func TestRejectsZeroPriceOrNonPositiveTimestamp(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/ticks/at":
			_, _ = w.Write([]byte(`{"feed_id":"BTC/USD","mark_price":0,"timestamp":1700000110,"quorum_met":true,"packed_observations":"obs"}`))
		case "/v1/ticks/BTC%2FUSD", "/v1/ticks/BTC/USD":
			_, _ = w.Write([]byte(`{"feed_id":"BTC/USD","mark_price":50000,"timestamp":0,"quorum_met":true,"packed_observations":"obs"}`))
		case "/v1/ticks":
			_, _ = w.Write([]byte(`{"ticks":[{"feed_id":"BTC/USD","mark_price":0,"timestamp":1700000110,"quorum_met":true,"packed_observations":"obs"},{"feed_id":"ETH/USD","mark_price":300,"timestamp":-5,"quorum_met":true,"packed_observations":"obs"}]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	cli := NewClient(srv.URL, "", 2*time.Second)
	if _, err := cli.FetchTickAfter(context.Background(), "BTC/USD", 1700000100, 1700000200); err == nil {
		t.Fatal("expected FetchTickAfter to reject zero price / timestamp")
	}
	if _, err := cli.FetchLatest(context.Background(), "BTC/USD"); err == nil {
		t.Fatal("expected FetchLatest to reject non-positive timestamp")
	}
	if _, err := cli.FetchAllLatest(context.Background()); err == nil {
		t.Fatal("expected FetchAllLatest to reject invalid ticks")
	}
}
