// Package store provides a zero-CGO persistent Store interface backed by
// append-only JSONL event logs and atomic snapshot compaction.
package store

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/big"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
)

type Trade struct {
	OrderID      uint64 `json:"order_id"`
	OrderType    string `json:"order_type,omitempty"`
	Trader       string `json:"trader"`
	MarketID     string `json:"market_id"`
	Side         string `json:"side"`
	ReduceOnly   bool   `json:"reduce_only"`
	SizeUSD      uint64 `json:"size_usd"`
	ExecPrice    uint64 `json:"exec_price"`
	FeeUSD       uint64 `json:"fee_usd"`
	CowMatchedUSD uint64 `json:"cow_matched_usd,omitempty"`
	RebateUSD    uint64 `json:"rebate_usd,omitempty"`
	FeeMode      string `json:"fee_mode,omitempty"`
	ClearingMode string `json:"clearing_mode,omitempty"`
	RealizedPnL  string `json:"realized_pnl"`
	Timestamp    int64  `json:"timestamp"`
	BlockHeight  int64  `json:"block_height"`
}

type Candle struct {
	MarketID   string `json:"market_id"`
	Resolution string `json:"resolution"`
	Time       int64  `json:"time"`
	Open       uint64 `json:"open"`
	High       uint64 `json:"high"`
	Low        uint64 `json:"low"`
	Close      uint64 `json:"close"`
	VolumeUSD  uint64 `json:"volume_usd"`
}

type LeaderboardEntry struct {
	Trader      string `json:"trader"`
	VolumeUSD   uint64 `json:"volume_usd"`
	Trades      uint64 `json:"trades"`
	RealizedPnL int64  `json:"realized_pnl"`
}

type VaultSnapshot struct {
	Timestamp       int64  `json:"timestamp"`
	BlockHeight     int64  `json:"block_height"`
	LPPoolAusdc     uint64 `json:"lp_pool_ausdc"`
	ALPSupply       int64  `json:"alp_total_supply"`
	InsuranceAusdc  uint64 `json:"insurance_ausdc"`
	LossRebateAusdc uint64 `json:"loss_rebate_ausdc,omitempty"`
	SeniorPoolAusdc uint64 `json:"senior_pool_ausdc,omitempty"`
	JuniorPoolAusdc uint64 `json:"junior_pool_ausdc,omitempty"`
	SALPSupply      int64  `json:"salp_total_supply,omitempty"`
}

type StateSnapshot struct {
	LastHeight int64           `json:"last_height"`
	Trades     []Trade         `json:"trades"`
	VaultStats []VaultSnapshot `json:"vault_stats"`
	Candles    []Candle        `json:"candles,omitempty"`
}

type Store interface {
	LastHeight() int64
	SetLastHeight(h int64) error
	AppendTrade(tr Trade) error
	AddCandlePrice(marketID string, ts int64, price, volUSD uint64)
	FlushCandles() error
	RecordVaultSnapshot(v VaultSnapshot) error
	Trades(marketID, trader string, limit int) []Trade
	Candles(marketID, resolution string, limit int) []Candle
	VaultStats(limit int) []VaultSnapshot
	Leaderboard(limit int) []LeaderboardEntry
}

const (
	maxCandlesPerSeries = 400
	maxTrades           = 10000
	maxVaultStats       = 2000
)

type FileStore struct {
	mu           sync.RWMutex
	dir          string
	snap         StateSnapshot
	seenTrades   map[string]struct{}
	candles      map[string]map[int64]*Candle // key = marketID|res
	candlesDirty bool
}

func NewFileStore(dir string) (*FileStore, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	fs := &FileStore{
		dir:        dir,
		seenTrades: make(map[string]struct{}),
		candles:    make(map[string]map[int64]*Candle),
	}
	if err := fs.load(); err != nil {
		return nil, err
	}
	return fs, nil
}

func (s *FileStore) snapPath() string { return filepath.Join(s.dir, "snapshot.json") }
func (s *FileStore) logPath() string  { return filepath.Join(s.dir, "events.jsonl") }

type logRecord struct {
	Kind  string         `json:"kind"`
	Trade *Trade         `json:"trade,omitempty"`
	Vault *VaultSnapshot `json:"vault,omitempty"`
}

func tradeDedupKey(tr Trade) string {
	return strconv.FormatInt(tr.BlockHeight, 10) + "|" +
		strconv.FormatUint(tr.OrderID, 10) + "|" +
		tr.OrderType + "|" +
		tr.Trader + "|" +
		tr.MarketID + "|" +
		tr.Side + "|" +
		strconv.FormatUint(tr.SizeUSD, 10)
}

