from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import logging
import re

import httpx
from bs4 import BeautifulSoup

logger = logging.getLogger(__name__)

DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
}

COINGECKO_ID_MAP = {
    "BTC": "bitcoin",
    "ETH": "ethereum",
    "CRO": "crypto-com-chain",
    "SOL": "solana",
    "USDT": "tether",
    "USDC": "usd-coin",
}


def _to_decimal(val: str | float | int | Decimal | None) -> Decimal | None:
    if val is None:
        return None
    try:
        return Decimal(str(val))
    except Exception:
        return None


async def fetch_fx_rate_to_eur(currency: str, client: httpx.AsyncClient) -> Decimal | None:
    ccy = (currency or "EUR").upper().strip()
    if ccy == "EUR":
        return Decimal("1")

    # Yahoo Finance pair: e.g. USDEUR=X gives EUR per 1 USD
    pair = f"{ccy}EUR=X"
    try:
        resp = await client.get(
            f"https://query1.finance.yahoo.com/v8/finance/chart/{pair}",
            params={"interval": "1d", "range": "5d"},
            headers=DEFAULT_HEADERS,
            timeout=10.0,
        )
        if resp.status_code == 200:
            data = resp.json()
            meta = data["chart"]["result"][0]["meta"]
            price = _to_decimal(meta.get("regularMarketPrice"))
            if price and price > 0:
                return price
    except Exception as exc:
        logger.warning("FX fetch failed for %s: %s", pair, exc)

    # Fallback via Frankfurter ECB API
    try:
        resp = await client.get(
            "https://api.frankfurter.app/latest",
            params={"from": ccy, "to": "EUR"},
            timeout=10.0,
        )
        if resp.status_code == 200:
            rate = _to_decimal(resp.json().get("rates", {}).get("EUR"))
            if rate and rate > 0:
                return rate
    except Exception as exc:
        logger.warning("Frankfurter FX fallback failed for %s: %s", ccy, exc)

    return None


async def fetch_crypto_price_eur(symbol: str, provider: str, client: httpx.AsyncClient) -> tuple[Decimal, Decimal, Decimal] | None:
    """Returns (price_eur, price_native, fx_rate) for a crypto symbol (e.g. BTC)."""
    sym = (symbol or "BTC").upper().strip()

    # 1. Binance spot EUR pair (fast, high rate limit)
    if provider in ("binance", "coingecko"):
        try:
            pair = sym if sym.endswith("EUR") else f"{sym}EUR"
            resp = await client.get(
                "https://data-api.binance.vision/api/v3/ticker/price",
                params={"symbol": pair},
                timeout=8.0,
            )
            if resp.status_code == 200:
                price = _to_decimal(resp.json().get("price"))
                if price and price > 0:
                    return (price, price, Decimal("1"))
        except Exception as exc:
            logger.debug("Binance spot fetch failed for %s: %s", sym, exc)

    # 2. CoinGecko fallback
    cg_id = COINGECKO_ID_MAP.get(sym, sym.lower())
    try:
        resp = await client.get(
            "https://api.coingecko.com/api/v3/simple/price",
            params={"ids": cg_id, "vs_currencies": "eur"},
            timeout=10.0,
        )
        if resp.status_code == 200:
            price = _to_decimal(resp.json().get(cg_id, {}).get("eur"))
            if price and price > 0:
                return (price, price, Decimal("1"))
    except Exception as exc:
        logger.warning("CoinGecko spot fetch failed for %s: %s", cg_id, exc)

    return None


