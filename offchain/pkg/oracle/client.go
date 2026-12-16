// Package oracle fetches M-of-N Ed25519 signed price ticks from AstroOracle Bolt
// (/v1/ticks/at & /v1/ticks/{feed}) with fallback to AstroOracle Pull API (/v1/prices).
package oracle

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

const defaultEndpointCooldown = 30 * time.Second

type Tick struct {
	FeedID             string `json:"feed_id"`
	Decimals           uint8  `json:"decimals"`
	MarkPrice          uint64 `json:"mark_price"`
	MedianPrice        uint64 `json:"median_price"`
	Timestamp          int64  `json:"timestamp"`
	MedianTimestamp    int64  `json:"median_timestamp"`
	Threshold          int    `json:"threshold"`
	SignerCount        int    `json:"signer_count"`
	QuorumMet          bool   `json:"quorum_met"`
	PackedObservations string `json:"packed_observations"`
}

func (t Tick) EffectivePrice() uint64 {
	if t.MarkPrice > 0 {
		return t.MarkPrice
	}
	return t.MedianPrice
}

func (t Tick) EffectiveTimestamp() int64 {
	if t.Timestamp > 0 {
		return t.Timestamp
	}
	return t.MedianTimestamp
}

func (t Tick) isValid() bool {
	return t.QuorumMet && t.PackedObservations != "" && t.EffectivePrice() > 0 && t.EffectiveTimestamp() > 0
}

type Client struct {
	boltURLs       []string
	aggregatorURLs []string
	httpClient     *http.Client
	MaxTickAge     time.Duration
	cooldown       time.Duration

	mu            sync.Mutex
	preferredBolt int
	unhealthyBolt []time.Time
	preferredAgg  int
	unhealthyAgg  []time.Time
}

func splitURLs(csv string) []string {
	parts := strings.Split(csv, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		u := strings.TrimRight(strings.TrimSpace(p), "/")
		if u != "" {
			out = append(out, u)
		}
	}
	return out
}

func NewClient(boltURL, aggregatorURL string, timeout time.Duration) *Client {
	if timeout <= 0 {
		timeout = 5 * time.Second
	}
	bolts := splitURLs(boltURL)
	aggs := splitURLs(aggregatorURL)
	return &Client{
		boltURLs:       bolts,
		aggregatorURLs: aggs,
		httpClient:     &http.Client{Timeout: timeout},
		cooldown:       defaultEndpointCooldown,
		unhealthyBolt:  make([]time.Time, len(bolts)),
		unhealthyAgg:   make([]time.Time, len(aggs)),
	}
}

func (c *Client) SetMaxTickAge(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.MaxTickAge = d
}

func (c *Client) isFresh(tk Tick, now time.Time) bool {
	c.mu.Lock()
	maxAge := c.MaxTickAge
	c.mu.Unlock()
	if maxAge <= 0 {
		return true
	}
	return now.Unix()-tk.EffectiveTimestamp() <= int64(maxAge.Seconds())
}

func (c *Client) orderedCandidates(isBolt bool, now time.Time) []int {
	c.mu.Lock()
	defer c.mu.Unlock()
	var n, pref int
	var unhealthy []time.Time
	if isBolt {
		n = len(c.boltURLs)
		pref = c.preferredBolt
		unhealthy = c.unhealthyBolt
	} else {
		n = len(c.aggregatorURLs)
		pref = c.preferredAgg
		unhealthy = c.unhealthyAgg
	}
	if n == 0 {
		return nil
	}
	healthy := make([]int, 0, n)
	cooled := make([]int, 0, n)
	for i := 0; i < n; i++ {
		idx := (pref + i) % n
		if idx < len(unhealthy) && now.Before(unhealthy[idx]) {
			cooled = append(cooled, idx)
		} else {
			healthy = append(healthy, idx)
		}
	}
	return append(healthy, cooled...)
}

