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
	"time"
)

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
	return &Client{
		boltURLs:       splitURLs(boltURL),
		aggregatorURLs: splitURLs(aggregatorURL),
		httpClient:     &http.Client{Timeout: timeout},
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

// FetchTickAfter queries Bolt /v1/ticks/at for the earliest tick strictly after afterTs (<= maxTs if > 0),
// trying configured Bolt endpoints in order and falling back to latest Bolt/Pull tick when needed.
func (c *Client) FetchTickAfter(ctx context.Context, feedID string, afterTs, maxTs int64) (Tick, error) {
	q := url.Values{}
	q.Set("feed", feedID)
	q.Set("after_ts", fmt.Sprintf("%d", afterTs))
	if maxTs > 0 {
		q.Set("max_ts", fmt.Sprintf("%d", maxTs))
	}
	qs := q.Encode()
	for _, boltURL := range c.boltURLs {
		var tk Tick
		err := c.getJSON(ctx, boltURL+"/v1/ticks/at?"+qs, &tk)
		if err == nil && tk.isValid() && tk.EffectiveTimestamp() > afterTs {
			if maxTs == 0 || tk.EffectiveTimestamp() <= maxTs {
				return tk, nil
			}
		}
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
	for _, boltURL := range c.boltURLs {
		var tk Tick
		err := c.getJSON(ctx, boltURL+"/v1/ticks/"+url.PathEscape(feedID), &tk)
		if err != nil {
			lastErr = err
			continue
		}
		if tk.isValid() {
			return tk, nil
		}
		lastErr = fmt.Errorf("oracle: invalid or no-quorum tick from %s for %s", boltURL, feedID)
	}
	for _, aggURL := range c.aggregatorURLs {
		var snap struct {
			Feeds []Tick `json:"feeds"`
		}
		err := c.getJSON(ctx, aggURL+"/v1/prices?fresh=1", &snap)
		if err != nil {
			lastErr = err
			continue
		}
		for _, f := range snap.Feeds {
			if strings.EqualFold(f.FeedID, feedID) && f.isValid() {
				return f, nil
			}
		}
		lastErr = fmt.Errorf("oracle: no quorum tick from %s for %s", aggURL, feedID)
	}
	if lastErr != nil {
		return Tick{}, lastErr
	}
	return Tick{}, fmt.Errorf("oracle: no quorum tick available for %s", feedID)
}

// FetchAllLatest fetches all feed ticks in a single request from Bolt (/v1/ticks)
// with failover and fallback to Pull Aggregator (/v1/prices), keyed by upper-cased feed ID.
func (c *Client) FetchAllLatest(ctx context.Context) (map[string]Tick, error) {
	var lastErr error
	for _, boltURL := range c.boltURLs {
		var body struct {
			Ticks []Tick `json:"ticks"`
		}
		err := c.getJSON(ctx, boltURL+"/v1/ticks", &body)
		if err != nil {
			lastErr = err
			continue
		}
		out := make(map[string]Tick, len(body.Ticks))
		for _, tk := range body.Ticks {
			if tk.isValid() && tk.FeedID != "" {
				out[strings.ToUpper(tk.FeedID)] = tk
			}
		}
		if len(out) > 0 {
			return out, nil
		}
		lastErr = fmt.Errorf("oracle: no valid ticks from %s", boltURL)
	}
	for _, aggURL := range c.aggregatorURLs {
		var snap struct {
			Feeds []Tick `json:"feeds"`
		}
		err := c.getJSON(ctx, aggURL+"/v1/prices", &snap)
		if err != nil {
			lastErr = err
			continue
		}
		out := make(map[string]Tick, len(snap.Feeds))
		for _, f := range snap.Feeds {
			if f.isValid() && f.FeedID != "" {
				out[strings.ToUpper(f.FeedID)] = f
			}
		}
		if len(out) > 0 {
			return out, nil
		}
		lastErr = fmt.Errorf("oracle: no valid feeds from %s", aggURL)
	}
	if lastErr != nil {
		return nil, lastErr
	}
	return nil, errors.New("oracle: no quorum ticks available")
}
