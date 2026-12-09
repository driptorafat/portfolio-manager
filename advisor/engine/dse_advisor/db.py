"""SQLite storage for prices, company fundamentals, uploaded financials, watchlists, portfolio and scans."""
import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

import pandas as pd

from .config import DB_PATH, DEFAULTS

SCHEMA = """
CREATE TABLE IF NOT EXISTS prices (
    code TEXT NOT NULL, date TEXT NOT NULL,
    open REAL, high REAL, low REAL, close REAL, ltp REAL, ycp REAL,
    volume REAL, value_mn REAL, trades REAL,
    PRIMARY KEY (code, date)
);
CREATE INDEX IF NOT EXISTS idx_prices_date ON prices(date);

CREATE TABLE IF NOT EXISTS index_history (
    code TEXT NOT NULL, date TEXT NOT NULL, value REAL, PRIMARY KEY (code, date)
);

CREATE TABLE IF NOT EXISTS instruments (
    code TEXT PRIMARY KEY, name TEXT, sector TEXT, category TEXT, board TEXT, asset_type TEXT, updated_at TEXT
);

CREATE TABLE IF NOT EXISTS companies (
    code TEXT PRIMARY KEY, data TEXT, fetched_at TEXT
);

CREATE TABLE IF NOT EXISTS financials (
    code TEXT NOT NULL, period TEXT NOT NULL, period_type TEXT NOT NULL DEFAULT 'annual',
    data TEXT NOT NULL, source TEXT, updated_at TEXT,
    PRIMARY KEY (code, period, period_type)
);

CREATE TABLE IF NOT EXISTS watchlists (
    name TEXT NOT NULL, code TEXT NOT NULL, kind TEXT, note TEXT, added_at TEXT,
    entry REAL, stop REAL, target REAL,
    PRIMARY KEY (name, code)
);

CREATE TABLE IF NOT EXISTS portfolio (
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, qty REAL NOT NULL, price REAL NOT NULL,
    side TEXT NOT NULL DEFAULT 'BUY', date TEXT, note TEXT
);

CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, kind TEXT NOT NULL, level REAL NOT NULL,
    note TEXT, active INTEGER DEFAULT 1, created_at TEXT, triggered_at TEXT
);

CREATE TABLE IF NOT EXISTS scans (
    scan_date TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT,
    PRIMARY KEY (scan_date, kind)
);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
"""


def connect():
    con = sqlite3.connect(DB_PATH, timeout=30)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")
    return con


@contextmanager
def session():
    con = connect()
    try:
        yield con
        con.commit()
    finally:
        con.close()


def init():
    with session() as con:
        con.executescript(SCHEMA)


def now():
    return datetime.now().isoformat(timespec="seconds")


# ---------- settings ----------
def get_settings():
    s = dict(DEFAULTS)
    with session() as con:
        for r in con.execute("SELECT key, value FROM settings"):
            try:
                s[r["key"]] = json.loads(r["value"])
            except Exception:
                s[r["key"]] = r["value"]
    return s


def save_settings(d):
    with session() as con:
        for k, v in d.items():
            con.execute("INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)", (k, json.dumps(v)))


# ---------- prices ----------
def upsert_prices(rows):
    """rows: iterable of dicts with code,date,open,high,low,close,ltp,ycp,volume,value_mn,trades"""
    rows = list(rows)
    if not rows:
        return 0
    with session() as con:
        con.executemany(
            """INSERT OR REPLACE INTO prices(code,date,open,high,low,close,ltp,ycp,volume,value_mn,trades)
               VALUES (:code,:date,:open,:high,:low,:close,:ltp,:ycp,:volume,:value_mn,:trades)""",
            rows,
        )
    return len(rows)


def load_prices(code, limit_days=None):
    q = "SELECT date, open, high, low, close, volume, value_mn, trades FROM prices WHERE code=? ORDER BY date"
    with session() as con:
        df = pd.read_sql_query(q, con, params=(code,))
    if df.empty:
        return df
    df["date"] = pd.to_datetime(df["date"])
    df = df.set_index("date")
    # DSE reports close=0 on days with no trade for some instruments; fall back to last value
    df = df.astype(float)
    df["close"] = df["close"].mask(df["close"] == 0).ffill()
    for c in ("open", "high", "low"):
        df[c] = df[c].mask(df[c] == 0).fillna(df["close"])
    if limit_days:
        df = df.iloc[-limit_days:]
    return df