func (c *Client) markEndpoint(isBolt bool, idx int, ok bool, now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if isBolt {
		if idx < 0 || idx >= len(c.unhealthyBolt) {
			return
		}
		if ok {
			c.unhealthyBolt[idx] = time.Time{}
			c.preferredBolt = idx
		} else {
			c.unhealthyBolt[idx] = now.Add(c.cooldown)
		}
		return
	}
	if idx < 0 || idx >= len(c.unhealthyAgg) {
		return
	}
	if ok {
		c.unhealthyAgg[idx] = time.Time{}
		c.preferredAgg = idx
	} else {
		c.unhealthyAgg[idx] = now.Add(c.cooldown)
	}
}

func (c *Client) getJSON(ctx context.Context, rawURL string, dst any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode >= 400 {
		return fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	return json.Unmarshal(body, dst)
}

// FetchTickStep queries Bolt /v1/ticks/at directly for the earliest tick strictly after afterTs (<= maxTs if > 0)
// without falling back to FetchLatest, allowing callers to step through a bounded time window.
func (c *Client) FetchTickStep(ctx context.Context, feedID string, afterTs, maxTs int64) (Tick, error) {
	q := url.Values{}
	q.Set("feed", feedID)
	q.Set("after_ts", fmt.Sprintf("%d", afterTs))
	if maxTs > 0 {
		q.Set("max_ts", fmt.Sprintf("%d", maxTs))
	}
	qs := q.Encode()
	var lastErr error
	for _, idx := range c.orderedCandidates(true, time.Now()) {
		boltURL := c.boltURLs[idx]
		var tk Tick
		err := c.getJSON(ctx, boltURL+"/v1/ticks/at?"+qs, &tk)
		if err == nil && tk.isValid() && tk.EffectiveTimestamp() > afterTs {
			if maxTs == 0 || tk.EffectiveTimestamp() <= maxTs {
				c.markEndpoint(true, idx, true, time.Now())
				return tk, nil
			}
		}
		if err != nil {
			lastErr = err
			c.markEndpoint(true, idx, false, time.Now())
		}
	}
	if lastErr != nil {
		return Tick{}, lastErr
	}
	return Tick{}, fmt.Errorf("oracle: no bolt tick in (%d, %d] for %s", afterTs, maxTs, feedID)
}

// FetchTickAfter queries Bolt /v1/ticks/at for the earliest tick strictly after afterTs (<= maxTs if > 0),
// trying configured Bolt endpoints in health-preferred order and falling back to latest Bolt/Pull tick when needed.
func (c *Client) FetchTickAfter(ctx context.Context, feedID string, afterTs, maxTs int64) (Tick, error) {
	if tk, err := c.FetchTickStep(ctx, feedID, afterTs, maxTs); err == nil {
		return tk, nil
	}

	latest, err := c.FetchLatest(ctx, feedID)
	if err != nil {
		return Tick{}, err
	}
	if !latest.QuorumMet || latest.PackedObservations == "" {
		return Tick{}, errors.New("oracle: quorum not met")
	}
	if latest.EffectivePrice() == 0 || latest.EffectiveTimestamp() <= 0 {
		return Tick{}, errors.New("oracle: invalid tick price or timestamp")
	}
	if latest.EffectiveTimestamp() <= afterTs {
		return Tick{}, fmt.Errorf("oracle: latest tick %d <= afterTs %d", latest.EffectiveTimestamp(), afterTs)
	}
	if maxTs > 0 && latest.EffectiveTimestamp() > maxTs {
		return Tick{}, fmt.Errorf("oracle: latest tick %d > maxTs %d", latest.EffectiveTimestamp(), maxTs)
	}
	return latest, nil
}

// FetchLatest returns the latest signed tick for feedID from Bolt endpoints, falling back to Aggregator /v1/prices.
func (c *Client) FetchLatest(ctx context.Context, feedID string) (Tick, error) {
	var lastErr error
	now := time.Now()
	for _, idx := range c.orderedCandidates(true, now) {
		boltURL := c.boltURLs[idx]
		var tk Tick
		err := c.getJSON(ctx, boltURL+"/v1/ticks/"+url.PathEscape(feedID), &tk)
		if err != nil {
			lastErr = err
			c.markEndpoint(true, idx, false, time.Now())
			continue
		}
		if tk.isValid() && c.isFresh(tk, time.Now()) {
			c.markEndpoint(true, idx, true, time.Now())
			return tk, nil
		}
		if !tk.isValid() {
			lastErr = fmt.Errorf("oracle: invalid or no-quorum tick from %s for %s", boltURL, feedID)
		} else {
			lastErr = fmt.Errorf("oracle: stale tick (%d) from %s for %s", tk.EffectiveTimestamp(), boltURL, feedID)
		}
	}
	for _, idx := range c.orderedCandidates(false, time.Now()) {
		aggURL := c.aggregatorURLs[idx]
		var snap struct {
			Feeds []Tick `json:"feeds"`
		}
		err := c.getJSON(ctx, aggURL+"/v1/prices?fresh=1", &snap)
		if err != nil {
			lastErr = err
			c.markEndpoint(false, idx, false, time.Now())
			continue
		}
		for _, f := range snap.Feeds {
			if strings.EqualFold(f.FeedID, feedID) && f.isValid() && c.isFresh(f, time.Now()) {
				c.markEndpoint(false, idx, true, time.Now())
				return f, nil
			}
		}
		lastErr = fmt.Errorf("oracle: no fresh quorum tick from %s for %s", aggURL, feedID)
	}
	if lastErr != nil {
		return Tick{}, lastErr
	}
	return Tick{}, fmt.Errorf("oracle: no quorum tick available for %s", feedID)
}

// FetchAllLatest fetches all feed ticks in a single request from Bolt (/v1/ticks)
// with failover and fallback to Pull Aggregator (/v1/prices?fresh=1), keyed by upper-cased feed ID.
func (c *Client) FetchAllLatest(ctx context.Context) (map[string]Tick, error) {
	var lastErr error
	now := time.Now()
	for _, idx := range c.orderedCandidates(true, now) {
		boltURL := c.boltURLs[idx]
		var body struct {
			Ticks []Tick `json:"ticks"`
		}
		err := c.getJSON(ctx, boltURL+"/v1/ticks", &body)
		if err != nil {
			lastErr = err
			c.markEndpoint(true, idx, false, time.Now())
			continue
		}
		checkNow := time.Now()
		out := make(map[string]Tick, len(body.Ticks))
		for _, tk := range body.Ticks {
			if tk.isValid() && tk.FeedID != "" && c.isFresh(tk, checkNow) {
				out[strings.ToUpper(tk.FeedID)] = tk
			}
		}
		if len(out) > 0 {
			c.markEndpoint(true, idx, true, checkNow)
			return out, nil
		}
		lastErr = fmt.Errorf("oracle: no valid fresh ticks from %s", boltURL)
	}
	for _, idx := range c.orderedCandidates(false, time.Now()) {
		aggURL := c.aggregatorURLs[idx]
		var snap struct {
			Feeds []Tick `json:"feeds"`
		}
		err := c.getJSON(ctx, aggURL+"/v1/prices?fresh=1", &snap)
		if err != nil {
			lastErr = err
			c.markEndpoint(false, idx, false, time.Now())
			continue
		}
		checkNow := time.Now()
		out := make(map[string]Tick, len(snap.Feeds))
		for _, f := range snap.Feeds {
			if f.isValid() && f.FeedID != "" && c.isFresh(f, checkNow) {
				out[strings.ToUpper(f.FeedID)] = f
			}
		}
		if len(out) > 0 {
			c.markEndpoint(false, idx, true, checkNow)
			return out, nil
		}
		lastErr = fmt.Errorf("oracle: no valid fresh feeds from %s", aggURL)
	}
	if lastErr != nil {
		return nil, lastErr
	}
	return nil, errors.New("oracle: no quorum ticks available")
}
