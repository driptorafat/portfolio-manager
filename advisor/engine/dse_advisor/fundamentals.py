"""Long-term investing analytics built on the fundamentals DSE publishes for each company.

Guru screens implemented (rules from the original books/papers, adapted to the data DSE publishes):
  Graham Defensive Investor (The Intelligent Investor, ch.14)
  Buffett-style Quality / Moat proxy (consistent high ROE, growing EPS, low debt)
  Lynch GARP (PEG / PEGY)
  Greenblatt Magic Formula (earnings yield + return on capital — ROE used as the proxy)
  Dividend Income (Bangladesh-specific: consistent CASH dividends, not stock dividends)
  Piotroski-lite (subset of F-score computable from DSE's per-year data)
Composite ranks:
  QVM StockRank (Stockopedia-style percentile of Quality, Value, Momentum)
  Snowflake (Simply Wall St-style 0–6 on Value, Future, Past, Health, Dividend)
"""
import math

import numpy as np
import pandas as pd

from . import valuation


def _num(v):
    try:
        if v is None or v == "":
            return None
        f = float(v)
        return None if math.isnan(f) else f
    except (TypeError, ValueError):
        return None


def _cagr(first, last, years):
    if first is None or last is None or years <= 0 or first <= 0 or last <= 0:
        return None
    return ((last / first) ** (1 / years) - 1) * 100


def _list(v):
    return v if isinstance(v, list) else []


def profile(c):
    """Turns raw DSE company data into a flat dict of fundamentals and derived metrics."""
    # Bonds / some instruments carry "$undefined" placeholders instead of lists/dicts
    c = {k: (None if v == "$undefined" else v) for k, v in c.items()}
    for k in ("multiYearFinancials", "dividendHistory", "sharePattern"):
        c[k] = _list(c.get(k))
    face = _num(c.get("faceValue")) or 10.0
    price = _num(c.get("price"))
    eps = _num(c.get("eps"))
    nav = _num(c.get("nav")) or _num(c.get("bookValue"))
    paid_up = _num(c.get("paidUpCapital"))
    shares = paid_up / face if paid_up else None
    my = pd.DataFrame(c.get("multiYearFinancials") or [])
    hist = {}
    if not my.empty and "year" in my:
        my = my.sort_values("year")
        my["eps_y"] = my.get("epsBasic").fillna(my.get("epsContBasicOriginal")) if "epsBasic" in my else None
        hist = {
            "years": my["year"].tolist(),
            "eps": [_num(v) for v in my["eps_y"]],
            "nav": [_num(v) for v in my.get("nav", [])],
            "profit_mn": [_num(v) for v in my.get("profit", [])],
            "pe": [_num(v) for v in my.get("pe", [])],
        }
    divs = c.get("dividendHistory") or []
    divs = sorted(divs, key=lambda d: d.get("year", 0))
    cash_pcts = [_num(d.get("cash")) or 0 for d in divs]
    stock_pcts = [_num(d.get("stock")) or 0 for d in divs]
    last_cash_dps = cash_pcts[-1] / 100 * face if cash_pcts else 0.0

    eps_hist = [e for e in hist.get("eps", []) if e is not None]
    if eps is None and eps_hist:
        eps = eps_hist[-1]
    roe = (eps / nav * 100) if (eps is not None and nav and nav > 0) else None
    roe_hist = []
    for e, n in zip(hist.get("eps", []), hist.get("nav", [])):
        if e is not None and n and n > 0:
            roe_hist.append(e / n * 100)
    n_years = len(eps_hist)
    eps_cagr = _cagr(eps_hist[0], eps_hist[-1], n_years - 1) if n_years >= 3 else None
    norm_eps = float(np.mean(eps_hist[-5:])) if eps_hist else eps
    # A cautious growth estimate: min(EPS CAGR, profit CAGR), capped
    profits = [p for p in hist.get("profit_mn", []) if p is not None]
    profit_cagr = _cagr(profits[0], profits[-1], len(profits) - 1) if len(profits) >= 3 else None
    gs = [g for g in (eps_cagr, profit_cagr) if g is not None]
    growth = float(np.clip(min(gs), -10, 20)) if gs else None

    pattern = {}
    sp = c.get("sharePattern") or []
    if sp:
        pattern = sp[-1].get("pattern", {})
    inst_change = None
    if len(sp) >= 2:
        a, b = sp[0].get("pattern", {}), sp[-1].get("pattern", {})
        inst_change = (_num(b.get("institution")) or 0) + (_num(b.get("foreign")) or 0) - \
                      (_num(a.get("institution")) or 0) - (_num(a.get("foreign")) or 0)
    loans = c.get("loanStatus") or {}
    total_loan_mn = sum(_num(v) or 0 for v in loans.values()) if isinstance(loans, dict) else 0
    equity_mn = nav * shares / 1e6 if (nav and shares) else None
    debt_to_equity = (total_loan_mn / equity_mn) if (equity_mn and equity_mn > 0) else None

    return {
        "code": c.get("code"), "name": c.get("name"), "sector": c.get("sector"), "category": c.get("category"),
        "board": c.get("board"), "price": price, "face": face, "eps": eps, "nav": nav,
        "pe": (price / eps) if (price and eps and eps > 0) else None,
        "pb": (price / nav) if (price and nav and nav > 0) else None,
        "roe": roe, "roe_hist": roe_hist, "eps_hist": hist.get("eps", []), "years": hist.get("years", []),
        "nav_hist": hist.get("nav", []), "profit_hist": hist.get("profit_mn", []),
        "eps_cagr": eps_cagr, "profit_cagr": profit_cagr, "growth": growth, "norm_eps": norm_eps,
        "dps": last_cash_dps, "div_yield": (last_cash_dps / price * 100) if (price and last_cash_dps) else 0.0,
        "cash_div_years": sum(1 for x in cash_pcts if x > 0), "div_years": len(divs),
        "stock_div_years": sum(1 for x in stock_pcts if x > 0), "cash_pcts": cash_pcts, "stock_pcts": stock_pcts,
        "div_years_list": [d.get("year") for d in divs],
        "payout": (last_cash_dps / eps * 100) if (eps and eps > 0 and last_cash_dps) else None,
        "sponsor": _num(pattern.get("sponsor")), "institution": _num(pattern.get("institution")),
        "foreign": _num(pattern.get("foreign")), "public": _num(pattern.get("public")),
        "inst_change": inst_change, "market_cap_mn": (_num(c.get("marketCap")) or 0) / 1e6,
        "shares": shares, "debt_to_equity": debt_to_equity, "loan_mn": total_loan_mn,
        "hi52": _num(c.get("weekHigh52")), "lo52": _num(c.get("weekLow52")),
        "free_float": _num(c.get("freeFloat")), "listing_year": c.get("listingYear"),
        "year_end": c.get("yearEnd"), "website": c.get("website"),
    }