def load_all_prices(min_date=None):
    q = "SELECT code, date, open, high, low, close, volume, value_mn FROM prices"
    params = ()
    if min_date:
        q += " WHERE date >= ?"
        params = (min_date,)
    with session() as con:
        df = pd.read_sql_query(q, con, params=params)
    df["date"] = pd.to_datetime(df["date"])
    return df


def last_price_date(code=None):
    with session() as con:
        if code:
            r = con.execute("SELECT MAX(date) d FROM prices WHERE code=?", (code,)).fetchone()
        else:
            r = con.execute("SELECT MAX(date) d FROM prices").fetchone()
    return r["d"] if r else None


def price_counts():
    with session() as con:
        return {r["code"]: r["n"] for r in con.execute("SELECT code, COUNT(*) n FROM prices GROUP BY code")}


def upsert_index(code, points):
    with session() as con:
        con.executemany("INSERT OR REPLACE INTO index_history(code,date,value) VALUES (?,?,?)",
                        [(code, d, v) for d, v in points])


def load_index(code="DSEX"):
    with session() as con:
        df = pd.read_sql_query("SELECT date, value FROM index_history WHERE code=? ORDER BY date", con, params=(code,))
    if not df.empty:
        df["date"] = pd.to_datetime(df["date"])
        df = df.set_index("date")
    return df


# ---------- instruments & companies ----------
def upsert_instruments(rows):
    with session() as con:
        con.executemany(
            """INSERT OR REPLACE INTO instruments(code,name,sector,category,board,asset_type,updated_at)
               VALUES (:code,:name,:sector,:category,:board,:asset_type,:updated_at)""",
            rows,
        )


def load_instruments():
    with session() as con:
        return pd.read_sql_query("SELECT * FROM instruments ORDER BY code", con)


def save_company(code, data):
    with session() as con:
        con.execute("INSERT OR REPLACE INTO companies(code,data,fetched_at) VALUES (?,?,?)",
                    (code, json.dumps(data, ensure_ascii=False), now()))


def load_company(code):
    with session() as con:
        r = con.execute("SELECT data, fetched_at FROM companies WHERE code=?", (code,)).fetchone()
    if not r:
        return None
    d = json.loads(r["data"])
    d["_fetched_at"] = r["fetched_at"]
    return d


def load_all_companies():
    with session() as con:
        rows = con.execute("SELECT code, data, fetched_at FROM companies").fetchall()
    out = {}
    for r in rows:
        d = json.loads(r["data"])
        d["_fetched_at"] = r["fetched_at"]
        out[r["code"]] = d
    return out


# ---------- uploaded financial statements ----------
def save_financials(code, period, data, period_type="annual", source="upload"):
    with session() as con:
        con.execute(
            "INSERT OR REPLACE INTO financials(code,period,period_type,data,source,updated_at) VALUES (?,?,?,?,?,?)",
            (code.upper(), str(period), period_type, json.dumps(data), source, now()),
        )


def load_financials(code, period_type="annual"):
    with session() as con:
        rows = con.execute(
            "SELECT period, data, source FROM financials WHERE code=? AND period_type=? ORDER BY period",
            (code.upper(), period_type),
        ).fetchall()
    recs = []
    for r in rows:
        d = json.loads(r["data"])
        d["period"] = r["period"]
        recs.append(d)
    return pd.DataFrame(recs).set_index("period") if recs else pd.DataFrame()


def financial_codes():
    with session() as con:
        return [r["code"] for r in con.execute("SELECT DISTINCT code FROM financials ORDER BY code")]


def delete_financials(code, period=None, period_type="annual"):
    with session() as con:
        if period is None:
            con.execute("DELETE FROM financials WHERE code=? AND period_type=?", (code.upper(), period_type))
        else:
            con.execute("DELETE FROM financials WHERE code=? AND period=? AND period_type=?",
                        (code.upper(), str(period), period_type))


