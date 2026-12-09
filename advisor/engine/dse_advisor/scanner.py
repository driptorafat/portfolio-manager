"""Daily scan: market regime, trading setups, long-term picks, auto-watchlists, alerts."""
from datetime import date

import numpy as np
import pandas as pd

from . import db, fundamentals, indicators, strategies_trading as st

EXCLUDE_ASSET = {"MF", "BOND", "DEBT"}


# ---------------- market regime (IBD "M" / VectorVest market timing) ----------------
def market_regime():
    idx = db.load_index("DSEX")
    market = db.load_scan("market")[1] or {}
    out = {"label": "অজানা", "score": 0, "mult": 0.75, "notes": []}
    if idx.empty or len(idx) < 60:
        out["notes"].append("ইনডেক্স ইতিহাস অপর্যাপ্ত")
        return out
    s = idx["value"]
    last = s.iloc[-1]
    sma50 = s.rolling(50).mean().iloc[-1]
    sma200 = s.rolling(min(200, len(s) - 1)).mean().iloc[-1]
    rsi = indicators.rsi(s).iloc[-1]
    score = 0
    score += 1 if last > sma50 else -1
    score += 1 if last > sma200 else -1
    score += 1 if sma50 > sma200 else -1
    br = market.get("breadth") or {}
    adv, dec = br.get("advanced") or 0, br.get("declined") or 0
    if adv + dec:
        score += 1 if adv > dec * 1.2 else (-1 if dec > adv * 1.2 else 0)
    if score >= 3:
        lab, mult = "বুলিশ আপট্রেন্ড — পূর্ণ পজিশন সাইজ", 1.0
    elif score >= 1:
        lab, mult = "সতর্ক আপট্রেন্ড — স্বাভাবিক সাইজ, বেছে বেছে", 0.75
    elif score >= -1:
        lab, mult = "দিকহীন/চাপের বাজার — অর্ধেক সাইজ, শুধু সেরা সেটআপ", 0.5
    else:
        lab, mult = "বেয়ারিশ ডাউনট্রেন্ড — নগদ রাখুন, ট্রেডিং কমান", 0.25
    out.update({
        "label": lab, "score": score, "mult": mult, "dsex": round(last, 2),
        "dsex_sma50": round(sma50, 2), "dsex_sma200": round(sma200, 2), "dsex_rsi": round(float(rsi), 1),
        "advanced": adv, "declined": dec,
        "notes": [f"DSEX {last:,.0f} | ৫০-দিন {sma50:,.0f} | ২০০-দিন {sma200:,.0f} | RSI {rsi:.0f}",
                  f"অগ্রসর {adv} / পতন {dec}"],
    })
    return out


def _universe(settings):
    inst = db.load_instruments()
    excl = {c.strip() for c in str(settings.get("exclude_categories", "")).split(",") if c.strip()}
    if inst.empty:
        return []
    inst = inst[~inst["asset_type"].fillna("").isin(EXCLUDE_ASSET) & (inst["board"].fillna("PUBLIC") != "DEBT")]
    inst = inst[~inst["category"].fillna("").isin(excl)]
    return inst.to_dict("records")


def relative_strength(frames):
    """IBD-style RS rating 1–99: 40% weight on last quarter + 20% each on the three before."""
    rows = []
    for code, df in frames.items():
        c = df["close"]
        if len(c) < 130:
            continue
        def r(n):
            return c.iloc[-1] / c.iloc[-min(n, len(c) - 1)] - 1
        perf = 0.4 * r(63) + 0.2 * r(126) + 0.2 * r(189) + 0.2 * r(252)
        rows.append((code, perf))
    if not rows:
        return {}
    s = pd.Series(dict(rows))
    return (s.rank(pct=True) * 98 + 1).round().astype(int).to_dict()