# ---------------- guru screens ----------------
def screen_graham(p):
    eps_hist = [e for e in p["eps_hist"] if e is not None]
    checks = {
        "P/E ≤ 15": p["pe"] is not None and p["pe"] <= 15,
        "P/E × P/B ≤ 22.5": p["pe"] is not None and p["pb"] is not None and p["pe"] * p["pb"] <= 22.5,
        "প্রতিবছর লাভজনক (EPS > 0)": len(eps_hist) >= 3 and all(e > 0 for e in eps_hist),
        "টানা ক্যাশ ডিভিডেন্ড": p["div_years"] >= 3 and p["cash_div_years"] == p["div_years"],
        "EPS বৃদ্ধি ≥ ৩৩% (সময়কালে)": len(eps_hist) >= 3 and eps_hist[0] > 0 and eps_hist[-1] >= 1.33 * eps_hist[0],
        "বড় কোম্পানি (মার্কেট ক্যাপ ≥ ১০০০ কোটি)": p["market_cap_mn"] >= 10000,
        "স্বল্প ঋণ (D/E < 1)": p["debt_to_equity"] is None or p["debt_to_equity"] < 1,
    }
    return checks


def screen_buffett(p):
    roe_hist = p["roe_hist"]
    eps_hist = [e for e in p["eps_hist"] if e is not None]
    checks = {
        "ROE ≥ 15% (সর্বশেষ)": p["roe"] is not None and p["roe"] >= 15,
        "ROE প্রতি বছর ≥ 12%": len(roe_hist) >= 3 and min(roe_hist) >= 12,
        "EPS বেশিরভাগ বছর বেড়েছে": len(eps_hist) >= 3 and sum(b >= a for a, b in zip(eps_hist, eps_hist[1:])) >= 0.6 * (len(eps_hist) - 1),
        "স্বল্প ঋণ (D/E < 0.5)": p["debt_to_equity"] is None or p["debt_to_equity"] < 0.5,
        "স্পন্সর শেয়ার ≥ 30% (মালিকদের স্বার্থ)": (p["sponsor"] or 0) >= 30,
        "ধারাবাহিক মুনাফা বৃদ্ধি (CAGR > 5%)": (p["profit_cagr"] or -1) > 5,
    }
    return checks


