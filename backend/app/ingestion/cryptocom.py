from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
import re

from app.ingestion.utils import (
    extract_forwarded_original_date,
    html_to_clean_text,
    parse_decimal_flexible,
)


@dataclass
class CryptoComParsed:
    external_id: str
    sold_asset: str
    sold_quantity: Decimal
    received_asset: str
    received_quantity: Decimal
    trade_date: datetime


SELL_RE = re.compile(
    r"You\s+have\s+sold\s+([0-9][0-9.,]*)\s+([A-Z0-9]{2,10})\s+for\s+([0-9][0-9.,]*)\s+([A-Z0-9]{2,10})",
    flags=re.IGNORECASE,
)


def parse_cryptocom_email(
    body_text: str,
    body_html: str,
    received_at: datetime | None,
    message_id: str,
) -> CryptoComParsed:
    """Parses Crypto.com conversion email ('You have sold 516.6 CRO for 0.00032893 BTC.').

    Supports forwarded emails by reading original forwarded Date header when present and
    constructing a forwarding-immune deterministic external_id.
    """
    text = html_to_clean_text(body_text, body_html)
    m = SELL_RE.search(text)
    if not m:
        raise ValueError("No se encontró el patrón 'You have sold X for Y' en el correo de Crypto.com")

    sold_qty = parse_decimal_flexible(m.group(1))
    sold_asset = m.group(2).upper().strip()
    recv_qty = parse_decimal_flexible(m.group(3))
    recv_asset = m.group(4).upper().strip()

    if sold_qty is None or recv_qty is None or sold_qty <= 0 or recv_qty <= 0:
        raise ValueError("Cantidades inválidas en el correo de Crypto.com")

    orig_dt = extract_forwarded_original_date(text)
    if orig_dt is not None:
        trade_dt = orig_dt
    elif received_at is not None:
        trade_dt = received_at.replace(tzinfo=timezone.utc) if received_at.tzinfo is None else received_at.astimezone(timezone.utc)
    else:
        trade_dt = datetime.now(timezone.utc)

    # Forwarding-immune deterministic external_id (same conversion forwarded twice produces identical key)
    sold_norm = format(sold_qty.normalize(), "f")
    recv_norm = format(recv_qty.normalize(), "f")
    external_id = f"cryptocom:{trade_dt.strftime('%Y%m%d%H%M')}:{sold_norm}_{sold_asset}:{recv_norm}_{recv_asset}"

    return CryptoComParsed(
        external_id=external_id,
        sold_asset=sold_asset,
        sold_quantity=sold_qty,
        received_asset=recv_asset,
        received_quantity=recv_qty,
        trade_date=trade_dt,
    )
