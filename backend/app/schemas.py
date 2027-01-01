from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


PlatformType = Literal["myinvestor", "trade_republic", "cryptocom", "other"]
AssetClassType = Literal["fund", "etf", "stock", "crypto"]
QuoteProviderType = Literal["yahoo", "morningstar", "ft", "coingecko", "binance", "manual"]
TxType = Literal[
    "buy",
    "sell",
    "transfer_out",
    "transfer_in",
    "reward",
    "initial_position",
    "dividend",
    "split",
]
ReviewStatusType = Literal["reviewed", "auto_unreviewed"]


# === Auth ===
class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=256)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=8, max_length=256)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str


# === Assets ===
class AssetCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    isin: str | None = Field(default=None, max_length=32)
    asset_class: AssetClassType
    quote_provider: QuoteProviderType = "manual"
    quote_symbol: str | None = Field(default=None, max_length=64)
    quote_currency: str = Field(default="EUR", max_length=10)
    icon_url: str | None = Field(default=None, max_length=1000)


class AssetUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    isin: str | None = Field(default=None, max_length=32)
    asset_class: AssetClassType | None = None
    quote_provider: QuoteProviderType | None = None
    quote_symbol: str | None = Field(default=None, max_length=64)
    quote_currency: str | None = Field(default=None, max_length=10)
    icon_url: str | None = Field(default=None, max_length=1000)


class ManualPriceRequest(BaseModel):
    manual_price_eur: Decimal | None = Field(default=None, gt=0)


class AssetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    isin: str | None
    asset_class: str
    quote_provider: str
    quote_symbol: str | None
    quote_currency: str
    icon_url: str | None = None
    last_price_eur: Decimal | None
    last_price_native: Decimal | None
    last_fx_rate: Decimal | None
    last_price_at: datetime | None
    manual_price_eur: Decimal | None
    manual_price_at: datetime | None
    effective_price_eur: Decimal | None = None
    price_source: str = "none"
    is_stale: bool = False
    price_age_hours: float | None = None


# === Transactions ===
class TransactionCreate(BaseModel):
    platform: PlatformType
    asset_id: int
    tx_type: TxType
    trade_date: datetime
    value_date: date | None = None
    quantity: Decimal = Field(default=Decimal("0"), ge=0)
    unit_price: Decimal = Field(default=Decimal("0"), ge=0)
    gross_amount: Decimal = Field(default=Decimal("0"), ge=0)
    fees: Decimal = Field(default=Decimal("0"), ge=0)
    tax_withheld: Decimal = Field(default=Decimal("0"), ge=0)
    net_amount_eur: Decimal = Field(default=Decimal("0"), ge=0)
    currency: str = Field(default="EUR", max_length=10)
    fx_rate_to_eur: Decimal = Field(default=Decimal("1"), gt=0)
    market_value_ref_eur: Decimal | None = Field(default=None, ge=0)
    transfer_group_id: str | None = None
    split_ratio: Decimal | None = Field(default=None, gt=0)
    source_metadata_json: str | None = None
    notes: str | None = None
    template_id: int | None = None


class TransactionUpdate(BaseModel):
    platform: PlatformType | None = None
    asset_id: int | None = None
    tx_type: TxType | None = None
    trade_date: datetime | None = None
    value_date: date | None = None
    quantity: Decimal | None = Field(default=None, ge=0)
    unit_price: Decimal | None = Field(default=None, ge=0)
    gross_amount: Decimal | None = Field(default=None, ge=0)
    fees: Decimal | None = Field(default=None, ge=0)
    tax_withheld: Decimal | None = Field(default=None, ge=0)
    net_amount_eur: Decimal | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, max_length=10)
    fx_rate_to_eur: Decimal | None = Field(default=None, gt=0)
    market_value_ref_eur: Decimal | None = Field(default=None, ge=0)
    transfer_group_id: str | None = None
    split_ratio: Decimal | None = Field(default=None, gt=0)
    review_status: ReviewStatusType | None = None
    notes: str | None = None


