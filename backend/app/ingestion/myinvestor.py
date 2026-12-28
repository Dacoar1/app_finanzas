from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timezone
from decimal import Decimal
import re
import unicodedata

from app.ingestion.utils import html_to_clean_text, parse_decimal_flexible


@dataclass
class MyInvestorParsed:
    external_id: str
    isin: str
    asset_name: str
    raw_operation: str
    tx_type: str  # buy | sell | transfer_out | transfer_in
    needs_transfer_pair: bool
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


def _strip_accents(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")


def _parse_ddmmyyyy(raw: str) -> date | None:
    m = re.search(r"(\d{2})/(\d{2})/(\d{4})", raw)
    if not m:
        return None
    try:
        return date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    except ValueError:
        return None


def _next_non_empty_lines(lines: list[str], start_idx: int, count: int = 3) -> list[str]:
    found: list[str] = []
    for line in lines[start_idx + 1:]:
        stripped = line.strip()
        if stripped:
            found.append(stripped)
            if len(found) >= count:
                break
    return found


def _classify_operation(raw_op: str) -> tuple[str, bool]:
    norm = _strip_accents(raw_op).upper()
    if "TRASPASO" in norm:
        if "REEMBOLSO" in norm or "SALIDA" in norm or "VENTA" in norm:
            return ("transfer_out", True)
        return ("transfer_in", True)
    if "SUSCRIPCION" in norm or "COMPRA" in norm:
        return ("buy", False)
    if "REEMBOLSO" in norm or "VENTA" in norm:
        return ("sell", False)
    return ("buy", True)


def parse_myinvestor_email(body_text: str, body_html: str) -> MyInvestorParsed:
    """Parses MyInvestor 'CONFIRMACIÓN DE OPERACIÓN DE VALORES' email body (text/HTML, no PDF)."""
    text = html_to_clean_text(body_text, body_html)
    lines = [re.sub(r"[ \t]+", " ", l).strip() for l in text.split("\n")]
    non_empty = [l for l in lines if l]

    # 1. ISIN
    isin_m = re.search(r"C[oó]digo\s+ISIN\s*:\s*([A-Z]{2}[A-Z0-9]{10})", text, flags=re.IGNORECASE)
    if not isin_m:
        raise ValueError("No se encontró el Código ISIN en el correo de MyInvestor")
    isin = isin_m.group(1).upper()

    # 2. Asset name (line immediately preceding 'Código ISIN:' or inline after market label)
    asset_name = f"Fondo {isin}"
    for idx, line in enumerate(non_empty):
        if re.search(r"C[oó]digo\s+ISIN\s*:", line, flags=re.IGNORECASE):
            if idx > 0:
                candidate = non_empty[idx - 1]
                # Remove leading market label like "FONDOS EXTR " or "FONDOS NAC "
                candidate = re.sub(
                    r"^(?:FONDOS\s+EXTR(?:ANJERO)?|FONDOS\s+NAC(?:IONAL)?|FONDOS|MERCADO\s+CONTINUO)\s+",
                    "",
                    candidate,
                    flags=re.IGNORECASE,
                ).strip()
                candidate = candidate.rstrip(" -–—").strip()
                if candidate and "VALOR" not in candidate.upper():
                    asset_name = candidate
            break

    # 3. Operación & Referencia Operación
    raw_op = ""
    ref_op = ""
    for idx, line in enumerate(non_empty):
        norm = _strip_accents(line).lower()
        if "operacion" in norm and "referencia operacion" in norm:
            vals = _next_non_empty_lines(non_empty, idx, count=2)
            if vals:
                # Usually single line: "SUSCRIPCION I.I.C. 162736435/857"
                m = re.match(r"^(.+?)\s+([0-9A-Za-z\-]+/[0-9A-Za-z\-]+|[0-9]{6,})\s*$", vals[0])
                if m:
                    raw_op = m.group(1).strip()
                    ref_op = m.group(2).strip()
                elif len(vals) >= 2:
                    raw_op = vals[0].strip()
                    ref_op = vals[1].strip()
            break

    if not ref_op:
        # Fallback regex across full text
        rm = re.search(r"Referencia\s+Operaci[oó]n[\s\S]{0,120}?([0-9]{5,}/[0-9]+)", text, flags=re.IGNORECASE)
        if rm:
            ref_op = rm.group(1).strip()
    if not raw_op:
        om = re.search(r"(SUSCRIPCI[OÓ]N[^\n\t]*|REEMBOLSO[^\n\t]*|TRASPASO[^\n\t]*)", text, flags=re.IGNORECASE)
        if om:
            raw_op = re.sub(r"\s+[0-9]{5,}/[0-9]+.*$", "", om.group(1)).strip()

    if not ref_op:
        raise ValueError("No se encontró la Referencia de Operación en el correo de MyInvestor")
    if not raw_op:
        raise ValueError("No se encontró el tipo de Operación en el correo de MyInvestor")

    tx_type, needs_transfer_pair = _classify_operation(raw_op)

    # 4. Fecha Operación & Fecha Valor
    trade_d: date | None = None
    value_d: date | None = None
    for idx, line in enumerate(non_empty):
        norm = _strip_accents(line).lower()
        if "fecha operacion" in norm and "fecha valor" in norm:
            vals = _next_non_empty_lines(non_empty, idx, count=2)
            joined = " ".join(vals)
            dates = re.findall(r"\d{2}/\d{2}/\d{4}", joined)
            if len(dates) >= 1:
                trade_d = _parse_ddmmyyyy(dates[0])
            if len(dates) >= 2:
                value_d = _parse_ddmmyyyy(dates[1])
            break

    if not trade_d:
        raise ValueError("No se encontró la Fecha de Operación en el correo de MyInvestor")
    trade_dt = datetime(trade_d.year, trade_d.month, trade_d.day, 12, 0, tzinfo=timezone.utc)

    # 5. Número de títulos/Participaciones, Precio Bruto, Importe Bruto
    quantity: Decimal | None = None
    unit_price: Decimal | None = None
    gross_amount: Decimal | None = None
    currency = "EUR"

    for idx, line in enumerate(non_empty):
        norm = _strip_accents(line).lower()
        if ("participaciones" in norm or "titulos" in norm) and "precio bruto" in norm:
            vals = _next_non_empty_lines(non_empty, idx, count=3)
            joined = " ".join(vals)
            # Match: "48.20 12.4514 EUR 600.15 EUR"
            m = re.search(
                r"([0-9][0-9.,]*)\s+([0-9][0-9.,]*)\s*([A-Z]{3})\s+([0-9][0-9.,]*)\s*([A-Z]{3})",
                joined,
            )
            if m:
                quantity = parse_decimal_flexible(m.group(1))
                unit_price = parse_decimal_flexible(m.group(2))
                currency = m.group(3).upper()
                gross_amount = parse_decimal_flexible(m.group(4))
            break

    if quantity is None or unit_price is None or gross_amount is None:
        raise ValueError("No se pudieron extraer participaciones, precio bruto e importe bruto de MyInvestor")

    # 6. Comisiones, Gastos, Tasas e Impuestos + Spread
    fees_total = Decimal("0")
    for idx, line in enumerate(non_empty):
        norm = _strip_accents(line).lower()
        if "comisiones" in norm and "gastos" in norm:
            vals = _next_non_empty_lines(non_empty, idx, count=2)
            nums = re.findall(r"([0-9][0-9.,]*)\s*[A-Z]{3}", " ".join(vals[:1]))
            for n in nums[:3]:
                d = parse_decimal_flexible(n)
                if d is not None:
                    fees_total += d
        elif "spread aplicado cambio divisa" in norm:
            vals = _next_non_empty_lines(non_empty, idx, count=1)
            if vals:
                sm = re.search(r"([0-9][0-9.,]*)", vals[0])
                if sm:
                    d = parse_decimal_flexible(sm.group(1))
                    if d is not None:
                        fees_total += d

    # 7. Retención Origen, Retención Destino, Importe Efectivo Neto, Tipo de Cambio
    tax_withheld = Decimal("0")
    net_amount_eur = gross_amount
    fx_rate = Decimal("1")

    for idx, line in enumerate(non_empty):
        norm = _strip_accents(line).lower()
        if "importe efectivo neto" in norm:
            vals = _next_non_empty_lines(non_empty, idx, count=2)
            nums = re.findall(r"([0-9][0-9.,]*)\s*[A-Z]{3}", " ".join(vals[:1]))
            if len(nums) >= 4:
                r_orig = parse_decimal_flexible(nums[0]) or Decimal("0")
                r_dest = parse_decimal_flexible(nums[1]) or Decimal("0")
                net_val = parse_decimal_flexible(nums[2])
                fx_val = parse_decimal_flexible(nums[3])
                tax_withheld = r_orig + r_dest
                if net_val is not None:
                    net_amount_eur = net_val
                if fx_val is not None and fx_val > 0:
                    fx_rate = fx_val
            elif len(nums) >= 1:
                net_val = parse_decimal_flexible(nums[-1])
                if net_val is not None:
                    net_amount_eur = net_val
            break

    return MyInvestorParsed(
        external_id=f"myinvestor:{ref_op}",
        isin=isin,
        asset_name=asset_name,
        raw_operation=raw_op,
        tx_type=tx_type,
        needs_transfer_pair=needs_transfer_pair,
        trade_date=trade_dt,
        value_date=value_d,
        quantity=quantity,
        unit_price=unit_price,
        gross_amount=gross_amount,
        fees=fees_total,
        tax_withheld=tax_withheld,
        net_amount_eur=net_amount_eur,
        currency=currency,
        fx_rate_to_eur=fx_rate,
    )


@dataclass
class MyInvestorTransferParsed:
    transfer_ref: str
    leg: str  # "in" (SUSCR.POR TRASPASO) | "out" (REEMB.POR TRASPASO)
    raw_operation: str
    source_isin: str
    source_name: str
    dest_isin: str
    dest_name: str
    trade_date: datetime
    value_date: date | None
    quantity: Decimal
    unit_price: Decimal
    gross_amount: Decimal
    fees: Decimal
    net_amount_eur: Decimal
    currency: str


def is_myinvestor_transfer_email(subject: str, body_text: str, body_html: str) -> bool:
    text = html_to_clean_text(body_text, body_html)
    norm_s = _strip_accents(subject or "").lower()
    norm_b = _strip_accents(text).lower()
    return (
        "orden de traspaso de iic" in norm_s
        or "orden de traspaso de iic" in norm_b
        or ("referencia traspaso" in norm_b and "fondo reembolsado" in norm_b)
    )


def _extract_name_before_isin(raw_text: str, isin_start: int, fallback: str) -> str:
    prefix = raw_text[:isin_start]
    # Look at the last non-empty line right before 'Código ISIN:'
    lines = [l for l in prefix.split("\n") if l.strip()]
    if not lines:
        return fallback
    last_line = lines[-1]
    # In 2-column MyInvestor table text, right column name follows tabs after left column text
    parts = [p.strip() for p in last_line.split("\t") if p.strip()]
    candidate = parts[-1] if parts else last_line.strip()
    candidate = re.sub(r"^Entidad\s+Comercializadora\s*:.*$", "", candidate, flags=re.IGNORECASE).strip()
    candidate = candidate.rstrip(" -–—").strip()
    if not candidate or "VALOR" in candidate.upper() or "FONDO" in candidate.upper():
        return fallback
    return candidate


def parse_myinvestor_transfer_email(body_text: str, body_html: str) -> MyInvestorTransferParsed:
    """Parses MyInvestor 'EJECUCION DE UNA ORDEN DE TRASPASO DE IIC' email body."""
    raw_text = html_to_clean_text(body_text, body_html)
    lines = [re.sub(r"[ \t]+", " ", l).strip() for l in raw_text.split("\n")]
    non_empty = [l for l in lines if l]

    # 1. Referencia Traspaso
    transfer_ref = ""
    for idx, line in enumerate(non_empty):
        if "referencia traspaso" in _strip_accents(line).lower():
            vals = _next_non_empty_lines(non_empty, idx, count=1)
            if vals:
                m = re.search(r"([0-9A-Za-z/\-]{6,})", vals[0])
                if m:
                    transfer_ref = m.group(1).strip()
            break
    if not transfer_ref:
        raise ValueError("No se encontró la Referencia Traspaso en el correo de MyInvestor")

    # 2. Source & Destination ISINs (1st = Fondo Reembolsado, 2nd = Fondo Suscrito)
    isin_matches = list(re.finditer(r"C[oó]digo\s+ISIN\s*:\s*([A-Z]{2}[A-Z0-9]{10})", raw_text, flags=re.IGNORECASE))
    if len(isin_matches) < 2:
        raise ValueError("Se esperaban 2 códigos ISIN (fondo reembolsado y fondo suscrito) en el traspaso")

    source_isin = isin_matches[0].group(1).upper()
    dest_isin = isin_matches[1].group(1).upper()
    source_name = _extract_name_before_isin(raw_text, isin_matches[0].start(), f"Fondo {source_isin}")
    dest_name = _extract_name_before_isin(raw_text, isin_matches[1].start(), f"Fondo {dest_isin}")

    # 3. Operación (SUSCR.POR TRASPASO vs REEMB.POR TRASPASO)
    raw_op = ""
    for idx, line in enumerate(non_empty):
        if _strip_accents(line).lower() == "operacion":
            vals = _next_non_empty_lines(non_empty, idx, count=1)
            if vals:
                raw_op = vals[0].strip()
            break
    if not raw_op:
        om = re.search(r"((?:SUSCR|REEMB)[^\n\t]*TRASPASO[^\n\t]*)", raw_text, flags=re.IGNORECASE)
        if om:
            raw_op = om.group(1).strip()
    if not raw_op:
        raise ValueError("No se encontró el tipo de operación en el traspaso de MyInvestor")

    norm_op = _strip_accents(raw_op).upper()
    leg = "out" if ("REEMB" in norm_op or "SALIDA" in norm_op) else "in"

    # 4. Fecha Operación & Fecha Valor
    trade_d: date | None = None
    value_d: date | None = None
    for idx, line in enumerate(non_empty):
        norm = _strip_accents(line).lower()
        if "fecha operacion" in norm and "fecha valor" in norm:
            vals = _next_non_empty_lines(non_empty, idx, count=2)
            dates = re.findall(r"\d{2}/\d{2}/\d{4}", " ".join(vals))
            if len(dates) >= 1:
                trade_d = _parse_ddmmyyyy(dates[0])
            if len(dates) >= 2:
                value_d = _parse_ddmmyyyy(dates[1])
            break
    if not trade_d:
        raise ValueError("No se encontró la Fecha de Operación en el traspaso de MyInvestor")
    trade_dt = datetime(trade_d.year, trade_d.month, trade_d.day, 12, 0, tzinfo=timezone.utc)

    # 5. Número de Participaciones, Valor Liquidativo, Importe Bruto
    quantity: Decimal | None = None
    unit_price: Decimal | None = None
    gross_amount: Decimal | None = None
    currency = "EUR"
    for idx, line in enumerate(non_empty):
        norm = _strip_accents(line).lower()
        if "participaciones" in norm and ("valor liquidativo" in norm or "precio" in norm):
            vals = _next_non_empty_lines(non_empty, idx, count=2)
            joined = " ".join(vals)
            m = re.search(
                r"([0-9][0-9.,]*)\s+([0-9][0-9.,]*)\s*([A-Z]{3})\s+([0-9][0-9.,]*)\s*([A-Z]{3})",
                joined,
            )
            if m:
                quantity = parse_decimal_flexible(m.group(1))
                unit_price = parse_decimal_flexible(m.group(2))
                currency = m.group(3).upper()
                gross_amount = parse_decimal_flexible(m.group(4))
            break
    if quantity is None or unit_price is None or gross_amount is None:
        raise ValueError("No se pudieron extraer participaciones, valor liquidativo e importe del traspaso")

    # 6. Comisiones, Gastos, Importe Neto
    fees_total = Decimal("0")
    net_amount_eur = gross_amount
    for idx, line in enumerate(non_empty):
        norm = _strip_accents(line).lower()
        if "comisiones" in norm and "gastos" in norm and "importe neto" in norm:
            vals = _next_non_empty_lines(non_empty, idx, count=1)
            if vals:
                nums = re.findall(r"([0-9][0-9.,]*)\s*[A-Z]{3}", vals[0])
                if len(nums) >= 3:
                    c1 = parse_decimal_flexible(nums[0]) or Decimal("0")
                    c2 = parse_decimal_flexible(nums[1]) or Decimal("0")
                    n3 = parse_decimal_flexible(nums[2])
                    fees_total = c1 + c2
                    if n3 is not None:
                        net_amount_eur = n3
            break

    return MyInvestorTransferParsed(
        transfer_ref=transfer_ref,
        leg=leg,
        raw_operation=raw_op,
        source_isin=source_isin,
        source_name=source_name,
        dest_isin=dest_isin,
        dest_name=dest_name,
        trade_date=trade_dt,
        value_date=value_d,
        quantity=quantity,
        unit_price=unit_price,
        gross_amount=gross_amount,
        fees=fees_total,
        net_amount_eur=net_amount_eur,
        currency=currency,
    )