func vaultDedupKey(v VaultSnapshot) string {
	return strconv.FormatInt(v.Timestamp, 10) + "|" +
		strconv.FormatInt(v.BlockHeight, 10) + "|" +
		strconv.FormatUint(v.LPPoolAusdc, 10) + "|" +
		strconv.FormatInt(v.ALPSupply, 10) + "|" +
		strconv.FormatUint(v.InsuranceAusdc, 10) + "|" +
		strconv.FormatUint(v.LossRebateAusdc, 10) + "|" +
		strconv.FormatUint(v.SeniorPoolAusdc, 10) + "|" +
		strconv.FormatUint(v.JuniorPoolAusdc, 10) + "|" +
		strconv.FormatInt(v.SALPSupply, 10)
}

func (s *FileStore) load() error {
	raw, err := os.ReadFile(s.snapPath())
	if err == nil {
		if err := json.Unmarshal(raw, &s.snap); err != nil {
			return fmt.Errorf("store: decode snapshot: %w", err)
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	hadSnapCandles := len(s.snap.Candles) > 0
	for _, c := range s.snap.Candles {
		if c.MarketID == "" || c.Resolution == "" || c.Time <= 0 {
			continue
		}
		key := strings.ToUpper(c.MarketID) + "|" + c.Resolution
		byTs, ok := s.candles[key]
		if !ok {
			byTs = make(map[int64]*Candle)
			s.candles[key] = byTs
		}
		cc := c
		byTs[c.Time] = &cc
	}

	s.seenTrades = make(map[string]struct{}, len(s.snap.Trades))
	dedupedTrades := make([]Trade, 0, len(s.snap.Trades))
	for _, tr := range s.snap.Trades {
		k := tradeDedupKey(tr)
		if _, dup := s.seenTrades[k]; dup {
			continue
		}
		s.seenTrades[k] = struct{}{}
		dedupedTrades = append(dedupedTrades, tr)
		if !hadSnapCandles {
			s.ingestCandleLocked(tr.MarketID, tr.Timestamp, tr.ExecPrice, tr.SizeUSD)
		}
	}
	s.snap.Trades = dedupedTrades

	seenVault := make(map[string]struct{}, len(s.snap.VaultStats))
	for _, v := range s.snap.VaultStats {
		seenVault[vaultDedupKey(v)] = struct{}{}
	}
	f, err := os.Open(s.logPath())
	if err == nil {
		defer f.Close()
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
		for sc.Scan() {
			var rec logRecord
			if json.Unmarshal(sc.Bytes(), &rec) != nil {
				continue
			}
			if rec.Kind == "trade" && rec.Trade != nil {
				k := tradeDedupKey(*rec.Trade)
				if _, dup := s.seenTrades[k]; !dup {
					s.seenTrades[k] = struct{}{}
					s.snap.Trades = append(s.snap.Trades, *rec.Trade)
					s.ingestCandleLocked(rec.Trade.MarketID, rec.Trade.Timestamp, rec.Trade.ExecPrice, rec.Trade.SizeUSD)
				}
			} else if rec.Kind == "vault" && rec.Vault != nil {
				vk := vaultDedupKey(*rec.Vault)
				if _, dup := seenVault[vk]; !dup {
					seenVault[vk] = struct{}{}
					s.snap.VaultStats = append(s.snap.VaultStats, *rec.Vault)
				}
			}
		}
		if err := sc.Err(); err != nil {
			return fmt.Errorf("store: scan events log: %w", err)
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if len(s.snap.Trades) > maxTrades {
		drop := len(s.snap.Trades) - maxTrades
		for i := 0; i < drop; i++ {
			delete(s.seenTrades, tradeDedupKey(s.snap.Trades[i]))
		}
		trimmed := make([]Trade, maxTrades)
		copy(trimmed, s.snap.Trades[drop:])
		s.snap.Trades = trimmed
	}
	if len(s.snap.VaultStats) > maxVaultStats {
		trimmed := make([]VaultSnapshot, maxVaultStats)
		copy(trimmed, s.snap.VaultStats[len(s.snap.VaultStats)-maxVaultStats:])
		s.snap.VaultStats = trimmed
	}
	s.candlesDirty = false
	return nil
}

func (s *FileStore) saveSnapshotLocked() error {
	raw, err := json.Marshal(s.snap)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(s.dir, "snapshot-*.tmp")
	if err != nil {
		return err
	}
	tmp := f.Name()
	closed := false
	committed := false
	defer func() {
		if !closed {
			_ = f.Close()
		}
		if !committed {
			_ = os.Remove(tmp)
		}
	}()
	if err := f.Chmod(0o600); err != nil {
		return err
	}
	if _, err := f.Write(raw); err != nil {
		return err
	}
	if err := f.Sync(); err != nil {
		return err
	}
	if err := f.Close(); err != nil {
		closed = true
		return err
	}
	closed = true
	if err := os.Rename(tmp, s.snapPath()); err != nil {
		return err
	}
	committed = true
	return nil
}

func (s *FileStore) appendLogLocked(rec logRecord) error {
	raw, err := json.Marshal(rec)
	if err != nil {
		return err
	}
	f, err := os.OpenFile(s.logPath(), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = f.Write(append(raw, '\n'))
	return err
}

func (s *FileStore) LastHeight() int64 {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.snap.LastHeight
}

func (s *FileStore) SetLastHeight(h int64) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if h > s.snap.LastHeight {
		prev := s.snap.LastHeight
		s.snap.LastHeight = h
		if err := s.saveSnapshotLocked(); err != nil {
			s.snap.LastHeight = prev
			return err
		}
	}
	return nil
}

func (s *FileStore) AppendTrade(tr Trade) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	k := tradeDedupKey(tr)
	if _, dup := s.seenTrades[k]; dup {
		return nil
	}
	prevTrades := s.snap.Trades
	var evictedKey string
	var hasEvicted bool
	nextTrades := append(s.snap.Trades, tr)
	if len(nextTrades) > maxTrades {
		evictedKey = tradeDedupKey(nextTrades[0])
		hasEvicted = true
		trimmed := make([]Trade, maxTrades)
		copy(trimmed, nextTrades[len(nextTrades)-maxTrades:])
		nextTrades = trimmed
	}
	s.snap.Trades = nextTrades
	if err := s.appendLogLocked(logRecord{Kind: "trade", Trade: &tr}); err != nil {
		s.snap.Trades = prevTrades
		return err
	}
	if hasEvicted {
		delete(s.seenTrades, evictedKey)
	}
	s.seenTrades[k] = struct{}{}
	s.ingestCandleLocked(tr.MarketID, tr.Timestamp, tr.ExecPrice, tr.SizeUSD)
	return s.saveSnapshotLocked()
}

func (s *FileStore) RecordVaultSnapshot(v VaultSnapshot) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	prevVault := s.snap.VaultStats
	nextVault := append(s.snap.VaultStats, v)
	if len(nextVault) > maxVaultStats {
		trimmed := make([]VaultSnapshot, maxVaultStats)
		copy(trimmed, nextVault[len(nextVault)-maxVaultStats:])
		nextVault = trimmed
	}
	s.snap.VaultStats = nextVault
	if err := s.appendLogLocked(logRecord{Kind: "vault", Vault: &v}); err != nil {
		s.snap.VaultStats = prevVault
		return err
	}
	return s.saveSnapshotLocked()
}

var resolutions = []struct {
	name string
	sec  int64
}{
	{"10s", 10},
	{"1m", 60},
	{"5m", 300},
	{"15m", 900},
	{"1h", 3600},
	{"1d", 86400},
}

func (s *FileStore) AddCandlePrice(marketID string, ts int64, price, volUSD uint64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ingestCandleLocked(marketID, ts, price, volUSD)
}

func (s *FileStore) FlushCandles() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.candlesDirty {
		return nil
	}
	var flat []Candle
	for _, byTs := range s.candles {
		for _, c := range byTs {
			flat = append(flat, *c)
		}
	}
	sort.Slice(flat, func(i, j int) bool {
		if flat[i].MarketID != flat[j].MarketID {
			return flat[i].MarketID < flat[j].MarketID
		}
		if flat[i].Resolution != flat[j].Resolution {
			return flat[i].Resolution < flat[j].Resolution
		}
		return flat[i].Time < flat[j].Time
	})
	s.snap.Candles = flat
	if err := s.saveSnapshotLocked(); err != nil {
		return err
	}
	s.candlesDirty = false
	return nil
}

func (s *FileStore) ingestCandleLocked(marketID string, ts int64, price, volUSD uint64) {
	if marketID == "" || ts <= 0 || price == 0 {
		return
	}
	for _, r := range resolutions {
		bucket := (ts / r.sec) * r.sec
		key := strings.ToUpper(marketID) + "|" + r.name
		byTs, ok := s.candles[key]
		if !ok {
			byTs = make(map[int64]*Candle)
			s.candles[key] = byTs
		}
		c, exists := byTs[bucket]
		if !exists {
			byTs[bucket] = &Candle{
				MarketID:   marketID,
				Resolution: r.name,
				Time:       bucket,
				Open:       price,
				High:       price,
				Low:        price,
				Close:      price,
				VolumeUSD:  volUSD,
			}
			if len(byTs) > maxCandlesPerSeries {
				times := make([]int64, 0, len(byTs))
				for k := range byTs {
					times = append(times, k)
				}
				sort.Slice(times, func(i, j int) bool { return times[i] < times[j] })
				for i := 0; i < len(times)-maxCandlesPerSeries; i++ {
					delete(byTs, times[i])
				}
			}
		} else {
			if price > c.High {
				c.High = price
			}
			if price < c.Low {
				c.Low = price
			}
			c.Close = price
			c.VolumeUSD += volUSD
		}
	}
	s.candlesDirty = true
}

func clampLimit(limit, def, max int) int {
	if limit <= 0 {
		return def
	}
	if limit > max {
		return max
	}
	return limit
}

func clampBigUint64(v *big.Int) uint64 {
	if v == nil || v.Sign() <= 0 {
		return 0
	}
	if !v.IsUint64() {
		return math.MaxUint64
	}
	return v.Uint64()
}

func clampBigInt64(v *big.Int) int64 {
	if v == nil {
		return 0
	}
	if v.IsInt64() {
		return v.Int64()
	}
	if v.Sign() < 0 {
		return math.MinInt64
	}
	return math.MaxInt64
}

func (s *FileStore) Trades(marketID, trader string, limit int) []Trade {
	s.mu.RLock()
	defer s.mu.RUnlock()
	limit = clampLimit(limit, 100, 500)
	out := make([]Trade, 0, limit)
	for i := len(s.snap.Trades) - 1; i >= 0 && len(out) < limit; i-- {
		tr := s.snap.Trades[i]
		if marketID != "" && !strings.EqualFold(tr.MarketID, marketID) {
			continue
		}
		if trader != "" && tr.Trader != trader {
			continue
		}
		out = append(out, tr)
	}
	return out
}

func (s *FileStore) Candles(marketID, resolution string, limit int) []Candle {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if resolution == "" {
		resolution = "1m"
	}
	limit = clampLimit(limit, 300, 1000)
	key := strings.ToUpper(marketID) + "|" + resolution
	byTs := s.candles[key]
	if len(byTs) == 0 {
		return []Candle{}
	}
	out := make([]Candle, 0, len(byTs))
	for _, c := range byTs {
		out = append(out, *c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Time < out[j].Time })
	if len(out) > limit {
		out = out[len(out)-limit:]
	}
	return out
}

func (s *FileStore) VaultStats(limit int) []VaultSnapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()
	limit = clampLimit(limit, 100, 500)
	n := len(s.snap.VaultStats)
	if n == 0 {
		return []VaultSnapshot{}
	}
	start := 0
	if n > limit {
		start = n - limit
	}
	out := make([]VaultSnapshot, n-start)
	copy(out, s.snap.VaultStats[start:])
	return out
}

