from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class DecimalText(TypeDecorator):
    """Stores exact Decimal values as TEXT in SQLite to avoid IEEE-754 rounding drift."""

    impl = Text
    cache_ok = True

    def process_bind_param(self, value: Any, dialect: Any) -> str | None:
        if value is None:
            return None
        if not isinstance(value, Decimal):
            value = Decimal(str(value))
        # Normalize without scientific notation
        return format(value, "f")

    def process_result_value(self, value: Any, dialect: Any) -> Decimal | None:
        if value is None:
            return None
        return Decimal(str(value))


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class Asset(Base):
    __tablename__ = "assets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    isin: Mapped[str | None] = mapped_column(String(32), unique=True, nullable=True, index=True)
    asset_class: Mapped[str] = mapped_column(
        String(32), nullable=False
    )  # fund | etf | stock | crypto
    quote_provider: Mapped[str] = mapped_column(
        String(32), nullable=False, default="manual"
    )  # yahoo | morningstar | ft | coingecko | binance | manual
    quote_symbol: Mapped[str | None] = mapped_column(String(64), nullable=True)
    quote_currency: Mapped[str] = mapped_column(String(10), nullable=False, default="EUR")
    icon_url: Mapped[str | None] = mapped_column(Text, nullable=True)

    last_price_eur: Mapped[Decimal | None] = mapped_column(DecimalText(), nullable=True)
    last_price_native: Mapped[Decimal | None] = mapped_column(DecimalText(), nullable=True)
    last_fx_rate: Mapped[Decimal | None] = mapped_column(DecimalText(), nullable=True)
    last_price_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    manual_price_eur: Mapped[Decimal | None] = mapped_column(DecimalText(), nullable=True)
    manual_price_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    transactions: Mapped[list[Transaction]] = relationship("Transaction", back_populates="asset")


class Transaction(Base):
    __tablename__ = "transactions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    platform: Mapped[str] = mapped_column(
        String(32), nullable=False, index=True
    )  # myinvestor | trade_republic | cryptocom | other
    asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id", ondelete="RESTRICT"), nullable=False, index=True)
    tx_type: Mapped[str] = mapped_column(
        String(32), nullable=False, index=True
    )  # buy | sell | transfer_out | transfer_in | reward | initial_position | dividend | split

    trade_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    value_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    quantity: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False, default=Decimal("0"))
    unit_price: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False, default=Decimal("0"))
    gross_amount: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False, default=Decimal("0"))
    fees: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False, default=Decimal("0"))
    tax_withheld: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False, default=Decimal("0"))
    net_amount_eur: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False, default=Decimal("0"))

    currency: Mapped[str] = mapped_column(String(10), nullable=False, default="EUR")
    fx_rate_to_eur: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False, default=Decimal("1"))

    market_value_ref_eur: Mapped[Decimal | None] = mapped_column(DecimalText(), nullable=True)
    transfer_group_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    split_ratio: Mapped[Decimal | None] = mapped_column(DecimalText(), nullable=True)
    source_metadata_json: Mapped[str | None] = mapped_column(Text, nullable=True)

    source: Mapped[str] = mapped_column(String(16), nullable=False, default="manual")  # manual | email
    external_id: Mapped[str | None] = mapped_column(String(255), unique=True, nullable=True, index=True)
    review_status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="reviewed"
    )  # reviewed | auto_unreviewed
    is_manual_override: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_deleted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    asset: Mapped[Asset] = relationship("Asset", back_populates="transactions")


class PendingEmail(Base):
    __tablename__ = "pending_emails"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    external_id: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    sender: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    subject: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    raw_body_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    raw_body_html: Mapped[str] = mapped_column(Text, nullable=False, default="")
    detected_platform: Mapped[str | None] = mapped_column(String(32), nullable=True)
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="parse_error", index=True
    )  # parse_error | needs_review | needs_transfer_pair | resolved | dismissed
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    parsed_draft_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolved_tx_id: Mapped[int | None] = mapped_column(
        ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class Template(Base):
    __tablename__ = "templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    platform: Mapped[str] = mapped_column(String(32), nullable=False)
    asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id", ondelete="CASCADE"), nullable=False)
    tx_type: Mapped[str] = mapped_column(String(32), nullable=False, default="buy")
    default_amount_eur: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False, default=Decimal("0"))
    default_fees_eur: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False, default=Decimal("0"))
    reminder_day_of_month: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reminder_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    auto_execute: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    shift_weekends: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    last_auto_executed_period: Mapped[str | None] = mapped_column(String(7), nullable=True)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    asset: Mapped[Asset] = relationship("Asset")


class PriceHistory(Base):
    __tablename__ = "price_history"
    __table_args__ = (
        UniqueConstraint("asset_id", "price_date", name="uq_price_history_asset_date"),
        Index("ix_price_history_asset_date", "asset_id", "price_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id", ondelete="CASCADE"), nullable=False)
    price_date: Mapped[date] = mapped_column(Date, nullable=False)
    close_eur: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False)
    source: Mapped[str] = mapped_column(String(32), nullable=False, default="provider")


class DailySnapshot(Base):
    __tablename__ = "daily_snapshots"

    snapshot_date: Mapped[date] = mapped_column(Date, primary_key=True)
    total_value_eur: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False)
    total_invested_eur: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False)
    unrealized_pnl_eur: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False)
    realized_pnl_eur: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False)
    dividends_net_eur: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False)
    breakdown_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class AlertConfig(Base):
    __tablename__ = "alert_config"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    crypto_threshold_pct: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False, default=Decimal("5.0"))
    stock_threshold_pct: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False, default=Decimal("3.0"))
    etf_threshold_pct: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False, default=Decimal("3.0"))
    fund_threshold_pct: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False, default=Decimal("2.0"))
    cooldown_hours: Mapped[int] = mapped_column(Integer, nullable=False, default=8)
    vapid_public_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    vapid_private_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class PushSubscription(Base):
    __tablename__ = "push_subscriptions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    endpoint: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    p256dh: Mapped[str] = mapped_column(Text, nullable=False)
    auth: Mapped[str] = mapped_column(Text, nullable=False)
    user_agent: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PriceAlertLog(Base):
    __tablename__ = "price_alert_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id", ondelete="CASCADE"), nullable=False, index=True)
    direction: Mapped[str] = mapped_column(String(10), nullable=False)  # up | down
    change_pct: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False)
    price_eur: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False)
    reference_price_eur: Mapped[Decimal] = mapped_column(DecimalText(), nullable=False)
    triggered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    asset: Mapped[Asset] = relationship("Asset")
