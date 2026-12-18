export type Side = "LONG" | "SHORT";
export type OrderType = "MARKET" | "LIMIT" | "TP" | "SL";
export type CollateralDenom = "ausdc" | "ugnot";
export type FeeMode = "FLAT" | "PNL_SHARE";
export type VaultTranche = "JUNIOR" | "SENIOR";

export type PriceDirection = "up" | "down" | "flat";
export type OracleTransport = "connecting" | "sse" | "poll-bolt" | "poll-pull" | "offline";

export interface LatencySample {
  ts: number;
  ms: number;
  transport: OracleTransport;
  ageSec: number;
}

export interface OracleTelemetry {
  transport: OracleTransport;
  lastRttMs: number | null;
  serverFetchMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  tickCount: number;
  errorCount: number;
  reconnectCount: number;
  lastReceivedAtMs: number;
  samples: LatencySample[];
}

export interface TickPoint {
  time: number;
  price: number;
  bid: number;
  ask: number;
  signers: number;
  threshold: number;
  seq: number;
}

export interface EndpointProbeResult {
  label: string;
  url: string;
  ok: boolean;
  status: number;
  ms: number;
  detail: string;
}

export interface RpcTelemetry {
  activeUrl: string;
  lastRttMs: number | null;
  failoverCount: number;
  rateLimitCount?: number;
  totalRequests?: number;
  lastError: string | null;
}

export interface NetworkConfig {
  id: string;
  label: string;
  status?: "live" | "partial";
  faucetEnabled?: boolean;
  quoteSymbol?: string;
  mintStableUrl?: string;
  chainId: string;
  rpcUrl: string;
  proxyRpcPath: string;
  fallbackRpcUrls?: string[];
  gnowebUrl: string;
  explorerUrl: string;
  faucetUrl: string;
  boltUrl: string;
  aggregatorUrl: string;
  indexerUrl: string;
  rfqUrl?: string;
  engineRealm: string;
  vaultRealm: string;
  ausdcRealm: string;
  adapterRealm: string;
  oracleRealm: string;
  porRealm: string;
}

export interface NetworkConfigFile {
  defaultNetwork: string;
  networks: NetworkConfig[];
}

export interface AdenaAccount {
  address: string;
  coins: string;
}

export interface MarketInfo {
  market_id: string;
  feed_id: string;
  max_leverage_bps: number;
  maint_margin_bps: number;
  taker_fee_bps: number;
  liq_bonus_bps: number;
  skew_scale_usd: number;
  max_funding_rate_per_year_bps: number;
  max_borrow_rate_per_year_bps: number;
  max_long_oi_usd: number;
  max_short_oi_usd: number;
  min_order_size_usd: number;
  min_delay_blocks: number;
  max_tick_offset_sec: number;
  max_settle_window_sec: number;
  paused: boolean;
  reduce_only: boolean;
  long_size_usd: number;
  long_size_base: number;
  short_size_usd: number;
  short_size_base: number;
  cum_funding_long: string;
  cum_funding_short: string;
  cum_borrow_long: string;
  cum_borrow_short: string;
  last_accrual_time: number;
  // Engine v2 optional fields (undefined on immutable Onyx v1)
  cow_fee_discount_bps?: number;
  total_cow_matched_usd?: number;
  total_cow_fee_saved_usd?: number;
  total_cow_batches?: number;
  quote_feed_id?: string;
  max_leg_skew_sec?: number;
  is_ratio?: boolean;
  feed_key?: string;
  pnl_share_bps?: number;
  pnl_share_min_hold_sec?: number;
  pnl_share_max_skew_bps?: number;
  total_pnl_share_fees_usd?: number;
  counter_skew_fee_discount_bps?: number;
  counter_skew_maker_rebate_bps?: number;
  loss_rebate_bps?: number;
  loss_rebate_min_hold_sec?: number;
  loss_rebate_funding_split_bps?: number;
  total_skew_fee_waived_usd?: number;
  total_maker_rebates_usd?: number;
  total_loss_rebates_usd?: number;
  soft_liq_factor_bps?: number;
  soft_liq_close_bps?: number;
  soft_liq_bonus_bps?: number;
  total_soft_liq_count?: number;
  total_soft_liq_closed_usd?: number;
  // Engine v3 / P2 Commercial Growth optional fields
  cow_trader_window_sec?: number;
  cow_trader_window_cap_usd?: number;
  cow_trader_cooldown_sec?: number;
  cow_flip_cooldown_sec?: number;
  cow_pair_cooldown_sec?: number;
  max_ugnot_long_oi_usd?: number;
  max_ugnot_short_oi_usd?: number;
  long_ugnot_size_usd?: number;
  short_ugnot_size_usd?: number;
  total_rfq_volume_usd?: number;
  total_rfq_count?: number;
}

