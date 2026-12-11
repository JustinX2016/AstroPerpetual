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
	boltURL       string
	aggregatorURL string
	httpClient    *http.Client
}

func NewClient(boltURL, aggregatorURL string, timeout time.Duration) *Client {
	if timeout <= 0 {
		timeout = 5 * time.Second
	}
	return &Client{
		boltURL:       strings.TrimRight(strings.TrimSpace(boltURL), "/"),
		aggregatorURL: strings.TrimRight(strings.TrimSpace(aggregatorURL), "/"),
		httpClient:    &http.Client{Timeout: timeout},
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
// falling back to latest Bolt tick or Pull API when needed.
func (c *Client) FetchTickAfter(ctx context.Context, feedID string, afterTs, maxTs int64) (Tick, error) {
	if c.boltURL != "" {
		q := url.Values{}
		q.Set("feed", feedID)
		q.Set("after_ts", fmt.Sprintf("%d", afterTs))
		if maxTs > 0 {
			q.Set("max_ts", fmt.Sprintf("%d", maxTs))
		}
		var tk Tick
		err := c.getJSON(ctx, c.boltURL+"/v1/ticks/at?"+q.Encode(), &tk)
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

// FetchLatest returns the latest signed tick for feedID from Bolt, falling back to Aggregator /v1/prices.
func (c *Client) FetchLatest(ctx context.Context, feedID string) (Tick, error) {
	if c.boltURL != "" {
		var tk Tick
		err := c.getJSON(ctx, c.boltURL+"/v1/ticks/"+url.PathEscape(feedID), &tk)
		if err == nil && tk.isValid() {
			return tk, nil
		}
	}
	if c.aggregatorURL != "" {
		var snap struct {
			Feeds []Tick `json:"feeds"`
		}
		err := c.getJSON(ctx, c.aggregatorURL+"/v1/prices?fresh=1", &snap)
		if err != nil {
			return Tick{}, err
		}
		for _, f := range snap.Feeds {
			if strings.EqualFold(f.FeedID, feedID) && f.isValid() {
				return f, nil
			}
		}
	}
	return Tick{}, fmt.Errorf("oracle: no quorum tick available for %s", feedID)
}

// FetchAllLatest fetches all feed ticks in a single request from Bolt (/v1/ticks)
// with fallback to Pull Aggregator (/v1/prices), keyed by upper-cased feed ID.
func (c *Client) FetchAllLatest(ctx context.Context) (map[string]Tick, error) {
	if c.boltURL != "" {
		var body struct {
			Ticks []Tick `json:"ticks"`
		}
		if err := c.getJSON(ctx, c.boltURL+"/v1/ticks", &body); err == nil {
			out := make(map[string]Tick, len(body.Ticks))
			for _, tk := range body.Ticks {
				if tk.isValid() && tk.FeedID != "" {
					out[strings.ToUpper(tk.FeedID)] = tk
				}
			}
			if len(out) > 0 {
				return out, nil
			}
		}
	}
	if c.aggregatorURL != "" {
		var snap struct {
			Feeds []Tick `json:"feeds"`
		}
		if err := c.getJSON(ctx, c.aggregatorURL+"/v1/prices", &snap); err != nil {
			return nil, err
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
	}
	return nil, errors.New("oracle: no quorum ticks available")
}