class TransferCreate(BaseModel):
    platform: PlatformType = "myinvestor"
    source_asset_id: int
    dest_asset_id: int
    out_date: datetime
    in_date: datetime
    out_quantity: Decimal = Field(gt=0)
    in_quantity: Decimal = Field(gt=0)
    out_unit_price: Decimal = Field(default=Decimal("0"), ge=0)
    in_unit_price: Decimal = Field(default=Decimal("0"), ge=0)
    fees_eur: Decimal = Field(default=Decimal("0"), ge=0)
    notes: str | None = None


class TransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    platform: str
    asset_id: int
    asset_name: str | None = None
    asset_isin: str | None = None
    asset_class: str | None = None
    tx_type: str
    trade_date: datetime
    value_date: date | None
    quantity: Decimal
    unit_price: Decimal
    gross_amount: Decimal
    fees: Decimal
    tax_withheld: Decimal
    net_amount_eur: Decimal
    currency: str
    fx_rate_to_eur: Decimal
    market_value_ref_eur: Decimal | None
    transfer_group_id: str | None
    split_ratio: Decimal | None
    source_metadata_json: str | None
    source: str
    external_id: str | None
    review_status: str
    is_manual_override: bool
    is_deleted: bool
    notes: str | None
    created_at: datetime
    updated_at: datetime


# === Templates & Recurring Operations ===
class TemplateCreate(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    platform: PlatformType
    asset_id: int
    tx_type: TxType = "buy"
    default_amount_eur: Decimal = Field(default=Decimal("0"), ge=0)
    default_fees_eur: Decimal = Field(default=Decimal("0"), ge=0)
    reminder_day_of_month: int | None = Field(default=None, ge=1, le=28)
    reminder_enabled: bool = False
    auto_execute: bool = False
    shift_weekends: bool = True


class TemplateUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=150)
    platform: PlatformType | None = None
    asset_id: int | None = None
    tx_type: TxType | None = None
    default_amount_eur: Decimal | None = Field(default=None, ge=0)
    default_fees_eur: Decimal | None = Field(default=None, ge=0)
    reminder_day_of_month: int | None = Field(default=None, ge=1, le=28)
    reminder_enabled: bool | None = None
    auto_execute: bool | None = None
    shift_weekends: bool | None = None


class TemplateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    platform: str
    asset_id: int
    asset_name: str | None = None
    tx_type: str
    default_amount_eur: Decimal
    default_fees_eur: Decimal
    reminder_day_of_month: int | None
    reminder_enabled: bool
    auto_execute: bool = False
    shift_weekends: bool = True
    last_auto_executed_period: str | None = None
    next_execution_date: date | None = None
    last_used_at: datetime | None
    is_due_this_month: bool = False


# === Email Ingestion & Pending Queue ===
class EmailIngestPayload(BaseModel):
    message_id: str = Field(min_length=1, max_length=255)
    sender: str = Field(default="", max_length=255)
    subject: str = Field(default="", max_length=500)
    received_at: datetime | None = None
    body_text: str = ""
    body_html: str = ""


class EmailIngestResponse(BaseModel):
    status: str  # consolidated | pending | ignored_duplicate | ignored_unrecognized
    transaction_id: int | None = None
    pending_id: int | None = None
    external_id: str | None = None
    detail: str | None = None


class PendingEmailOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    external_id: str
    sender: str
    subject: str
    received_at: datetime
    raw_body_text: str
    detected_platform: str | None
    status: str
    error_message: str | None
    parsed_draft_json: str | None
    resolved_tx_id: int | None
    created_at: datetime


class PendingApproveRequest(BaseModel):
    transaction: TransactionCreate


class PendingPairTransferRequest(BaseModel):
    out_pending_id: int
    in_pending_id: int
    transfer: TransferCreate


# === Dashboard & Analytics ===
class OpenLotOut(BaseModel):
    acq_date: datetime
    platform: str
    quantity: Decimal
    cost_eur: Decimal
    unit_cost_eur: Decimal
    fiscal_ref_eur: Decimal | None = None
    source_tx_id: int


class RealizedEventOut(BaseModel):
    sell_date: datetime
    acq_date: datetime
    platform: str
    quantity: Decimal
    cost_eur: Decimal
    proceeds_eur: Decimal
    realized_pnl_eur: Decimal
    sell_tx_id: int