export interface PositionInfo {
  trader: string;
  market_id: string;
  side: Side;
  collateral_denom: CollateralDenom;
  collateral_amt: number;
  size_usd: number;
  size_base: number;
  entry_price: number;
  entry_funding_cum: string;
  entry_borrow_cum: string;
  last_updated_time: number;
  last_updated_block: number;
  fee_mode?: FeeMode;
  pnl_share_bps?: number;
  opened_at_time?: number;
  skew_rebate_eligible?: boolean;
  open_fees_paid_usd?: number;
  maker_rebates_usd?: number;
}

export interface PendingOrderInfo {
  order_id: number;
  trader: string;
  market_id: string;
  side: Side;
  order_type: OrderType;
  fee_mode?: FeeMode;
  reduce_only: boolean;
  collateral_denom: CollateralDenom;
  collateral_delta: number;
  exec_fee_ugnot: number;
  size_delta_usd: number;
  trigger_price: number;
  acceptable_price: number;
  commit_height: number;
  commit_time: number;
  expire_time: number;
  status: string;
}

export interface TradeRecordInfo {
  order_id: number;
  trader: string;
  market_id: string;
  side: Side;
  order_type: string;
  reduce_only: boolean;
  size_usd: number;
  exec_price: number;
  fee_usd: number;
  cow_matched_usd?: number;
  rebate_usd?: number;
  fee_mode?: FeeMode;
  clearing_mode?: string;
  realized_pnl: string;
  timestamp: number;
  block_height: number;
}

export interface EngineState {
  chain_id: string;
  block_height: number;
  block_time: number;
  paused: boolean;
  close_only: boolean;
  admin: string;
  vault: string;
  self_address: string;
  min_exec_fee_ugnot: number;
  pending_order_count: number;
  open_position_count: number;
  lp_pool_ausdc: number;
  insurance_ausdc: number;
  treasury_ugnot: number;
  total_cow_matched_usd?: number;
  total_cow_fee_saved_usd?: number;
  total_cow_batches?: number;
  total_pnl_share_fees_usd?: number;
  loss_rebate_ausdc?: number;
  total_skew_fee_waived_usd?: number;
  total_maker_rebates_usd?: number;
  total_loss_rebates_usd?: number;
  total_soft_liq_count?: number;
  total_soft_liq_closed_usd?: number;
  senior_pool_ausdc?: number;
  junior_pool_ausdc?: number;
  senior_fee_share_bps?: number;
  senior_pnl_gain_share_bps?: number;
  min_junior_ratio_bps?: number;
  // Engine v3 / P2 fields
  total_ugnot_oi_usd?: number;
  ugnot_reserve_ausdc?: number;
  ugnot_reserve_target_ausdc?: number;
  max_ugnot_oi_bps?: number;
  max_treasury_ugnot?: number;
  lp_commit_required?: boolean;
  lp_min_delay_blocks?: number;
  lp_max_tick_offset_sec?: number;
  lp_max_settle_window_sec?: number;
  pending_lp_request_count?: number;
  rfq_enabled?: boolean;
  rfq_taker_fee_bps?: number;
  rfq_maker_fee_bps?: number;
  rfq_max_oracle_dev_bps?: number;
  total_rfq_volume_usd?: number;
  total_rfq_count?: number;
}

