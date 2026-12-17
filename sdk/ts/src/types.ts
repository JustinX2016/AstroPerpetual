export type Side = "LONG" | "SHORT";
export type OrderType = "MARKET" | "LIMIT" | "TP" | "SL";
export type CollateralDenom = "ausdc" | "ugnot";
export type LPTranche = "JUNIOR" | "SENIOR";
export type FeeMode = "STANDARD" | "PNL_SHARE";

export interface AstroPerpConfig {
  chainId: string;
  rpcUrl: string;
  fallbackRpcUrls?: string[];
  quoteSymbol?: string;
  mintStableUrl?: string;
  engineRealm: string;
  vaultRealm: string;
  ausdcRealm: string;
  adapterRealm: string;
  oracleRealm: string;
  boltUrl?: string;
  aggregatorUrl?: string;
  porRealm?: string;
  requestTimeoutMs?: number;
}

export interface MarketInfo {
  market_id: string;
  feed_id: string;
  quote_feed_id?: string;
  is_ratio?: boolean;
  max_leg_skew_sec?: number;
  feed_key?: string;
  max_leverage_bps: number;
  maint_margin_bps: number;
  taker_fee_bps: number;
  cow_fee_discount_bps?: number;
  pnl_share_bps?: number;
  soft_liq_factor_bps?: number;
  soft_liq_close_bps?: number;
  soft_liq_bonus_bps?: number;
  loss_rebate_bps?: number;
  liq_bonus_bps: number;
  skew_scale_usd: number;
  max_funding_rate_per_year_bps: number;
  max_borrow_rate_per_year_bps: number;
  max_long_oi_usd: number;
  max_short_oi_usd: number;
  max_ugnot_long_oi_usd?: number;
  max_ugnot_short_oi_usd?: number;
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
}

export interface PendingOrderInfo {
  order_id: number;
  trader: string;
  market_id: string;
  side: Side;
  order_type: OrderType;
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
  pending_admin: string;
  guardian: string;
  vault: string;
  self_address: string;
  min_exec_fee_ugnot: number;
  pending_exec_fees_ugnot: number;
  market_count: number;
  pending_order_count: number;
  open_position_count: number;
  next_order_id: number;
  lp_pool_ausdc: number;
  insurance_ausdc: number;
  treasury_ugnot: number;
  lp_commit_required?: boolean;
  lp_min_delay_blocks?: number;
  lp_max_tick_offset_sec?: number;
  lp_max_settle_window_sec?: number;
  rfq_enabled?: boolean;
  rfq_taker_fee_bps?: number;
  rfq_maker_fee_bps?: number;
  rfq_max_oracle_dev_bps?: number;
}

export interface VaultState {
  self_address: string;
  paused: boolean;
  close_only: boolean;
  admin: string;
  guardian: string;
  engine: string;
  alp_total_supply: number;
  salp_total_supply?: number;
  lp_pool_ausdc: number;
  senior_pool_ausdc?: number;
  junior_pool_ausdc?: number;
  senior_fee_share_bps?: number;
  senior_pnl_gain_share_bps?: number;
  min_junior_ratio_bps?: number;
  senior_withdraw_cooldown_sec?: number;
  trader_margin_ausdc: number;
  pending_ausdc: number;
  insurance_ausdc: number;
  loss_rebate_ausdc?: number;
  ugnot_reserve_ausdc?: number;
  total_unpaid_claims_ausdc?: number;
  protocol_fees_ausdc: number;
  trader_margin_ugnot: number;
  pending_ugnot: number;
  treasury_ugnot: number;
  insurance_ugnot: number;
  protocol_fees_ugnot: number;
  max_utilization_bps: number;
  max_ugnot_oi_bps?: number;
  withdraw_cooldown_sec: number;
  lp_fee_bps: number;
  ugnot_factor_bps: number;
  rebalance_discount_bps: number;
  user_alp_balance: number;
  user_last_deposit: number;
  user_salp_balance?: number;
  user_senior_last_deposit?: number;
}

export interface SolvencySnapshot {
  total_assets_usd: number;
  total_liabilities_usd?: number;
  pool_equity_usd: number;
  senior_pool_usd?: number;
  junior_pool_usd?: number;
  trader_margins_usd: number;
  pending_usd: number;
  insurance_usd: number;
  loss_rebate_usd?: number;
  unpaid_claims_usd?: number;
  protocol_fees_usd: number;
  net_trader_upnl_usd: string;
  treasury_ugnot: number;
  backing_ratio_bps: number;
  timestamp: number;
  block_height: number;
}

export interface LPRequestInfo {
  request_id: number;
  provider: string;
  action: "DEPOSIT" | "WITHDRAW";
  tranche: LPTranche;
  amount: number;
  min_out: number;
  commit_height: number;
  commit_time: number;
}

export interface SignedRFQQuote {
  signed: boolean;
  indicative: boolean;
  chain_id: string;
  engine_realm: string;
  market_id: string;
  maker: string;
  maker_is_buy: boolean;
  maker_reduce_only: boolean;
  maker_collateral_bps: number;
  quote_price: number | string;
  oracle_price: number | string;
  spread_bps: number;
  max_size_usd: number | string;
  min_size_usd: number | string;
  nonce: number | string;
  expiry: number;
  bound_taker: string;
  digest_hex: string;
  sig_hex: string;
  packed_feed_obs: string;
}

export interface OrderRequest {
  caller: string;
  lpVaultAddress: string;
  marketID: string;
  side: Side;
  orderType: OrderType;
  reduceOnly: boolean;
  collateralDenom: CollateralDenom;
  collateralDelta: bigint | string;
  sizeDeltaUSD: bigint | string;
  triggerPrice?: bigint | string;
  acceptablePrice: bigint | string;
  feeMode?: FeeMode;
  execFeeUgnot?: bigint | string;
}

export interface BoltTickFrame {
  feed_id: string;
  decimals: number;
  mark_price: number;
  bid_price: number;
  ask_price: number;
  timestamp: number;
  emitted_at_ms?: number;
  stream_seq?: number;
  threshold: number;
  signer_count: number;
  quorum_met: boolean;
  packed_observations: string;
}

export interface AdenaMessage {
  type: "/vm.m_call";
  value: {
    caller: string;
    send: string;
    pkg_path: string;
    func: string;
    args: string[];
  };
}
