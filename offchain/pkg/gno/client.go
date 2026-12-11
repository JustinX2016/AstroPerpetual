// Package gno provides a zero-CGO JSON-RPC client with endpoint failover
// (status, vm/qeval, block_results) and gnokey transaction broadcasting.
package gno

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"
)

const defaultEndpointCooldown = 60 * time.Second

type Client struct {
	endpoints      []string
	httpClient     *http.Client
	mu             sync.Mutex
	preferred      int
	unhealthyUntil []time.Time
	cooldown       time.Duration
}

func NewClient(endpoints []string, timeout time.Duration) (*Client, error) {
	clean := resolveRemotes(endpoints, "")
	if len(clean) == 0 {
		return nil, errors.New("gno: at least one RPC endpoint required")
	}
	if timeout <= 0 {
		timeout = 10 * time.Second
	}
	return &Client{
		endpoints:      clean,
		httpClient:     &http.Client{Timeout: timeout},
		unhealthyUntil: make([]time.Time, len(clean)),
		cooldown:       defaultEndpointCooldown,
	}, nil
}

func (c *Client) candidateOrder(now time.Time) []int {
	c.mu.Lock()
	defer c.mu.Unlock()
	n := len(c.endpoints)
	healthy := make([]int, 0, n)
	cooled := make([]int, 0, n)
	for i := 0; i < n; i++ {
		idx := (c.preferred + i) % n
		if now.Before(c.unhealthyUntil[idx]) {
			cooled = append(cooled, idx)
		} else {
			healthy = append(healthy, idx)
		}
	}
	return append(healthy, cooled...)
}

func (c *Client) markSuccess(idx int) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.unhealthyUntil[idx] = time.Time{}
	c.preferred = idx
}

func (c *Client) markFailure(idx int, now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.unhealthyUntil[idx] = now.Add(c.cooldown)
}

type rpcReq struct {
	JSONRPC string `json:"jsonrpc"`
	ID      string `json:"id"`
	Method  string `json:"method"`
	Params  any    `json:"params,omitempty"`
}

type rpcResp struct {
	Result json.RawMessage `json:"result"`
	Error  *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
		Data    string `json:"data"`
	} `json:"error"`
}

func (c *Client) call(ctx context.Context, method string, params any) (json.RawMessage, error) {
	body, err := json.Marshal(rpcReq{
		JSONRPC: "2.0",
		ID:      "astroperp",
		Method:  method,
		Params:  params,
	})
	if err != nil {
		return nil, err
	}

	order := c.candidateOrder(time.Now())
	var lastErr error
	for _, idx := range order {
		ep := c.endpoints[idx]
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, ep, bytes.NewReader(body))
		if err != nil {
			lastErr = err
			c.markFailure(idx, time.Now())
			continue
		}
		req.Header.Set("Content-Type", "application/json")
		resp, err := c.httpClient.Do(req)
		if err != nil {
			if errors.Is(ctx.Err(), context.Canceled) {
				return nil, ctx.Err()
			}
			lastErr = err
			c.markFailure(idx, time.Now())
			continue
		}
		raw, readErr := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		resp.Body.Close()
		if readErr != nil {
			if errors.Is(ctx.Err(), context.Canceled) {
				return nil, ctx.Err()
			}
			lastErr = readErr
			c.markFailure(idx, time.Now())
			continue
		}
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			lastErr = fmt.Errorf("rpc %s HTTP %d: %s", ep, resp.StatusCode, string(raw))
			c.markFailure(idx, time.Now())
			continue
		}
		if resp.StatusCode >= 400 {
			return nil, fmt.Errorf("rpc %s HTTP %d: %s", ep, resp.StatusCode, string(raw))
		}
		var out rpcResp
		if err := json.Unmarshal(raw, &out); err != nil {
			lastErr = err
			c.markFailure(idx, time.Now())
			continue
		}
		if out.Error != nil {
			return nil, fmt.Errorf("rpc error %d: %s %s", out.Error.Code, out.Error.Message, out.Error.Data)
		}
		c.markSuccess(idx)
		return out.Result, nil
	}
	return nil, fmt.Errorf("gno: all RPC endpoints failed: %w", lastErr)
}

type StatusInfo struct {
	ChainID     string
	BlockHeight int64
	BlockTime   time.Time
}