class HoldingOut(BaseModel):
    asset_id: int
    asset_name: str
    isin: str | None
    asset_class: str
    quote_symbol: str | None = None
    icon_url: str | None = None
    platforms: list[str]
    quantity: Decimal
    cost_basis_eur: Decimal
    avg_cost_eur: Decimal
    fiscal_ref_eur: Decimal
    current_price_eur: Decimal | None
    price_source: str
    is_stale: bool
    price_age_hours: float | None
    current_value_eur: Decimal
    unrealized_pnl_eur: Decimal
    unrealized_pnl_pct: Decimal | None
    weight_pct: Decimal


class BreakdownItemOut(BaseModel):
    key: str
    label: str
    value_eur: Decimal
    invested_eur: Decimal
    unrealized_pnl_eur: Decimal
    unrealized_pnl_pct: Decimal | None
    weight_pct: Decimal


class DashboardSummaryOut(BaseModel):
    total_value_eur: Decimal
    total_invested_eur: Decimal
    unrealized_pnl_eur: Decimal
    unrealized_pnl_pct: Decimal | None
    realized_pnl_eur: Decimal
    dividends_gross_eur: Decimal
    dividends_tax_eur: Decimal
    dividends_net_eur: Decimal
    total_fiscal_ref_rewards_eur: Decimal
    xirr_pct: Decimal | None
    pending_count: int
    unreviewed_count: int
    by_platform: list[BreakdownItemOut]
    by_asset_class: list[BreakdownItemOut]
    holdings: list[HoldingOut]


class HistoryPointOut(BaseModel):
    date: date
    portfolio_value_eur: Decimal
    invested_capital_eur: Decimal
    buy_count: int = 0
    sell_count: int = 0
    buy_amount_eur: Decimal = Decimal("0")
    sell_amount_eur: Decimal = Decimal("0")


class AssetLotsDetailOut(BaseModel):
    asset_id: int
    asset_name: str
    open_lots: list[OpenLotOut]
    realized_events: list[RealizedEventOut]


class PricePointOut(BaseModel):
    date: date
    price_eur: Decimal
    open_eur: Decimal | None = None
    high_eur: Decimal | None = None
    low_eur: Decimal | None = None
    buy_count: int = 0
    sell_count: int = 0
    buy_amount_eur: Decimal = Decimal("0")
    sell_amount_eur: Decimal = Decimal("0")


class AssetPriceHistoryOut(BaseModel):
    asset_id: int
    asset_name: str
    isin: str | None
    asset_class: str
    quote_symbol: str | None = None
    icon_url: str | None = None
    current_price_eur: Decimal | None
    price_source: str
    change_eur: Decimal | None
    change_pct: Decimal | None
    period_high_eur: Decimal | None
    period_low_eur: Decimal | None
    points: list[PricePointOut]


class GenericMessage(BaseModel):
    message: str
    extra: dict[str, Any] | None = None


# === Push Notifications & Price Alerts ===
class PushSubscriptionKeys(BaseModel):
    p256dh: str = Field(min_length=10)
    auth: str = Field(min_length=10)


class PushSubscribeRequest(BaseModel):
    endpoint: str = Field(min_length=10, max_length=2000)
    keys: PushSubscriptionKeys


class PushUnsubscribeRequest(BaseModel):
    endpoint: str = Field(min_length=10, max_length=2000)


class AlertConfigUpdate(BaseModel):
    enabled: bool | None = None
    crypto_threshold_pct: Decimal | None = Field(default=None, gt=0, le=100)
    stock_threshold_pct: Decimal | None = Field(default=None, gt=0, le=100)
    etf_threshold_pct: Decimal | None = Field(default=None, gt=0, le=100)
    fund_threshold_pct: Decimal | None = Field(default=None, gt=0, le=100)
    cooldown_hours: int | None = Field(default=None, ge=1, le=72)


class PriceAlertLogOut(BaseModel):
    id: int
    asset_id: int
    asset_name: str
    direction: str
    change_pct: Decimal
    price_eur: Decimal
    reference_price_eur: Decimal
    triggered_at: datetime


class PushConfigOut(BaseModel):
    vapid_public_key: str
    enabled: bool
    crypto_threshold_pct: Decimal
    stock_threshold_pct: Decimal
    etf_threshold_pct: Decimal
    fund_threshold_pct: Decimal
    cooldown_hours: int
    subscription_count: int
    recent_alerts: list[PriceAlertLogOut]