async def fetch_crypto_historical_eur_on_date(symbol: str, target_date: date, client: httpx.AsyncClient) -> Decimal | None:
    """Fetches historical EUR close price for a crypto asset on a specific date (for Crypto.com fiscal ref)."""
    sym = (symbol or "BTC").upper().strip()
    pair = sym if sym.endswith("EUR") else f"{sym}EUR"
    start_dt = datetime(target_date.year, target_date.month, target_date.day, tzinfo=timezone.utc)
    start_ms = int(start_dt.timestamp() * 1000)
    end_ms = int((start_dt + timedelta(days=1)).timestamp() * 1000)

    try:
        resp = await client.get(
            "https://data-api.binance.vision/api/v3/klines",
            params={"symbol": pair, "interval": "1d", "startTime": start_ms, "endTime": end_ms, "limit": 1},
            timeout=10.0,
        )
        if resp.status_code == 200:
            rows = resp.json()
            if rows and len(rows[0]) >= 5:
                close_price = _to_decimal(rows[0][4])
                if close_price and close_price > 0:
                    return close_price
    except Exception as exc:
        logger.debug("Binance historical kline failed for %s on %s: %s", pair, target_date, exc)

    # CoinGecko history fallback (dd-mm-yyyy)
    cg_id = COINGECKO_ID_MAP.get(sym, sym.lower())
    try:
        resp = await client.get(
            f"https://api.coingecko.com/api/v3/coins/{cg_id}/history",
            params={"date": target_date.strftime("%d-%m-%Y"), "localization": "false"},
            timeout=12.0,
        )
        if resp.status_code == 200:
            price = _to_decimal(resp.json().get("market_data", {}).get("current_price", {}).get("eur"))
            if price and price > 0:
                return price
    except Exception as exc:
        logger.warning("CoinGecko history fallback failed for %s on %s: %s", cg_id, target_date, exc)

    return None


async def fetch_yahoo_price_eur(
    symbol: str,
    quote_currency: str,
    client: httpx.AsyncClient,
) -> tuple[Decimal, Decimal, Decimal] | None:
    """Fetches stock/ETF price via Yahoo Finance v8 chart API and converts to EUR if needed."""
    try:
        resp = await client.get(
            f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}",
            params={"interval": "1d", "range": "5d"},
            headers=DEFAULT_HEADERS,
            timeout=10.0,
        )
        if resp.status_code != 200:
            return None
        data = resp.json()
        result = data["chart"]["result"][0]
        meta = result["meta"]
        native_price = _to_decimal(meta.get("regularMarketPrice") or meta.get("chartPreviousClose"))
        if not native_price or native_price <= 0:
            return None

        detected_ccy = (meta.get("currency") or quote_currency or "EUR").upper()
        fx = await fetch_fx_rate_to_eur(detected_ccy, client)
        if not fx:
            return None
        return (native_price * fx, native_price, fx)
    except Exception as exc:
        logger.warning("Yahoo spot fetch failed for %s: %s", symbol, exc)
        return None


async def fetch_fund_nav_eur(
    isin: str | None,
    quote_symbol: str | None,
    client: httpx.AsyncClient,
) -> tuple[Decimal, Decimal, Decimal] | None:
    """Fetches daily mutual fund NAV by ISIN using Financial Times Markets page, with Yahoo fallback."""
    code = (isin or quote_symbol or "").strip().upper()
    if not code:
        return None

    # 1. Financial Times tearsheet (supports ISIN:EUR directly)
    for suffix in (f"{code}:EUR", code):
        try:
            resp = await client.get(
                "https://markets.ft.com/data/funds/tearsheet/summary",
                params={"s": suffix},
                headers=DEFAULT_HEADERS,
                timeout=12.0,
            )
            if resp.status_code == 200 and "mod-ui-data-list__value" in resp.text:
                soup = BeautifulSoup(resp.text, "html.parser")
                val_el = soup.select_one("span.mod-ui-data-list__value")
                if val_el:
                    raw = val_el.get_text(strip=True).replace(",", "")
                    m = re.search(r"([0-9]+(?:\.[0-9]+)?)", raw)
                    if m:
                        price = _to_decimal(m.group(1))
                        if price and price > 0:
                            return (price, price, Decimal("1"))
        except Exception as exc:
            logger.debug("FT NAV fetch failed for %s: %s", suffix, exc)

    # 2. Yahoo Finance fallback if quote_symbol or ISIN works on Yahoo
    if quote_symbol:
        res = await fetch_yahoo_price_eur(quote_symbol, "EUR", client)
        if res:
            return res

    return None