func (c *Client) Status(ctx context.Context) (StatusInfo, error) {
	raw, err := c.call(ctx, "status", map[string]any{})
	if err != nil {
		return StatusInfo{}, err
	}
	var res struct {
		NodeInfo struct {
			Network string `json:"network"`
		} `json:"node_info"`
		SyncInfo struct {
			LatestBlockHeight string `json:"latest_block_height"`
			LatestBlockTime   string `json:"latest_block_time"`
		} `json:"sync_info"`
	}
	if err := json.Unmarshal(raw, &res); err != nil {
		return StatusInfo{}, err
	}
	h, err := strconv.ParseInt(res.SyncInfo.LatestBlockHeight, 10, 64)
	if err != nil {
		return StatusInfo{}, err
	}
	t, err := time.Parse(time.RFC3339Nano, res.SyncInfo.LatestBlockTime)
	if err != nil {
		return StatusInfo{}, fmt.Errorf("gno: invalid latest_block_time %q: %w", res.SyncInfo.LatestBlockTime, err)
	}
	return StatusInfo{
		ChainID:     res.NodeInfo.Network,
		BlockHeight: h,
		BlockTime:   t,
	}, nil
}

// QEval executes a read-only vm/qeval expression and returns the raw output string.
func (c *Client) QEval(ctx context.Context, expr string) (string, error) {
	dataB64 := base64.StdEncoding.EncodeToString([]byte(expr))
	raw, err := c.call(ctx, "abci_query", map[string]any{
		"path": "vm/qeval",
		"data": dataB64,
	})
	if err != nil {
		return "", err
	}
	var res struct {
		Response struct {
			ResponseBase struct {
				Data  string `json:"Data"`
				Error any    `json:"Error"`
			} `json:"ResponseBase"`
		} `json:"response"`
	}
	if err := json.Unmarshal(raw, &res); err != nil {
		return "", err
	}
	if res.Response.ResponseBase.Error != nil {
		return "", fmt.Errorf("qeval error: %v", res.Response.ResponseBase.Error)
	}
	decoded, err := base64.StdEncoding.DecodeString(res.Response.ResponseBase.Data)
	if err != nil {
		return "", err
	}
	return string(decoded), nil
}

// UnwrapGnoString extracts the string literal from Gno's `("..." string)` qeval output.
func UnwrapGnoString(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if strings.HasPrefix(trimmed, "(") && strings.HasSuffix(trimmed, " string)") {
		inner := strings.TrimSpace(trimmed[1 : len(trimmed)-len(" string)")])
		return strconv.Unquote(inner)
	}
	if strings.HasPrefix(trimmed, `"`) && strings.HasSuffix(trimmed, `"`) {
		return strconv.Unquote(trimmed)
	}
	return trimmed, nil
}

func (c *Client) QEvalJSON(ctx context.Context, expr string, dst any) error {
	raw, err := c.QEval(ctx, expr)
	if err != nil {
		return err
	}
	unwrapped, err := UnwrapGnoString(raw)
	if err != nil {
		return err
	}
	return json.Unmarshal([]byte(unwrapped), dst)
}

type GnoEvent struct {
	Type    string            `json:"type"`
	PkgPath string            `json:"pkg_path"`
	Attrs   map[string]string `json:"attrs"`
}

// BlockEvents fetches Tendermint2 block_results at height and returns emitted Gno events.
func (c *Client) BlockEvents(ctx context.Context, height int64) ([]GnoEvent, error) {
	raw, err := c.call(ctx, "block_results", map[string]any{
		"height": strconv.FormatInt(height, 10),
	})
	if err != nil {
		return nil, err
	}
	var res struct {
		Results struct {
			DeliverTx []struct {
				ResponseBase struct {
					Error  any `json:"Error"`
					Events []struct {
						Type    string `json:"type"`
						PkgPath string `json:"pkg_path"`
						Attrs   []struct {
							Key   string `json:"key"`
							Value string `json:"value"`
						} `json:"attrs"`
					} `json:"Events"`
				} `json:"ResponseBase"`
			} `json:"deliver_tx"`
		} `json:"results"`
	}
	if err := json.Unmarshal(raw, &res); err != nil {
		return nil, err
	}
	var out []GnoEvent
	for _, tx := range res.Results.DeliverTx {
		if tx.ResponseBase.Error != nil {
			continue
		}
		for _, ev := range tx.ResponseBase.Events {
			attrs := make(map[string]string, len(ev.Attrs))
			for _, a := range ev.Attrs {
				attrs[a.Key] = a.Value
			}
			out = append(out, GnoEvent{
				Type:    ev.Type,
				PkgPath: ev.PkgPath,
				Attrs:   attrs,
			})
		}
	}
	return out, nil
}

type BroadcasterConfig struct {
	GnokeyBin  string
	KeyName    string
	Password   string
	HomeDir    string
	ChainID    string
	Remote     string
	Remotes    []string
	GasFee     string
	GasWanted  uint64
	MaxDeposit string
	DryRun     bool
}

type Broadcaster struct {
	cfg       BroadcasterConfig
	remotes   []string
	sendMu    sync.Mutex
	mu        sync.Mutex
	preferred int
}