def scan_trading(settings, regime=None, progress=None):
    regime = regime or market_regime()
    uni = _universe(settings)
    frames = {}
    for i, inst in enumerate(uni, 1):
        df = db.load_prices(inst["code"], limit_days=400)
        if len(df) >= 60:
            frames[inst["code"]] = df
        if progress:
            progress(i, len(uni) * 2, inst["code"])
    rs = relative_strength(frames)
    meta = {u["code"]: u for u in uni}
    picks = []
    min_val = settings["min_avg_turnover_mn"]
    for j, (code, raw) in enumerate(frames.items(), 1):
        if progress:
            progress(len(uni) + j, len(uni) * 2, code)
        df = indicators.enrich(raw)
        x = df.iloc[-1]
        liquid = (x.val_avg20 or 0) >= min_val
        if not liquid:
            continue
        setups = st.evaluate(df)
        tscore, tlabel = st.technical_rating(df)
        if not setups:
            continue
        r = rs.get(code, 50)
        best = max(setups, key=lambda s: s["strength"])
        # Composite: setup quality, confluence, relative strength, trend rating, volume confirmation
        vol_ratio = x.volume / x.vol_avg20 if x.vol_avg20 else 1
        score = (40 * best["strength"] + 8 * (len(setups) - 1) + 0.3 * r + 15 * tscore
                 + min(10, 4 * max(vol_ratio - 1, 0)))
        if best["rr"] < 1.5:
            score -= 10
        day_chg = float(x.close / df["close"].iloc[-2] - 1) if len(df) > 1 else 0.0
        warn = []
        if day_chg >= 0.095:
            score -= 8
            warn.append("আজ আপার সার্কিট ছুঁয়েছে — পরের দিন গ্যাপ-আপে কিনবেন না, পুলব্যাকের অপেক্ষা করুন")
        if x.rsi14 > 78:
            warn.append(f"RSI {x.rsi14:.0f} — অতিরিক্ত কেনা, এন্ট্রি দামের বেশি উপরে কিনবেন না")
        qty = st.position_size(best["entry"], best["stop"], settings["capital_bdt"], settings["risk_per_trade_pct"],
                               settings["max_position_pct"], regime["mult"])
        picks.append({
            "code": code, "sector": meta[code].get("sector"), "category": meta[code].get("category"),
            "close": round(float(x.close), 2), "score": round(float(score), 1), "rs": r,
            "tech_rating": tlabel, "tech_score": round(float(tscore), 2),
            "rsi": round(float(x.rsi14), 1), "vol_ratio": round(float(vol_ratio), 2),
            "turnover_mn": round(float(x.val_avg20), 2), "setups": setups, "best": best,
            "qty": qty, "capital_needed": round(qty * best["entry"], 0),
            "risk_bdt": round(qty * (best["entry"] - best["stop"]), 0),
            "day_change_pct": round(day_chg * 100, 2), "warnings": warn,
        })
    picks.sort(key=lambda p: p["score"], reverse=True)
    return picks, rs