# ---------- watchlists ----------
def add_to_watchlist(name, code, kind="", note="", entry=None, stop=None, target=None):
    with session() as con:
        con.execute(
            "INSERT OR REPLACE INTO watchlists(name,code,kind,note,added_at,entry,stop,target) VALUES (?,?,?,?,?,?,?,?)",
            (name, code, kind, note, now(), entry, stop, target),
        )


def remove_from_watchlist(name, code):
    with session() as con:
        con.execute("DELETE FROM watchlists WHERE name=? AND code=?", (name, code))


def load_watchlists():
    with session() as con:
        return pd.read_sql_query("SELECT * FROM watchlists ORDER BY name, added_at DESC", con)


# ---------- portfolio ----------
def add_trade(code, qty, price, side="BUY", date=None, note=""):
    with session() as con:
        con.execute("INSERT INTO portfolio(code,qty,price,side,date,note) VALUES (?,?,?,?,?,?)",
                    (code, qty, price, side, date or datetime.now().date().isoformat(), note))


def delete_trade(tid):
    with session() as con:
        con.execute("DELETE FROM portfolio WHERE id=?", (tid,))


def load_trades():
    with session() as con:
        return pd.read_sql_query("SELECT * FROM portfolio ORDER BY date, id", con)


# ---------- alerts ----------
def add_alert(code, kind, level, note=""):
    with session() as con:
        con.execute("INSERT INTO alerts(code,kind,level,note,created_at) VALUES (?,?,?,?,?)",
                    (code, kind, level, note, now()))


def load_alerts(active_only=False):
    q = "SELECT * FROM alerts" + (" WHERE active=1" if active_only else "") + " ORDER BY id DESC"
    with session() as con:
        return pd.read_sql_query(q, con)


def mark_alert(aid, active=0):
    with session() as con:
        con.execute("UPDATE alerts SET active=?, triggered_at=? WHERE id=?", (active, now(), aid))


def delete_alert(aid):
    with session() as con:
        con.execute("DELETE FROM alerts WHERE id=?", (aid,))


# ---------- scans ----------
def save_scan(scan_date, kind, data):
    with session() as con:
        con.execute("INSERT OR REPLACE INTO scans(scan_date,kind,data,created_at) VALUES (?,?,?,?)",
                    (scan_date, kind, json.dumps(data, ensure_ascii=False, default=str), now()))


def load_scan(kind, scan_date=None):
    with session() as con:
        if scan_date:
            r = con.execute("SELECT scan_date, data FROM scans WHERE kind=? AND scan_date=?", (kind, scan_date)).fetchone()
        else:
            r = con.execute("SELECT scan_date, data FROM scans WHERE kind=? ORDER BY scan_date DESC LIMIT 1", (kind,)).fetchone()
    if not r:
        return None, None
    return r["scan_date"], json.loads(r["data"])


def scan_dates(kind):
    with session() as con:
        return [r["scan_date"] for r in con.execute("SELECT scan_date FROM scans WHERE kind=? ORDER BY scan_date DESC", (kind,))]


# ------------------------------------------------------------------ backup / restore
def backup_bytes():
    """Consistent copy of the whole database (safe while the app is running)."""
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d) / "backup.sqlite"
        src, dst = connect(), sqlite3.connect(tmp)
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()
        return tmp.read_bytes()


def restore_from_bytes(data):
    """Replace all data with an uploaded backup. Returns (ok, message)."""
    import tempfile
    if not data.startswith(b"SQLite format 3"):
        return False, "এটা DSE Advisor-এর ব্যাকআপ ফাইল নয়"
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d) / "upload.sqlite"
        tmp.write_bytes(data)
        src = sqlite3.connect(tmp)
        try:
            names = {r[0] for r in src.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if not {"prices", "companies", "settings"} <= names:
                return False, "ফাইলে DSE Advisor-এর টেবিল নেই"
            n = src.execute("SELECT COUNT(*) FROM prices").fetchone()[0]
            dst = connect()
            try:
                src.backup(dst)
            finally:
                dst.close()
        finally:
            src.close()
    init()
    return True, f"রিস্টোর সম্পন্ন — {n:,}টি দামের সারি"