export interface VaultState {
  self_address: string;
  paused: boolean;
  close_only: boolean;
  alp_total_supply: number;
  lp_pool_ausdc: number;
  trader_margin_ausdc: number;
  pending_ausdc: number;
  insurance_ausdc: number;
  protocol_fees_ausdc: number;
  trader_margin_ugnot: number;
  pending_ugnot: number;
  treasury_ugnot: number;
  max_utilization_bps: number;
  withdraw_cooldown_sec: number;
  lp_fee_bps: number;
  ugnot_factor_bps: number;
  rebalance_discount_bps: number;
  user_alp_balance: number;
  user_last_deposit: number;
  loss_rebate_ausdc?: number;
  loss_rebate_share_bps?: number;
  protocol_fee_share_bps?: number;
  insurance_share_bps?: number;
  salp_total_supply?: number;
  senior_pool_ausdc?: number;
  junior_pool_ausdc?: number;
  senior_fee_share_bps?: number;
  senior_pnl_gain_share_bps?: number;
  min_junior_ratio_bps?: number;
  senior_withdraw_cooldown_sec?: number;
  user_salp_balance?: number;
  user_senior_last_deposit?: number;
  // P1 + P2 Vault fields
  protocol_fees_ugnot?: number;
  total_unpaid_claims_ausdc?: number;
  claimable_ausdc?: number;
  ugnot_reserve_ausdc?: number;
  ugnot_reserve_target_ausdc?: number;
  max_ugnot_oi_bps?: number;
  max_treasury_ugnot?: number;
  pending_lp_deposit_ausdc?: number;
  pending_lp_shares_junior?: number;
  pending_lp_shares_senior?: number;
}

export interface LPRequestInfo {
  request_id: number;
  provider: string;
  action: "DEPOSIT" | "WITHDRAW";
  tranche: VaultTranche;
  amount: number;
  min_out: number;
  exec_fee_ugnot: number;
  commit_height: number;
  commit_time: number;
  status: string;
}

export interface RfqQuotePayload {
  signed?: boolean;
  indicative?: boolean;
  chain_id?: string;
  engine_realm?: string;
  market_id: string;
  maker: string;
  maker_is_buy: boolean;
  maker_reduce_only: boolean;
  maker_collateral_bps: number;
  quote_price: number;
  oracle_price?: number;
  spread_bps?: number;
  max_size_usd: number;
  min_size_usd: number;
  nonce: number;
  expiry: number;
  ttl_sec?: number;
  bound_taker?: string;
  digest_hex?: string;
  sig_hex: string;
  taker_fee_bps?: number;
  maker_fee_bps?: number;
  max_oracle_dev_bps?: number;
  packed_feed_obs?: string;
}

export interface SolvencySnapshot {
  total_assets_usd: number;
  pool_equity_usd: number;
  trader_margins_usd: number;
  pending_usd: number;
  insurance_usd: number;
  protocol_fees_usd: number;
  loss_rebate_usd?: number;
  net_trader_upnl_usd: string;
  treasury_ugnot: number;
  backing_ratio_bps: number;
  timestamp: number;
  block_height: number;
}

export interface BoltTickFrame {
  feed_id: string;
  decimals: number;
  mark_price: number;
  bid_price: number;
  ask_price: number;
  timestamp: number;
  emitted_at_ms?: number;
  fetch_latency_ms?: number;
  stream_seq?: number;
  sources_count?: number;
  threshold: number;
  signer_count: number;
  quorum_met: boolean;
  packed_observations: string;
}

export interface OracleState {
  chain_id: string;
  block_height: number;
  block_time: number;
  global_paused: boolean;
  threshold: number;
  signer_count: number;
  signers: Array<{ pub_key_hex: string; label: string; active: boolean }>;
  feeds: Array<{
    feed_id: string;
    decimals: number;
    price: number;
    formatted_price: string;
    timestamp: number;
    block_height: number;
    round_id: number;
    signer_count: number;
    effective_max_deviation_bps?: number;
  }>;
}

export interface CandleBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface LeaderboardEntry {
  trader: string;
  volume_usd: number;
  trades: number;
  realized_pnl: number;
}