def scan_longterm(settings, rs=None, frames_tech=True):
    comps = db.load_all_companies()
    excl = {c.strip() for c in str(settings.get("exclude_categories", "")).split(",") if c.strip()}
    profiles, raw = [], {}
    for code, c in comps.items():
        if (c.get("instrumentType") or "Equity") != "Equity" or c.get("board") == "DEBT":
            continue
        if c.get("sector") in ("Mutual Funds", "Bond", "Corporate Bond", "Treasury Bond"):
            continue
        # update price with latest stored close (company page may be days old)
        last = db.load_prices(code, limit_days=1)
        if not last.empty:
            c = dict(c)
            c["price"] = float(last["close"].iloc[-1])
        p = fundamentals.profile(c)
        if not p["price"] or p["category"] in excl:
            continue
        profiles.append(p)
        raw[code] = c
    sector_pe = fundamentals.sector_pe_table(profiles)
    rows = []
    for p in profiles:
        a = fundamentals.analyze_company(raw[p["code"]], settings, sector_pe.get(p["sector"]))
        sc = a["screens"]
        row = {
            "code": p["code"], "name": p["name"], "sector": p["sector"], "category": p["category"],
            "price": p["price"], "pe": p["pe"], "pb": p["pb"], "roe": p["roe"], "eps_cagr": p["eps_cagr"],
            "growth": p["growth"], "div_yield": p["div_yield"], "payout": p["payout"], "de": p["debt_to_equity"],
            "sponsor": p["sponsor"], "market_cap_mn": p["market_cap_mn"],
            "fair_value": a["fair_value"].get("fair_value"), "zones": a["fair_value"].get("zones"),
            "stars": a["verdict"].get("stars"), "upside": a["verdict"].get("upside_pct"),
            "verdict": a["verdict"].get("label"), "peg": a["peg"],
            "graham": sum(sc["Graham Defensive"].values()), "graham_max": len(sc["Graham Defensive"]),
            "buffett": sum(sc["Buffett Quality"].values()), "buffett_max": len(sc["Buffett Quality"]),
            "lynch": sum(sc["Lynch GARP"].values()), "lynch_max": len(sc["Lynch GARP"]),
            "dividend": sum(sc["Dividend Income"].values()), "dividend_max": len(sc["Dividend Income"]),
            "piotroski": sum(sc["Piotroski-lite"].values()), "red_flags": a["red_flags"],
            "snowflake": a["snowflake"], "rs": (rs or {}).get(p["code"]),
        }
        rows.append(row)
    df = pd.DataFrame(rows)
    if df.empty:
        return df
    # ---- QVM StockRank ----
    ey = 1 / df["pe"].where(df["pe"] > 0)
    bp = 1 / df["pb"].where(df["pb"] > 0)
    value = pd.concat([fundamentals.pct_rank(ey), fundamentals.pct_rank(bp), fundamentals.pct_rank(df["div_yield"])], axis=1).mean(axis=1)
    quality = pd.concat([fundamentals.pct_rank(df["roe"]), fundamentals.pct_rank(df["piotroski"]),
                         fundamentals.pct_rank(-df["de"].fillna(0))], axis=1).mean(axis=1)
    momentum = df["rs"].astype(float) if df["rs"].notna().any() else pd.Series(50.0, index=df.index)
    df["q_rank"] = quality.round(0)
    df["v_rank"] = value.round(0)
    df["m_rank"] = momentum.fillna(50).round(0)
    df["qvm"] = fundamentals.pct_rank(0.4 * df["q_rank"] + 0.4 * df["v_rank"] + 0.2 * df["m_rank"]).round(0)
    # ---- Greenblatt Magic Formula rank (earnings yield + ROE) ----
    df["magic_rank"] = (ey.rank(ascending=False) + df["roe"].rank(ascending=False)).rank()
    # ---- Overall long-term score ----
    flag_pen = df["red_flags"].apply(len) * 8
    # Valuation (stars) carries the most weight so expensive stocks don't top a buy list on quality alone
    df["lt_score"] = (0.25 * df["qvm"] + 7 * df["stars"].fillna(1) + 2.5 * (df["buffett"] + df["graham"])
                      + 2 * df["dividend"] - flag_pen).round(1)
    df["timing"] = df.apply(_entry_timing, axis=1)
    return df.sort_values("lt_score", ascending=False)


def _entry_timing(row):
    """Combines valuation zone with trend to answer 'when to enter' for long-term buys."""
    z = row.get("zones") or {}
    price = row["price"]
    if not z:
        return "ভ্যালুয়েশন ডেটা নেই"
    try:
        df = indicators.enrich(db.load_prices(row["code"], limit_days=300))
        x = df.iloc[-1]
        above200 = bool(x.close > x.sma200) if not np.isnan(x.sma200) else None
        rsi = float(x.rsi14)
    except Exception:  # noqa: BLE001
        above200, rsi = None, 50
    if price <= z["buy_below"]:
        if above200 or rsi < 35:
            return "✅ এখনই কেনা যায় — মূল্য বাই-জোনে" + (" ও ট্রেন্ড ঘুরছে" if above200 else ", RSI অতিরিক্ত বিক্রিত")
        return f"🟡 বাই-জোনে কিন্তু ডাউনট্রেন্ড — ৩ ধাপে কিনুন (এখন ১/৩, {z['strong_buy_below']} এ আরও)"
    if price <= z["accumulate_below"]:
        return f"🟡 ধীরে জমান (SIP) — আদর্শ এন্ট্রি ≤ {z['buy_below']}"
    if price <= z["overvalued_above"]:
        return f"⏳ অপেক্ষা করুন — {z['buy_below']} এর নিচে এলে কিনুন"
    return f"⛔ অতিমূল্যায়িত — ন্যায্য মূল্য {z['fair_value']}"


