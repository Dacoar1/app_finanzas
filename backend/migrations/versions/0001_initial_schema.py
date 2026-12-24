"""initial schema

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-24 00:00:00.000000
"""
from alembic import op
import sqlalchemy as sa

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("username", sa.String(length=100), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("username"),
    )

    op.create_table(
        "assets",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("isin", sa.String(length=32), nullable=True),
        sa.Column("asset_class", sa.String(length=32), nullable=False),
        sa.Column("quote_provider", sa.String(length=32), nullable=False),
        sa.Column("quote_symbol", sa.String(length=64), nullable=True),
        sa.Column("quote_currency", sa.String(length=10), nullable=False),
        sa.Column("last_price_eur", sa.Text(), nullable=True),
        sa.Column("last_price_native", sa.Text(), nullable=True),
        sa.Column("last_fx_rate", sa.Text(), nullable=True),
        sa.Column("last_price_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("manual_price_eur", sa.Text(), nullable=True),
        sa.Column("manual_price_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("isin"),
    )
    op.create_index("ix_assets_isin", "assets", ["isin"], unique=False)

    op.create_table(
        "transactions",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("platform", sa.String(length=32), nullable=False),
        sa.Column("asset_id", sa.Integer(), nullable=False),
        sa.Column("tx_type", sa.String(length=32), nullable=False),
        sa.Column("trade_date", sa.DateTime(timezone=True), nullable=False),
        sa.Column("value_date", sa.Date(), nullable=True),
        sa.Column("quantity", sa.Text(), nullable=False),
        sa.Column("unit_price", sa.Text(), nullable=False),
        sa.Column("gross_amount", sa.Text(), nullable=False),
        sa.Column("fees", sa.Text(), nullable=False),
        sa.Column("tax_withheld", sa.Text(), nullable=False),
        sa.Column("net_amount_eur", sa.Text(), nullable=False),
        sa.Column("currency", sa.String(length=10), nullable=False),
        sa.Column("fx_rate_to_eur", sa.Text(), nullable=False),
        sa.Column("market_value_ref_eur", sa.Text(), nullable=True),
        sa.Column("transfer_group_id", sa.String(length=64), nullable=True),
        sa.Column("split_ratio", sa.Text(), nullable=True),
        sa.Column("source_metadata_json", sa.Text(), nullable=True),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("external_id", sa.String(length=255), nullable=True),
        sa.Column("review_status", sa.String(length=24), nullable=False),
        sa.Column("is_manual_override", sa.Boolean(), nullable=False),
        sa.Column("is_deleted", sa.Boolean(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["asset_id"], ["assets.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("external_id"),
    )
    op.create_index("ix_transactions_platform", "transactions", ["platform"], unique=False)
    op.create_index("ix_transactions_asset_id", "transactions", ["asset_id"], unique=False)
    op.create_index("ix_transactions_tx_type", "transactions", ["tx_type"], unique=False)
    op.create_index("ix_transactions_trade_date", "transactions", ["trade_date"], unique=False)
    op.create_index("ix_transactions_transfer_group_id", "transactions", ["transfer_group_id"], unique=False)
    op.create_index("ix_transactions_external_id", "transactions", ["external_id"], unique=False)
    op.create_index("ix_transactions_is_deleted", "transactions", ["is_deleted"], unique=False)

    op.create_table(
        "pending_emails",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("external_id", sa.String(length=255), nullable=False),
        sa.Column("sender", sa.String(length=255), nullable=False),
        sa.Column("subject", sa.String(length=500), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("raw_body_text", sa.Text(), nullable=False),
        sa.Column("raw_body_html", sa.Text(), nullable=False),
        sa.Column("detected_platform", sa.String(length=32), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("parsed_draft_json", sa.Text(), nullable=True),
        sa.Column("resolved_tx_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["resolved_tx_id"], ["transactions.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("external_id"),
    )
    op.create_index("ix_pending_emails_external_id", "pending_emails", ["external_id"], unique=False)
    op.create_index("ix_pending_emails_status", "pending_emails", ["status"], unique=False)

    op.create_table(
        "templates",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(length=150), nullable=False),
        sa.Column("platform", sa.String(length=32), nullable=False),
        sa.Column("asset_id", sa.Integer(), nullable=False),
        sa.Column("tx_type", sa.String(length=32), nullable=False),
        sa.Column("default_amount_eur", sa.Text(), nullable=False),
        sa.Column("default_fees_eur", sa.Text(), nullable=False),
        sa.Column("reminder_day_of_month", sa.Integer(), nullable=True),
        sa.Column("reminder_enabled", sa.Boolean(), nullable=False),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["asset_id"], ["assets.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_table(
        "price_history",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("asset_id", sa.Integer(), nullable=False),
        sa.Column("price_date", sa.Date(), nullable=False),
        sa.Column("close_eur", sa.Text(), nullable=False),
        sa.Column("source", sa.String(length=32), nullable=False),
        sa.ForeignKeyConstraint(["asset_id"], ["assets.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("asset_id", "price_date", name="uq_price_history_asset_date"),
    )
    op.create_index("ix_price_history_asset_date", "price_history", ["asset_id", "price_date"], unique=False)

    op.create_table(
        "daily_snapshots",
        sa.Column("snapshot_date", sa.Date(), nullable=False),
        sa.Column("total_value_eur", sa.Text(), nullable=False),
        sa.Column("total_invested_eur", sa.Text(), nullable=False),
        sa.Column("unrealized_pnl_eur", sa.Text(), nullable=False),
        sa.Column("realized_pnl_eur", sa.Text(), nullable=False),
        sa.Column("dividends_net_eur", sa.Text(), nullable=False),
        sa.Column("breakdown_json", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("snapshot_date"),
    )


def downgrade() -> None:
    op.drop_table("daily_snapshots")
    op.drop_index("ix_price_history_asset_date", table_name="price_history")
    op.drop_table("price_history")
    op.drop_table("templates")
    op.drop_index("ix_pending_emails_status", table_name="pending_emails")
    op.drop_index("ix_pending_emails_external_id", table_name="pending_emails")
    op.drop_table("pending_emails")
    op.drop_index("ix_transactions_is_deleted", table_name="transactions")
    op.drop_index("ix_transactions_external_id", table_name="transactions")
    op.drop_index("ix_transactions_transfer_group_id", table_name="transactions")
    op.drop_index("ix_transactions_trade_date", table_name="transactions")
    op.drop_index("ix_transactions_tx_type", table_name="transactions")
    op.drop_index("ix_transactions_asset_id", table_name="transactions")
    op.drop_index("ix_transactions_platform", table_name="transactions")
    op.drop_table("transactions")
    op.drop_index("ix_assets_isin", table_name="assets")
    op.drop_table("assets")
    op.drop_table("users")