func (s *FileStore) Leaderboard(limit int) []LeaderboardEntry {
	s.mu.RLock()
	defer s.mu.RUnlock()
	limit = clampLimit(limit, 50, 100)
	type lbAgg struct {
		trader string
		volume *big.Int
		trades uint64
		pnl    *big.Int
	}
	agg := make(map[string]*lbAgg)
	for _, tr := range s.snap.Trades {
		e, ok := agg[tr.Trader]
		if !ok {
			e = &lbAgg{
				trader: tr.Trader,
				volume: new(big.Int),
				pnl:    new(big.Int),
			}
			agg[tr.Trader] = e
		}
		e.volume.Add(e.volume, new(big.Int).SetUint64(tr.SizeUSD))
		e.trades++
		if raw := strings.TrimSpace(tr.RealizedPnL); raw != "" {
			if pnl, ok := new(big.Int).SetString(raw, 10); ok {
				e.pnl.Add(e.pnl, pnl)
			}
		}
	}
	ranked := make([]*lbAgg, 0, len(agg))
	for _, e := range agg {
		ranked = append(ranked, e)
	}
	sort.Slice(ranked, func(i, j int) bool {
		if cmp := ranked[i].pnl.Cmp(ranked[j].pnl); cmp != 0 {
			return cmp > 0
		}
		if cmp := ranked[i].volume.Cmp(ranked[j].volume); cmp != 0 {
			return cmp > 0
		}
		return ranked[i].trader < ranked[j].trader
	})
	if len(ranked) > limit {
		ranked = ranked[:limit]
	}
	out := make([]LeaderboardEntry, len(ranked))
	for i, e := range ranked {
		out[i] = LeaderboardEntry{
			Trader:      e.trader,
			VolumeUSD:   clampBigUint64(e.volume),
			Trades:      e.trades,
			RealizedPnL: clampBigInt64(e.pnl),
		}
	}
	return out
}
