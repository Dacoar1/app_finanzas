export type PlatformType = "myinvestor" | "trade_republic" | "cryptocom" | "other";
export type AssetClassType = "fund" | "etf" | "stock" | "crypto";
export type QuoteProviderType = "yahoo" | "morningstar" | "ft" | "coingecko" | "binance" | "manual";
export type TxType =
  | "buy"
  | "sell"
  | "transfer_out"
  | "transfer_in"
  | "reward"
  | "initial_position"
  | "dividend"
  | "split";

export interface User {
  id: number;
  username: string;
}

export interface Asset {
  id: number;
  name: string;
  isin: string | null;
  asset_class: AssetClassType;
  quote_provider: QuoteProviderType;
  quote_symbol: string | null;
  quote_currency: string;
  icon_url?: string | null;
  last_price_eur: string | null;
  last_price_native: string | null;
  last_fx_rate: string | null;
  last_price_at: string | null;
  manual_price_eur: string | null;
  manual_price_at: string | null;
  effective_price_eur: string | null;
  price_source: string;
  is_stale: boolean;
  price_age_hours: number | null;
}

export interface Transaction {
  id: number;
  platform: PlatformType;
  asset_id: number;
  asset_name: string | null;
  asset_isin: string | null;
  asset_class: string | null;
  tx_type: TxType;
  trade_date: string;
  value_date: string | null;
  quantity: string;
  unit_price: string;
  gross_amount: string;
  fees: string;
  tax_withheld: string;
  net_amount_eur: string;
  currency: string;
  fx_rate_to_eur: string;
  market_value_ref_eur: string | null;
  transfer_group_id: string | null;
  split_ratio: string | null;
  source_metadata_json: string | null;
  source: "manual" | "email";
  external_id: string | null;
  review_status: "reviewed" | "auto_unreviewed";
  is_manual_override: boolean;
  is_deleted: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Template {
  id: number;
  name: string;
  platform: PlatformType;
  asset_id: number;
  asset_name: string | null;
  tx_type: TxType;
  default_amount_eur: string;
  default_fees_eur: string;
  reminder_day_of_month: number | null;
  reminder_enabled: boolean;
  auto_execute: boolean;
  shift_weekends: boolean;
  last_auto_executed_period: string | null;
  next_execution_date: string | null;
  last_used_at: string | null;
  is_due_this_month: boolean;
}

export interface PendingEmail {
  id: number;
  external_id: string;
  sender: string;
  subject: string;
  received_at: string;
  raw_body_text: string;
  detected_platform: PlatformType | null;
  status: string;
  error_message: string | null;
  parsed_draft_json: string | null;
  resolved_tx_id: number | null;
  created_at: string;
}

export interface Holding {
  asset_id: number;
  asset_name: string;
  isin: string | null;
  asset_class: string;
  quote_symbol?: string | null;
  icon_url?: string | null;
  platforms: string[];
  quantity: string;
  cost_basis_eur: string;
  avg_cost_eur: string;
  fiscal_ref_eur: string;
  current_price_eur: string | null;
  price_source: string;
  is_stale: boolean;
  price_age_hours: number | null;
  current_value_eur: string;
  unrealized_pnl_eur: string;
  unrealized_pnl_pct: string | null;
  weight_pct: string;
}

export interface BreakdownItem {
  key: string;
  label: string;
  value_eur: string;
  invested_eur: string;
  unrealized_pnl_eur: string;
  unrealized_pnl_pct: string | null;
  weight_pct: string;
}

export interface DashboardSummary {
  total_value_eur: string;
  total_invested_eur: string;
  unrealized_pnl_eur: string;
  unrealized_pnl_pct: string | null;
  realized_pnl_eur: string;
  dividends_gross_eur: string;
  dividends_tax_eur: string;
  dividends_net_eur: string;
  total_fiscal_ref_rewards_eur: string;
  xirr_pct: string | null;
  pending_count: number;
  unreviewed_count: number;
  by_platform: BreakdownItem[];
  by_asset_class: BreakdownItem[];
  holdings: Holding[];
}

export interface HistoryPoint {
  date: string;
  portfolio_value_eur: string;
  invested_capital_eur: string;
  buy_count?: number;
  sell_count?: number;
  buy_amount_eur?: string;
  sell_amount_eur?: string;
}

export interface OpenLot {
  acq_date: string;
  platform: string;
  quantity: string;
  cost_eur: string;
  unit_cost_eur: string;
  fiscal_ref_eur: string | null;
  source_tx_id: number;
}

export interface RealizedEvent {
  sell_date: string;
  acq_date: string;
  platform: string;
  quantity: string;
  cost_eur: string;
  proceeds_eur: string;
  realized_pnl_eur: string;
  sell_tx_id: number;
}

export interface AssetLotsDetail {
  asset_id: number;
  asset_name: string;
  open_lots: OpenLot[];
  realized_events: RealizedEvent[];
}

export interface PricePoint {
  date: string;
  price_eur: string;
  open_eur?: string | null;
  high_eur?: string | null;
  low_eur?: string | null;
  buy_count?: number;
  sell_count?: number;
  buy_amount_eur?: string;
  sell_amount_eur?: string;
}

export interface AssetPriceHistory {
  asset_id: number;
  asset_name: string;
  isin: string | null;
  asset_class: string;
  quote_symbol?: string | null;
  icon_url?: string | null;
  current_price_eur: string | null;
  price_source: string;
  change_eur: string | null;
  change_pct: string | null;
  period_high_eur: string | null;
  period_low_eur: string | null;
  points: PricePoint[];
}

export interface PriceAlertLog {
  id: number;
  asset_id: number;
  asset_name: string;
  direction: "up" | "down";
  change_pct: string;
  price_eur: string;
  reference_price_eur: string;
  triggered_at: string;
}

export interface PushConfig {
  vapid_public_key: string;
  enabled: boolean;
  crypto_threshold_pct: string;
  stock_threshold_pct: string;
  etf_threshold_pct: string;
  fund_threshold_pct: string;
  cooldown_hours: number;
  subscription_count: number;
  recent_alerts: PriceAlertLog[];
}
