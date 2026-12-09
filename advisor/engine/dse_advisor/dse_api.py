"""Client for the public JSON endpoints used by the DSE website (www.dse.com.bd).

Endpoints (discovered from the site's own front-end):
  /api/live/snapshot                         -> market summary + every instrument's quote for the session
  /api/live/data-archive/day-end?from&to&inst&page -> daily OHLCV (last ~2 years)
  /api/live/data-archive/instruments         -> list of trading codes
  /api/live/index-history?code=DSEX&range=1Y -> index closes
  /company/<CODE>                            -> page with embedded JSON (EPS, NAV, P/E, dividends, multi-year financials, shareholding)
"""
import json
import re
import time
from datetime import date, datetime, timedelta

import requests

from .config import DSE_BASE, REQUEST_PAUSE_SEC, USER_AGENT

_session = requests.Session()
_session.headers.update({"User-Agent": USER_AGENT, "Accept": "application/json, text/html;q=0.9"})

SNAPSHOT_COLS = ["code", "ltp", "ycp", "open", "high", "low", "close", "volume", "value", "trades",
                 "percent", "category", "board", "sector", "assetType"]


class DSEError(RuntimeError):
    pass


def _get(path, params=None, timeout=40, retries=3, as_json=True):
    url = path if path.startswith("http") else DSE_BASE + path
    last = None
    for attempt in range(retries):
        try:
            r = _session.get(url, params=params, timeout=timeout)
            if r.status_code == 200:
                return r.json() if as_json else r.text
            last = DSEError(f"{url} -> HTTP {r.status_code}")
        except requests.RequestException as e:
            last = e
        time.sleep(1.5 * (attempt + 1))
    raise DSEError(str(last))


def snapshot():
    """Returns (market_dict, list_of_quote_dicts, session_dict)."""
    d = _get("/api/live/snapshot")
    market = d.get("market") or {}
    prices = d.get("prices") or {}
    cols = prices.get("cols") or SNAPSHOT_COLS
    if len(cols) < 5:
        cols = SNAPSHOT_COLS
    rows = [dict(zip(cols, r)) for r in prices.get("rows", [])]
    return market, rows, prices.get("session") or market.get("session") or {}


def instruments():
    return _get("/api/live/data-archive/instruments").get("instruments", [])


def day_end(start, end, inst=None):
    """Daily OHLCV rows between start and end (YYYY-MM-DD). Paginates automatically."""
    out, page = [], 1
    while True:
        params = {"from": start, "to": end, "page": page}
        if inst:
            params["inst"] = inst
        d = _get("/api/live/data-archive/day-end", params)
        rows = d.get("rows", [])
        out.extend(rows)
        total, size = d.get("total", 0), d.get("pageSize", 500) or 500
        if page * size >= total or not rows:
            break
        page += 1
        time.sleep(REQUEST_PAUSE_SEC)
    return out


def normalize_day_end(r):
    return {
        "code": r.get("tradingCode"), "date": r.get("date"),
        "open": _f(r.get("openp")), "high": _f(r.get("high")), "low": _f(r.get("low")),
        "close": _f(r.get("closep")), "ltp": _f(r.get("ltp")), "ycp": _f(r.get("ycp")),
        "volume": _f(r.get("volume")), "value_mn": _f(r.get("value")), "trades": _f(r.get("trade")),
    }


def normalize_snapshot_row(r, session_date):
    close = _f(r.get("close")) or _f(r.get("ltp"))
    return {
        "code": r.get("code"), "date": session_date,
        "open": _f(r.get("open")), "high": _f(r.get("high")), "low": _f(r.get("low")),
        "close": close, "ltp": _f(r.get("ltp")), "ycp": _f(r.get("ycp")),
        "volume": _f(r.get("volume")), "value_mn": _f(r.get("value")), "trades": _f(r.get("trades")),
    }


def index_history(code="DSEX", rng="1Y"):
    d = _get("/api/live/index-history", {"code": code, "range": rng})
    pts = []
    for p in d.get("points", []):
        try:
            dt = datetime.strptime(p["t"], "%d %b '%y").date().isoformat()
        except (ValueError, KeyError):
            continue
        pts.append((dt, _f(p.get("value"))))
    return pts


_PUSH_RE = re.compile(r'self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)')
_dec = json.JSONDecoder()


def _grab(txt, key):
    i = txt.find('"%s":' % key)
    if i < 0:
        return None
    try:
        return _dec.raw_decode(txt, i + len(key) + 3)[0]
    except ValueError:
        return None


def company(code):
    """Scrapes the company page and returns the embedded data as a dict."""
    html = _get(f"/company/{requests.utils.quote(code, safe='')}", as_json=False)
    parts = _PUSH_RE.findall(html)
    txt = "".join(json.loads(p) for p in parts) if parts else html.replace('\\"', '"')
    c = _grab(txt, "company")
    if not isinstance(c, dict) or not c.get("code"):
        raise DSEError(f"company data not found for {code}")
    pe_trend = _grab(txt, "peTrend")
    if isinstance(pe_trend, list):
        c["peTrend"] = pe_trend
    return c


def _f(v):
    try:
        if v is None or v == "":
            return None
        return float(v)
    except (TypeError, ValueError):
        return None


def two_years_ago():
    return (date.today() - timedelta(days=730)).isoformat()