def screen_lynch(p):
    g = p["growth"]
    peg = (p["pe"] / g) if (p["pe"] and g and g > 0) else None
    pegy = (p["pe"] / (g + p["div_yield"])) if (p["pe"] and g is not None and (g + p["div_yield"]) > 0) else None
    checks = {
        "PEG ≤ 1": peg is not None and peg <= 1,
        "PEGY ≤ 1 (গ্রোথ + ডিভিডেন্ড)": pegy is not None and pegy <= 1,
        "বৃদ্ধি ১০–২৫% (স্টালওয়ার্ট/ফাস্ট গ্রোয়ার)": g is not None and 10 <= g <= 25,
        "P/E ≤ 25": p["pe"] is not None and p["pe"] <= 25,
        "প্রাতিষ্ঠানিক মালিকানা কম (লুকানো রত্ন < 20%)": (p["institution"] or 0) < 20,
    }
    return checks, peg, pegy


def screen_dividend(p):
    checks = {
        "ডিভিডেন্ড ইল্ড ≥ 5%": p["div_yield"] >= 5,
        "শেষ ৫ বছরের ≥ ৪ বছর ক্যাশ ডিভিডেন্ড": p["cash_div_years"] >= min(4, max(p["div_years"], 1)) and p["div_years"] >= 3,
        "পে-আউট ৩০–৮০% (টেকসই)": p["payout"] is not None and 30 <= p["payout"] <= 80,
        "স্টক ডিভিডেন্ড নয় (শেয়ার ডাইলিউশন নেই)": p["stock_div_years"] == 0,
        "A ক্যাটাগরি": p["category"] == "A",
    }
    return checks


def piotroski_lite(p):
    """F-score style signals computable from DSE multi-year EPS/NAV/profit. Max 6."""
    e = [x for x in p["eps_hist"] if x is not None]
    r = p["roe_hist"]
    nv = [x for x in p["nav_hist"] if x is not None]
    pts = {
        "লাভজনক (EPS > 0)": bool(e) and e[-1] > 0,
        "EPS বেড়েছে (YoY)": len(e) >= 2 and e[-1] > e[-2],
        "ROE বেড়েছে (YoY)": len(r) >= 2 and r[-1] > r[-2],
        "NAV বেড়েছে (YoY)": len(nv) >= 2 and nv[-1] > nv[-2],
        "নতুন শেয়ার ইস্যু নেই (স্টক ডিভিডেন্ড নেই)": (p["stock_pcts"][-1] if p["stock_pcts"] else 0) == 0,
        "ঋণ কম (D/E < 1)": p["debt_to_equity"] is None or p["debt_to_equity"] < 1,
    }
    return pts


def red_flags(p):
    f = []
    if p["category"] == "Z":
        f.append("Z ক্যাটাগরি — ডিভিডেন্ড/AGM অনিয়মিত, উচ্চ ঝুঁকি")
    if p["eps"] is not None and p["eps"] <= 0:
        f.append("লোকসানি কোম্পানি (EPS ≤ 0)")
    if p["nav"] is not None and p["nav"] < 0:
        f.append("ঋণাত্মক NAV — দায় সম্পদের চেয়ে বেশি")
    if p["sponsor"] is not None and p["sponsor"] < 30:
        f.append(f"স্পন্সর-ডিরেক্টর শেয়ার {p['sponsor']:.1f}% — BSEC এর ৩০% নিয়মের নিচে")
    if p["stock_div_years"] >= 3:
        f.append("বারবার স্টক ডিভিডেন্ড — শেয়ার সংখ্যা বাড়ছে, প্রকৃত আয় কমতে পারে")
    if p["pe"] is not None and p["pe"] > 40:
        f.append(f"P/E {p['pe']:.0f} — অতিমূল্যায়নের ঝুঁকি (সম্ভবত গুজবভিত্তিক দাম)")
    if p["debt_to_equity"] is not None and p["debt_to_equity"] > 2:
        f.append(f"উচ্চ ঋণ (D/E {p['debt_to_equity']:.1f})")
    if p["market_cap_mn"] and p["market_cap_mn"] < 1000:
        f.append("খুব ছোট কোম্পানি (মার্কেট ক্যাপ < ১০০ কোটি) — কারসাজির ঝুঁকি")
    e = [x for x in p["eps_hist"] if x is not None]
    if len(e) >= 3 and e[-1] < e[-2] < e[-3]:
        f.append("টানা ২ বছর EPS কমেছে")
    if p["inst_change"] is not None and p["inst_change"] < -3:
        f.append(f"প্রাতিষ্ঠানিক/বিদেশি মালিকানা কমেছে ({p['inst_change']:.1f} পয়েন্ট)")
    return f


