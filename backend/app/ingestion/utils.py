from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import email.utils
import re
import unicodedata

from bs4 import BeautifulSoup

ZERO_WIDTH_RE = re.compile(r"[\u200b\u200c\u200d\ufeff\u00ad]")

SPANISH_MONTHS = {
    "ene": 1, "feb": 2, "mar": 3, "abr": 4, "may": 5, "jun": 6,
    "jul": 7, "ago": 8, "sep": 9, "sept": 9, "oct": 10, "nov": 11, "dic": 12,
}


def strip_zero_width(text: str) -> str:
    return ZERO_WIDTH_RE.sub("", text or "")


def html_to_clean_text(body_text: str, body_html: str) -> str:
    """Prefers body_text when rich enough; otherwise extracts structured text from HTML."""
    raw = strip_zero_width(body_text or "").strip()
    if not raw and body_html:
        soup = BeautifulSoup(strip_zero_width(body_html), "html.parser")
        for tag in soup(["script", "style"]):
            tag.decompose()
        # Preserve table row breaks nicely
        for tr in soup.find_all("tr"):
            tr.append("\n")
        for td in soup.find_all(["td", "th"]):
            td.append("\t")
        raw = soup.get_text()
    # Normalize non-breaking spaces and line endings
    raw = raw.replace("\xa0", " ").replace("\r\n", "\n").replace("\r", "\n")
    return raw


def parse_decimal_flexible(raw: str) -> Decimal | None:
    """Parses numbers in either dot-decimal (48.20, 1,234.56) or Spanish comma-decimal (1.234,56)."""
    if not raw:
        return None
    cleaned = re.sub(r"[^0-9.,\-]", "", raw.strip())
    if not cleaned:
        return None

    if "." in cleaned and "," in cleaned:
        if cleaned.rfind(",") > cleaned.rfind("."):
            # 1.234,56 -> 1234.56
            cleaned = cleaned.replace(".", "").replace(",", ".")
        else:
            # 1,234.56 -> 1234.56
            cleaned = cleaned.replace(",", "")
    elif "," in cleaned:
        # Check if comma is thousands separator (e.g. 1,234) vs decimal (48,20)
        if re.fullmatch(r"-?\d{1,3}(,\d{3})+", cleaned):
            cleaned = cleaned.replace(",", "")
        else:
            cleaned = cleaned.replace(",", ".")

    try:
        return Decimal(cleaned)
    except InvalidOperation:
        return None


def extract_forwarded_original_date(text: str) -> datetime | None:
    """Extracts the original Date/Fecha header from a Gmail/Outlook forwarded message block."""
    if not text:
        return None

    # Standard RFC2822 Date header inside forwarded block: "Date: Wed, 2 Dec 2026 14:30:00 +0100"
    for m in re.finditer(r"(?:^|\n)\s*(?:Date|Fecha)\s*:\s*([^\n]+)", text, flags=re.IGNORECASE):
        raw_val = m.group(1).strip()
        try:
            dt = email.utils.parsedate_to_datetime(raw_val)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc)
        except Exception:
            pass

        # Gmail Spanish forwarded format: "mié, 2 dic 2026 a las 14:30" or "2 dic 2026, 14:30"
        norm = unicodedata.normalize("NFKD", raw_val).encode("ascii", "ignore").decode("ascii").lower()
        sm = re.search(
            r"(\d{1,2})\s+(?:de\s+)?([a-z]{3,4})\.?\s+(?:de\s+)?(\d{4})(?:.*?(?:a las|,)\s*(\d{1,2}):(\d{2}))?",
            norm,
        )
        if sm:
            day = int(sm.group(1))
            mon = SPANISH_MONTHS.get(sm.group(2)[:4]) or SPANISH_MONTHS.get(sm.group(2)[:3])
            year = int(sm.group(3))
            hour = int(sm.group(4)) if sm.group(4) else 12
            minute = int(sm.group(5)) if sm.group(5) else 0
            if mon:
                try:
                    return datetime(year, mon, day, hour, minute, tzinfo=timezone.utc)
                except ValueError:
                    pass

        # Numeric DD/MM/YYYY HH:MM
        nm = re.search(r"(\d{1,2})/(\d{1,2})/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?", norm)
        if nm:
            day, mon, year = int(nm.group(1)), int(nm.group(2)), int(nm.group(3))
            hour = int(nm.group(4)) if nm.group(4) else 12
            minute = int(nm.group(5)) if nm.group(5) else 0
            try:
                return datetime(year, mon, day, hour, minute, tzinfo=timezone.utc)
            except ValueError:
                pass

    return None


def detect_platform(sender: str, subject: str, clean_text: str) -> str | None:
    """Detects broker platform from subject + body content so forwarded emails work seamlessly."""
    subj = strip_zero_width(subject or "").lower()
    body = strip_zero_width(clean_text or "").lower()
    snd = (sender or "").lower()

    if (
        "confirmación de operación de valores" in subj
        or "confirmacion de operacion de valores" in subj
        or "confirmación de operación de valores" in body
        or "confirmacion de operacion de valores" in body
        or "orden de traspaso de iic" in subj
        or "orden de traspaso de iic" in body
        or "referencia traspaso" in body
        or "myinvestor.es" in snd
        or ("código isin:" in body and "referencia operación" in body)
        or ("codigo isin:" in body and "referencia operacion" in body)
    ):
        return "myinvestor"

    if (
        "cro sell request confirmed" in subj
        or ("you have sold" in body and "crypto.com" in body)
        or ("crypto.com" in snd and "you have sold" in body)
    ):
        return "cryptocom"

    return None
