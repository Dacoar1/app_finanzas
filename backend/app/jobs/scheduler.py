from __future__ import annotations

import asyncio
from datetime import date
import json
import logging

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger
from sqlalchemy import func, select

from app.config import Settings
from app.db import SessionLocal
from app.engine.fifo import LedgerTx, run_fifo_engine
from app.engine.metrics import compute_portfolio_breakdown
from app.jobs.backup import run_daily_gcs_backup
from app.jobs.recurring import run_due_recurring_templates
from app.models import AlertConfig, Asset, DailySnapshot, PushSubscription, Transaction
from app.notifications.push import evaluate_and_send_price_alerts
from app.quotes.service import refresh_all_quotes, resolve_effective_price

logger = logging.getLogger(__name__)


def job_refresh_daily_fund_navs(settings: Settings) -> None:
    logger.info("Ejecutando actualización diaria de NAV de fondos (ISIN)...")
    db = SessionLocal()
    try:
        stats = asyncio.run(refresh_all_quotes(db, force=True, only_funds=True))
        logger.info("NAV fondos actualizado: %s", stats)
        alert_stats = evaluate_and_send_price_alerts(db, settings)
        if alert_stats["triggered"]:
            logger.info("Alertas de precio tras NAV fondos: %s", alert_stats)
    except Exception as exc:
        logger.exception("Error en actualización diaria de NAV: %s", exc)
    finally:
        db.close()


def job_check_price_alerts(settings: Settings) -> None:
    db = SessionLocal()
    try:
        cfg = db.get(AlertConfig, 1)
        sub_count = db.scalar(select(func.count(PushSubscription.id))) or 0
        if (cfg is not None and not cfg.enabled) or sub_count == 0:
            return
        asyncio.run(refresh_all_quotes(db, force=False))
        alert_stats = evaluate_and_send_price_alerts(db, settings)
        if alert_stats["triggered"]:
            logger.info("Alertas de precio disparadas: %s", alert_stats)
    except Exception as exc:
        logger.exception("Error comprobando alertas de precio: %s", exc)
    finally:
        db.close()


def job_run_recurring_templates(settings: Settings) -> None:
    db = SessionLocal()
    try:
        stats = asyncio.run(run_due_recurring_templates(db, settings))
        if stats["executed"]:
            logger.info("Operaciones recurrentes ejecutadas: %s", stats)
    except Exception as exc:
        logger.exception("Error ejecutando operaciones recurrentes: %s", exc)
    finally:
        db.close()


def job_record_daily_snapshot() -> None:
    logger.info("Generando snapshot diario de valoración de cartera...")
    db = SessionLocal()
    try:
        txs = db.scalars(
            select(Transaction)
            .where(Transaction.is_deleted.is_(False))
            .order_by(Transaction.trade_date.asc(), Transaction.id.asc())
        ).all()
        if not txs:
            return

        ledger = [
            LedgerTx(
                id=t.id,
                platform=t.platform,
                asset_id=t.asset_id,
                tx_type=t.tx_type,
                trade_date=t.trade_date,
                quantity=t.quantity,
                net_amount_eur=t.net_amount_eur,
                gross_amount=t.gross_amount,
                fees=t.fees,
                tax_withheld=t.tax_withheld,
                fx_rate_to_eur=t.fx_rate_to_eur,
                market_value_ref_eur=t.market_value_ref_eur,
                transfer_group_id=t.transfer_group_id,
                split_ratio=t.split_ratio,
            )
            for t in txs
        ]
        fifo = run_fifo_engine(ledger)
        assets = db.scalars(select(Asset)).all()
        asset_info = {
            a.id: {"name": a.name, "isin": a.isin, "asset_class": a.asset_class, **resolve_effective_price(a)}
            for a in assets
        }
        summary = compute_portfolio_breakdown(fifo, asset_info)
        today = date.today()

        snap = db.get(DailySnapshot, today)
        breakdown_str = json.dumps(
            {
                "by_platform": [
                    {"key": b["key"], "value_eur": str(b["value_eur"])} for b in summary["by_platform"]
                ]
            },
            ensure_ascii=False,
        )
        if snap:
            snap.total_value_eur = summary["total_value_eur"]
            snap.total_invested_eur = summary["total_invested_eur"]
            snap.unrealized_pnl_eur = summary["unrealized_pnl_eur"]
            snap.realized_pnl_eur = summary["realized_pnl_eur"]
            snap.dividends_net_eur = summary["dividends_net_eur"]
            snap.breakdown_json = breakdown_str
        else:
            snap = DailySnapshot(
                snapshot_date=today,
                total_value_eur=summary["total_value_eur"],
                total_invested_eur=summary["total_invested_eur"],
                unrealized_pnl_eur=summary["unrealized_pnl_eur"],
                realized_pnl_eur=summary["realized_pnl_eur"],
                dividends_net_eur=summary["dividends_net_eur"],
                breakdown_json=breakdown_str,
            )
        db.add(snap)
        db.commit()
        logger.info("Snapshot diario guardado para %s: %s EUR", today, summary["total_value_eur"])
    except Exception as exc:
        logger.exception("Error guardando snapshot diario: %s", exc)
    finally:
        db.close()


def create_scheduler(settings: Settings) -> BackgroundScheduler:
    scheduler = BackgroundScheduler(timezone=settings.timezone)
    scheduler.add_job(
        lambda: job_refresh_daily_fund_navs(settings),
        CronTrigger(hour=7, minute=30, timezone=settings.timezone),
        id="daily_fund_nav",
        replace_existing=True,
    )
    scheduler.add_job(
        lambda: job_check_price_alerts(settings),
        IntervalTrigger(minutes=15, timezone=settings.timezone),
        id="price_alerts_check",
        replace_existing=True,
    )
    scheduler.add_job(
        lambda: job_run_recurring_templates(settings),
        CronTrigger(hour=18, minute=15, timezone=settings.timezone),
        id="recurring_ops_primary",
        replace_existing=True,
    )
    scheduler.add_job(
        lambda: job_run_recurring_templates(settings),
        CronTrigger(hour=20, minute=30, timezone=settings.timezone),
        id="recurring_ops_retry",
        replace_existing=True,
    )
    scheduler.add_job(
        job_record_daily_snapshot,
        CronTrigger(hour=23, minute=50, timezone=settings.timezone),
        id="daily_snapshot",
        replace_existing=True,
    )
    scheduler.add_job(
        lambda: run_daily_gcs_backup(settings),
        CronTrigger(hour=3, minute=0, timezone="UTC"),
        id="daily_gcs_backup",
        replace_existing=True,
    )
    return scheduler
