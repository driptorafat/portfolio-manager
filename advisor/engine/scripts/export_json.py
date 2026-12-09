"""Export the latest scan as JSON for the Portfolio Manager web app (advisor tab).

Writes into OUT_DIR (default data/web):
  advisor.json  — market regime, trading setups, long-term ranking, auto watchlists, sector P/E
  stocks.json   — per-stock technical status for every listed share (for holdings / watchlist / any symbol)
"""
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from dse_advisor import db, fundamentals, indicators, scanner  # noqa: E402
from dse_advisor import strategies_trading as stt  # noqa: E402


def clean(o):
    """Make numpy / NaN values JSON-safe and round floats."""
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (float, np.floating)):
        f = float(o)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, 4 if abs(f) < 1 else 2)
    if isinstance(o, (np.bool_,)):
        return bool(o)
    if isinstance(o, (pd.Timestamp, datetime)):
        return o.isoformat()
    return o


def stock_status(code, df):
    """Compact technical picture of one share."""
    if df is None or len(df) < 30:
        return None
    e = indicators.enrich(df)
    x = e.iloc[-1]
    prev = e["close"].iloc[-2] if len(e) > 1 else x.close
    try:
        score, label = stt.technical_rating(e)[:2]
    except Exception:
        score, label = None, None
    try:
        tt_pass, tt_checks = stt.trend_template(e)
        tt_pass, tt_n = bool(tt_pass), len(tt_checks)
    except Exception:
        tt_pass, tt_n = None, None
    g = lambda k: x.get(k) if k in e.columns else None  # noqa: E731
    return {
        "close": x.close, "chg": (x.close / prev - 1) * 100 if prev else None,
        "sma50": g("sma50"), "sma200": g("sma200"), "rsi": g("rsi14"), "atr": g("atr14"),
        "hi52": g("hi52"), "lo52": g("lo52"), "st_line": g("st_line"), "st_dir": g("st_dir"),
        "ret_1m": g("ret_1m"), "ret_3m": g("ret_3m"), "ret_6m": g("ret_6m"), "ret_12m": g("ret_12m"),
        "tech_score": score, "tech_label": label, "trend_template": tt_pass, "trend_checks": tt_n,
        "exits": stt.exit_signals(e),
        "setups": stt.evaluate(e),
        "turnover_mn": g("val_avg20"),
    }


def company_details(settings):
    """Per-company valuation breakdown (8 models), screen checklists, snowflake and history — same universe as the scan."""
    comps = db.load_all_companies()
    profiles, raw = [], {}
    for code, c in comps.items():
        if (c.get("instrumentType") or "Equity") != "Equity" or c.get("board") == "DEBT":
            continue
        if c.get("sector") in ("Mutual Funds", "Bond", "Corporate Bond", "Treasury Bond"):
            continue
        last = db.load_prices(code, limit_days=1)
        if not last.empty:
            c = dict(c)
            c["price"] = float(last["close"].iloc[-1])
        try:
            p = fundamentals.profile(c)
        except Exception:
            continue
        if not p["price"]:
            continue
        profiles.append(p)
        raw[code] = c
    sector_pe = fundamentals.sector_pe_table(profiles)
    keep = ("code", "name", "sector", "category", "price", "face", "eps", "nav", "pe", "pb", "roe", "roe_hist", "eps_hist",
            "years", "nav_hist", "profit_hist", "eps_cagr", "profit_cagr", "norm_eps", "dps", "div_yield", "cash_pcts",
            "stock_pcts", "div_years_list", "payout", "sponsor", "institution", "foreign", "public", "inst_change",
            "market_cap_mn", "shares", "debt_to_equity", "loan_mn", "hi52", "lo52", "free_float", "listing_year",
            "year_end", "website")
    out = {}
    for p in profiles:
        try:
            a = fundamentals.analyze_company(raw[p["code"]], settings, sector_pe.get(p["sector"]))
        except Exception:
            continue
        out[p["code"]] = {"p": {k: p.get(k) for k in keep}, "fv": a["fair_value"], "verdict": a["verdict"],
                          "screens": a["screens"], "snowflake": a["snowflake"], "red_flags": a["red_flags"],
                          "peg": a["peg"], "pegy": a["pegy"], "sector_pe": sector_pe.get(p["sector"])}
    return out, dict(sector_pe)


def main(out_dir):
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    day, regime = db.load_scan("regime")
    _, trading = db.load_scan("trading")
    _, longterm = db.load_scan("longterm")
    lt = pd.DataFrame(longterm or [])

    lists = {}
    if not lt.empty:
        for name, f in scanner.LT_LISTS.items():
            try:
                lists[name] = f(lt)["code"].head(15).tolist()
            except Exception:
                lists[name] = []
    by_strat = {}
    for p in trading or []:
        for s in p["setups"]:
            by_strat.setdefault(s["strategy"], []).append(p["code"])

    settings = db.get_settings()
    details, sector_pe = company_details(settings)

    advisor = {
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "date": day, "regime": regime, "trading": trading or [], "longterm": longterm or [],
        "lists": lists, "by_strategy": by_strat, "sector_pe": sector_pe,
        "settings": {k: v for k, v in settings.items() if "key" not in k.lower()},
    }
    (out / "advisor.json").write_text(json.dumps(clean(advisor), ensure_ascii=False, separators=(",", ":")))

    (out / "companies.json").write_text(json.dumps(clean({"date": day, "companies": details}), ensure_ascii=False, separators=(",", ":")))

    stocks = {}
    pdir = out / "prices"
    pdir.mkdir(exist_ok=True)
    for code in db.price_counts():
        try:
            df = db.load_prices(code, limit_days=400)
            st = stock_status(code, df)
        except Exception:
            st, df = None, None
        if st:
            stocks[code] = st
        if df is not None and len(df):
            t = df.tail(400)
            (pdir / f"{code}.json").write_text(json.dumps(clean({
                "d": [str(i)[:10] for i in t.index], "o": t["open"].tolist(), "h": t["high"].tolist(),
                "l": t["low"].tolist(), "c": t["close"].tolist(), "v": t["volume"].tolist()}), separators=(",", ":")))
    try:
        ix = db.load_index("DSEX")
        (out / "dsex.json").write_text(json.dumps(clean({"d": [str(i)[:10] for i in ix.index], "c": ix.iloc[:, 0].tolist()}), separators=(",", ":")))
    except Exception as e:  # noqa: BLE001
        print("index export failed:", e)
    (out / "stocks.json").write_text(json.dumps(clean({"date": day, "stocks": stocks}), ensure_ascii=False, separators=(",", ":")))
    print(f"exported {len(trading or [])} setups, {len(longterm or [])} companies, {len(stocks)} stocks → {out}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parent.parent / "data" / "web"))