func resolveRemotes(remotes []string, single string) []string {
	seen := make(map[string]struct{}, len(remotes)+1)
	var out []string
	add := func(raw string) {
		u := strings.TrimRight(strings.TrimSpace(raw), "/")
		if u == "" {
			return
		}
		if _, ok := seen[u]; ok {
			return
		}
		seen[u] = struct{}{}
		out = append(out, u)
	}
	for _, r := range remotes {
		add(r)
	}
	add(single)
	return out
}

func isTransientBroadcastErr(outStr string, err error) bool {
	if err == nil {
		return false
	}
	combined := strings.ToLower(outStr + " " + err.Error())
	tokens := []string{
		"502", "503", "504",
		"bad gateway", "service unavailable", "gateway timeout",
		"deadline exceeded", "timeout",
		"connection refused", "connection reset", "dial tcp", "eof",
		"unable to send request", "post failed",
		"invalid sequence", "account sequence mismatch",
	}
	for _, tok := range tokens {
		if strings.Contains(combined, tok) {
			return true
		}
	}
	return false
}

func NewBroadcaster(cfg BroadcasterConfig) *Broadcaster {
	if cfg.GnokeyBin == "" {
		cfg.GnokeyBin = "gnokey"
	}
	if cfg.GasFee == "" {
		cfg.GasFee = "1000000ugnot"
	}
	if cfg.GasWanted == 0 {
		cfg.GasWanted = 45_000_000
	}
	if cfg.MaxDeposit == "" {
		cfg.MaxDeposit = "10000000ugnot"
	}
	return &Broadcaster{
		cfg:     cfg,
		remotes: resolveRemotes(cfg.Remotes, cfg.Remote),
	}
}

func (b *Broadcaster) buildCallArgs(fn, pkgPath string, args []string, send, remote string) []string {
	cmdArgs := []string{
		"maketx", "call",
		"-pkgpath", pkgPath,
		"-func", fn,
	}
	if send != "" {
		cmdArgs = append(cmdArgs, "-send", send)
	}
	for _, a := range args {
		cmdArgs = append(cmdArgs, "-args="+a)
	}
	cmdArgs = append(cmdArgs,
		"-gas-fee", b.cfg.GasFee,
		"-gas-wanted", strconv.FormatUint(b.cfg.GasWanted, 10),
		"-max-deposit", b.cfg.MaxDeposit,
		"-chainid", b.cfg.ChainID,
	)
	if remote != "" {
		cmdArgs = append(cmdArgs, "-remote", remote)
	}
	cmdArgs = append(cmdArgs, "-broadcast")
	if b.cfg.HomeDir != "" {
		cmdArgs = append(cmdArgs, "-home", b.cfg.HomeDir)
	}
	if b.cfg.Password != "" {
		cmdArgs = append(cmdArgs, "-insecure-password-stdin=true")
	}
	return append(cmdArgs, strings.TrimSpace(b.cfg.KeyName))
}

func (b *Broadcaster) Call(ctx context.Context, pkgPath, fn string, args []string, send string) (string, error) {
	keyName := strings.TrimSpace(b.cfg.KeyName)
	if strings.HasPrefix(keyName, "-") {
		return "", errors.New("gno: invalid key name: must not start with '-'")
	}
	if b.cfg.DryRun || keyName == "" {
		return fmt.Sprintf("dry-run:%s.%s(%d args)", pkgPath, fn, len(args)), nil
	}

	b.sendMu.Lock()
	defer b.sendMu.Unlock()

	b.mu.Lock()
	start := b.preferred
	b.mu.Unlock()

	attempts := len(b.remotes)
	if attempts < 3 {
		attempts = 3
	}

	var lastErr error
	for attempt := 0; attempt < attempts; attempt++ {
		remoteIdx := 0
		remote := ""
		if len(b.remotes) > 0 {
			remoteIdx = (start + attempt) % len(b.remotes)
			remote = b.remotes[remoteIdx]
		}
		cmdArgs := b.buildCallArgs(fn, pkgPath, args, send, remote)
		out, err := func() ([]byte, error) {
			attemptCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
			defer cancel()
			cmd := exec.CommandContext(attemptCtx, b.cfg.GnokeyBin, cmdArgs...)
			if b.cfg.Password != "" {
				cmd.Stdin = strings.NewReader(b.cfg.Password + "\n")
			}
			return cmd.CombinedOutput()
		}()
		outStr := strings.TrimSpace(string(out))
		if err == nil {
			if len(b.remotes) > 0 {
				b.mu.Lock()
				b.preferred = remoteIdx
				b.mu.Unlock()
			}
			return outStr, nil
		}
		lastErr = fmt.Errorf("gnokey call %s.%s (remote=%s) failed: %w: %s", pkgPath, fn, remote, err, outStr)
		if !isTransientBroadcastErr(outStr, err) {
			return "", lastErr
		}
		if attempt+1 < attempts {
			select {
			case <-ctx.Done():
				return "", ctx.Err()
			case <-time.After(2 * time.Second):
			}
		}
	}
	return "", lastErr
}