async def resolve_yahoo_symbol_for_isin(isin: str, client: httpx.AsyncClient) -> str | None:
    """Resolves a mutual fund / ETF ISIN to its Yahoo Finance chart symbol (e.g. IE000ZYRH0Q7 -> 0P0001XF40.F)."""
    code = (isin or "").strip().upper()
    if not code:
        return None
    try:
        resp = await client.get(
            "https://query1.finance.yahoo.com/v1/finance/search",
            params={"q": code},
            headers=DEFAULT_HEADERS,
            timeout=10.0,
        )
        if resp.status_code != 200:
            return None
        quotes = resp.json().get("quotes") or []
        if not quotes:
            return None
        # Prefer European exchange suffixes (.F, .DE, .EU, .MI, .AS, .MC, .PA) or MUTUALFUND
        for q in quotes:
            sym = q.get("symbol") or ""
            if any(sym.endswith(suf) for suf in (".F", ".DE", ".EU", ".MI", ".AS", ".MC", ".PA")):
                return sym
        for q in quotes:
            if q.get("quoteType") == "MUTUALFUND" and q.get("symbol"):
                return q["symbol"]
        return quotes[0].get("symbol")
    except Exception as exc:
        logger.debug("Yahoo ISIN resolve failed for %s: %s", code, exc)
        return None


async def fetch_daily_history_eur(
    asset_class: str,
    quote_provider: str,
    quote_symbol: str | None,
    quote_currency: str,
    start_date: date,
    end_date: date,
    client: httpx.AsyncClient,
    isin: str | None = None,
) -> list[tuple[date, Decimal]]:
    """Fetches daily historical close prices in EUR for chart reconstruction (crypto, stocks/ETFs, and ISIN funds)."""
    if start_date > end_date:
        return []

    if asset_class == "crypto":
        sym = (quote_symbol or "BTC").upper().strip()
        pair = sym if sym.endswith("EUR") else f"{sym}EUR"
        start_ms = int(datetime(start_date.year, start_date.month, start_date.day, tzinfo=timezone.utc).timestamp() * 1000)
        end_ms = int(datetime(end_date.year, end_date.month, end_date.day, 23, 59, 59, tzinfo=timezone.utc).timestamp() * 1000)
        try:
            resp = await client.get(
                "https://data-api.binance.vision/api/v3/klines",
                params={"symbol": pair, "interval": "1d", "startTime": start_ms, "endTime": end_ms, "limit": 1000},
                timeout=12.0,
            )
            if resp.status_code == 200:
                points: list[tuple[date, Decimal]] = []
                for row in resp.json():
                    d = datetime.fromtimestamp(row[0] / 1000.0, tz=timezone.utc).date()
                    c = _to_decimal(row[4])
                    if c and c > 0:
                        points.append((d, c))
                return points
        except Exception as exc:
            logger.warning("Binance daily history failed for %s: %s", pair, exc)
        return []

    # Resolve Yahoo Finance chart symbol for stocks, ETFs, and ISIN mutual funds
    yahoo_sym = quote_symbol
    if asset_class == "fund":
        # If quote_symbol is an ISIN (no dot suffix), resolve it to Yahoo's fund ticker (e.g. 0P0001XF40.F)
        if not yahoo_sym or "." not in yahoo_sym:
            resolved = await resolve_yahoo_symbol_for_isin(isin or quote_symbol or "", client)
            if resolved:
                yahoo_sym = resolved
    elif quote_provider != "yahoo":
        yahoo_sym = None

    if yahoo_sym:
        p1 = int(datetime(start_date.year, start_date.month, start_date.day, tzinfo=timezone.utc).timestamp())
        p2 = int((datetime(end_date.year, end_date.month, end_date.day, tzinfo=timezone.utc) + timedelta(days=1)).timestamp())
        try:
            resp = await client.get(
                f"https://query1.finance.yahoo.com/v8/finance/chart/{yahoo_sym}",
                params={"interval": "1d", "period1": p1, "period2": p2},
                headers=DEFAULT_HEADERS,
                timeout=12.0,
            )
            if resp.status_code != 200:
                return []
            res = resp.json()["chart"]["result"][0]
            meta = res["meta"]
            ccy = (meta.get("currency") or quote_currency or "EUR").upper()
            fx = await fetch_fx_rate_to_eur(ccy, client) or Decimal("1")
            timestamps = res.get("timestamp") or []
            closes = res.get("indicators", {}).get("quote", [{}])[0].get("close") or []
            points = []
            for ts, close in zip(timestamps, closes):
                if close is None:
                    continue
                c_dec = _to_decimal(close)
                if c_dec and c_dec > 0:
                    d = datetime.fromtimestamp(ts, tz=timezone.utc).date()
                    points.append((d, c_dec * fx))
            return points
        except Exception as exc:
            logger.warning("Yahoo daily history failed for %s: %s", yahoo_sym, exc)
            return []

    return []
