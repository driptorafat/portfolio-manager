"""Download and refresh market data into the local SQLite cache.

First run (backfill) pulls ~2 years of daily data for every instrument (a few minutes).
Daily runs only fetch the latest sessions, so history keeps growing beyond 2 years over time.
"""
import time
from datetime import date, timedelta

from . import db, dse_api
from .config import REQUEST_PAUSE_SEC


def log_default(msg):
    print(msg, flush=True)


def sync_snapshot(log=log_default):
    market, rows, sess = dse_api.snapshot()
    session_date = sess.get("sessionDate") or sess.get("date") or date.today().isoformat()
    inst = []
    for r in rows:
        inst.append({"code": r.get("code"), "name": None, "sector": r.get("sector"), "category": r.get("category"),
                     "board": r.get("board"), "asset_type": r.get("assetType"), "updated_at": db.now()})
    if inst:
        # keep names already known
        known = db.load_instruments().set_index("code")["name"].to_dict() if inst else {}
        for i in inst:
            i["name"] = known.get(i["code"])
        db.upsert_instruments(inst)
    traded = [dse_api.normalize_snapshot_row(r, session_date) for r in rows if (r.get("volume") or 0) > 0]
    n = db.upsert_prices(traded)
    db.save_scan(session_date, "market", market)
    log(f"Snapshot {session_date}: {len(rows)} instruments, {n} traded rows saved")
    return market, session_date


def sync_index(log=log_default):
    for code in ("DSEX", "DS30", "DSES"):
        try:
            pts = dse_api.index_history(code, "1Y")
            db.upsert_index(code, pts)
            log(f"Index {code}: {len(pts)} points")
        except dse_api.DSEError as e:
            log(f"Index {code} failed: {e}")


def sync_recent(days=10, log=log_default):
    """Fetches day-end rows for ALL instruments for the last `days` calendar days (catches gaps)."""
    end = date.today().isoformat()
    start = (date.today() - timedelta(days=days)).isoformat()
    rows = dse_api.day_end(start, end)
    n = db.upsert_prices(dse_api.normalize_day_end(r) for r in rows if r.get("tradingCode"))
    log(f"Day-end {start}..{end}: {n} rows")
    return n


def backfill(codes=None, min_rows=200, progress=None, log=log_default):
    """Pulls ~2 years per instrument for codes with less than `min_rows` stored rows."""
    if codes is None:
        codes = dse_api.instruments()
    counts = db.price_counts()
    todo = [c for c in codes if counts.get(c, 0) < min_rows]
    start = dse_api.two_years_ago()
    end = date.today().isoformat()
    for i, code in enumerate(todo, 1):
        try:
            rows = dse_api.day_end(start, end, inst=code)
            db.upsert_prices(dse_api.normalize_day_end(r) for r in rows)
        except dse_api.DSEError as e:
            log(f"{code}: {e}")
        if progress:
            progress(i, len(todo), code)
        elif i % 25 == 0:
            log(f"backfill {i}/{len(todo)}")
        time.sleep(REQUEST_PAUSE_SEC)
    return len(todo)


def sync_companies(codes=None, max_age_days=7, progress=None, log=log_default):
    """Refreshes company fundamentals (EPS, NAV, P/E, dividends, multi-year financials)."""
    from datetime import datetime
    existing = db.load_all_companies()
    if codes is None:
        inst = db.load_instruments()
        if inst.empty:
            codes = dse_api.instruments()
        else:
            # equities only — skip bonds / debt board
            inst = inst[(inst["asset_type"].fillna("") != "BOND") & (inst["board"].fillna("") != "DEBT")]
            codes = inst["code"].tolist()
    todo = []
    for c in codes:
        e = existing.get(c)
        if not e:
            todo.append(c)
            continue
        try:
            age = (datetime.now() - datetime.fromisoformat(e["_fetched_at"])).days
        except Exception:
            age = 999
        if age >= max_age_days:
            todo.append(c)
    names = []
    for i, code in enumerate(todo, 1):
        try:
            c = dse_api.company(code)
            db.save_company(code, c)
            names.append({"code": code, "name": c.get("name"), "sector": c.get("sector"),
                          "category": c.get("category"), "board": c.get("board"),
                          "asset_type": c.get("instrumentType"), "updated_at": db.now()})
        except Exception as e:  # noqa: BLE001 — one bad page must not stop the run
            log(f"company {code}: {e}")
        if progress:
            progress(i, len(todo), code)
        elif i % 25 == 0:
            log(f"companies {i}/{len(todo)}")
        time.sleep(REQUEST_PAUSE_SEC)
    if names:
        db.upsert_instruments(names)
    return len(todo)


def daily_update(full=False, log=log_default):
    """What the scheduled job runs after market close."""
    db.init()
    sync_snapshot(log=log)
    sync_recent(days=10, log=log)
    sync_index(log=log)
    backfill(log=log)
    sync_companies(max_age_days=0 if full else 7, log=log)