LT_LISTS = {
    "QVM Top (Stockopedia-style)": lambda d: d.sort_values("qvm", ascending=False),
    "Value — Graham Defensive": lambda d: d[d["graham"] >= 5].sort_values(["graham", "upside"], ascending=False),
    "Quality Compounders — Buffett": lambda d: d[d["buffett"] >= 4].sort_values(["buffett", "upside"], ascending=False),
    "Growth at Reasonable Price — Lynch": lambda d: d[(d["peg"] > 0) & (d["peg"] <= 1.2)].sort_values("peg"),
    "Magic Formula — Greenblatt": lambda d: d[(d["roe"] > 10) & (d["market_cap_mn"] > 2000)].sort_values("magic_rank"),
    "Dividend Income": lambda d: d[d["dividend"] >= 4].sort_values("div_yield", ascending=False),
    "Deep Value — Margin of Safety": lambda d: d[(d["stars"] >= 4) & (d["red_flags"].apply(len) == 0)].sort_values("upside", ascending=False),
}


def build_watchlists(trading, lt, top_n=15):
    """Replaces the AUTO watchlists with today's results."""
    with db.session() as con:
        con.execute("DELETE FROM watchlists WHERE name LIKE 'AUTO:%'")
    for p in trading[:top_n]:
        b = p["best"]
        db.add_to_watchlist("AUTO: Trading", p["code"], b["strategy"], f"score {p['score']}, RS {p['rs']}",
                            b["entry"], b["stop"], b["target1"])
    by_strat = {}
    for p in trading:
        for s in p["setups"]:
            by_strat.setdefault(s["strategy"], []).append((p, s))
    for strat, items in by_strat.items():
        for p, s in sorted(items, key=lambda t: t[0]["score"], reverse=True)[:10]:
            db.add_to_watchlist(f"AUTO: {strat}", p["code"], "trading", f"RS {p['rs']}", s["entry"], s["stop"], s["target1"])
    if lt is not None and not lt.empty:
        for name, fn in LT_LISTS.items():
            try:
                sub = fn(lt).head(top_n)
            except Exception:  # noqa: BLE001
                continue
            for _, r in sub.iterrows():
                z = r["zones"] or {}
                db.add_to_watchlist(f"AUTO: {name}", r["code"], "long-term", r["timing"],
                                    z.get("buy_below"), None, r["fair_value"])


def check_alerts():
    alerts = db.load_alerts(active_only=True)
    hits = []
    for _, a in alerts.iterrows():
        df = db.load_prices(a["code"], limit_days=1)
        if df.empty:
            continue
        px = float(df["close"].iloc[-1])
        if (a["kind"] == "above" and px >= a["level"]) or (a["kind"] == "below" and px <= a["level"]):
            db.mark_alert(int(a["id"]), 0)
            hits.append({"code": a["code"], "kind": a["kind"], "level": a["level"], "price": px, "note": a["note"]})
    return hits


def run_daily(settings=None, progress=None, log=print):
    settings = settings or db.get_settings()
    regime = market_regime()
    trading, rs = scan_trading(settings, regime, progress=progress)
    lt = scan_longterm(settings, rs)
    build_watchlists(trading, lt)
    alerts = check_alerts()
    d = db.last_price_date() or date.today().isoformat()
    db.save_scan(d, "regime", regime)
    db.save_scan(d, "trading", trading[:100])
    db.save_scan(d, "longterm", lt.to_dict("records") if not lt.empty else [])
    db.save_scan(d, "alerts", alerts)
    log(f"Scan {d}: {len(trading)} trading setups, {len(lt)} companies ranked, {len(alerts)} alerts")
    return {"date": d, "regime": regime, "trading": trading, "longterm": lt, "alerts": alerts}