def snowflake(p, fv_res, sector_pe=None):
    """0–6 score for each of 5 dimensions (Simply Wall St style)."""
    v = 0
    pv = valuation.verdict(p["price"], fv_res)
    if pv.get("price_to_fv"):
        v += 2 if pv["price_to_fv"] <= 0.8 else (1 if pv["price_to_fv"] <= 1 else 0)
        v += 1 if pv["price_to_fv"] <= 0.6 else 0
    if p["pe"] and sector_pe:
        v += 1 if p["pe"] < sector_pe else 0
    if p["pe"] and p["pe"] < 12:
        v += 1
    if p["pb"] and p["pb"] < 1.5:
        v += 1
    fut = 0
    g = p["growth"] or 0
    fut += 1 if g > 0 else 0
    fut += 1 if g > 5 else 0
    fut += 1 if g > 10 else 0
    fut += 1 if g > 15 else 0
    fut += 1 if (p["roe"] or 0) > 15 else 0
    fut += 1 if (p["inst_change"] or 0) > 0 else 0
    past = 0
    e = [x for x in p["eps_hist"] if x is not None]
    past += 1 if e and e[-1] > 0 else 0
    past += 1 if len(e) >= 2 and e[-1] > e[-2] else 0
    past += 1 if (p["eps_cagr"] or -1) > 0 else 0
    past += 1 if (p["eps_cagr"] or -1) > 10 else 0
    past += 1 if p["roe_hist"] and min(p["roe_hist"]) > 10 else 0
    past += 1 if (p["roe"] or 0) > 20 else 0
    health = 0
    de = p["debt_to_equity"]
    health += 2 if (de is None or de < 0.5) else (1 if de < 1 else 0)
    health += 1 if (p["nav"] or 0) > p["face"] else 0
    health += 1 if (p["sponsor"] or 0) >= 30 else 0
    health += 1 if p["category"] == "A" else 0
    health += 1 if (p["market_cap_mn"] or 0) > 10000 else 0
    div = 0
    div += 1 if p["div_yield"] > 2 else 0
    div += 1 if p["div_yield"] > 5 else 0
    div += 1 if p["div_yield"] > 8 else 0
    div += 1 if p["cash_div_years"] >= 4 else 0
    div += 1 if (p["payout"] or 999) <= 80 else 0
    div += 1 if p["stock_div_years"] == 0 else 0
    return {"Value": min(v, 6), "Future": min(fut, 6), "Past": min(past, 6), "Health": min(health, 6), "Dividend": min(div, 6)}


def fv_inputs(p, sector_pe=None):
    return {
        "eps": p["eps"], "norm_eps": p["norm_eps"], "bvps": p["nav"], "growth_pct": p["growth"],
        "dps": p["dps"], "roe_pct": p["roe"], "sector_pe": sector_pe, "div_yield_pct": p["div_yield"],
    }


def sector_pe_table(profiles):
    df = pd.DataFrame([{"sector": p["sector"], "pe": p["pe"]} for p in profiles if p["pe"] and 0 < p["pe"] < 60])
    if df.empty:
        return {}
    return df.groupby("sector")["pe"].median().to_dict()


def analyze_company(c, settings, sector_pe=None):
    p = profile(c)
    fv = valuation.fair_value(fv_inputs(p, sector_pe), settings)
    gr = screen_graham(p)
    bf = screen_buffett(p)
    ly, peg, pegy = screen_lynch(p)
    dv = screen_dividend(p)
    pio = piotroski_lite(p)
    return {
        "profile": p, "fair_value": fv, "verdict": valuation.verdict(p["price"], fv),
        "screens": {"Graham Defensive": gr, "Buffett Quality": bf, "Lynch GARP": ly, "Dividend Income": dv,
                    "Piotroski-lite": pio},
        "peg": peg, "pegy": pegy, "red_flags": red_flags(p), "snowflake": snowflake(p, fv, sector_pe),
    }


def pct_rank(s, ascending=True):
    return s.rank(pct=True, ascending=ascending) * 100
