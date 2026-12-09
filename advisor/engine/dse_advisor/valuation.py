"""Intrinsic / fair value models and buy-zone logic.

Methods (each is a published, widely used approach):
  graham_number      Benjamin Graham:   sqrt(22.5 x EPS x BVPS)
  graham_formula     Graham (revised):  EPS x (8.5 + 2g) x 4.4 / Y, Y = local high-grade bond yield
  epv                Bruce Greenwald:   normalized EPS / cost of equity (value with zero growth)
  dcf                Two-stage discounted earnings/FCF (Morningstar / Damodaran style)
  ddm                Gordon dividend discount: D1 / (r - g)
  justified_pb       Residual-income P/B: BVPS x (ROE - g) / (r - g)
  relative_pe        Sector median P/E x EPS
  peg_fair           Peter Lynch: fair P/E = growth % (+ dividend yield %), capped
The blended fair value is the median of valid estimates (robust to one model going wild).
"""
import math

import numpy as np


def _ok(v):
    return v is not None and not (isinstance(v, float) and (math.isnan(v) or math.isinf(v))) and v > 0


def graham_number(eps, bvps):
    if not (_ok(eps) and _ok(bvps)):
        return None
    return math.sqrt(22.5 * eps * bvps)


def graham_formula(eps, growth_pct, bond_yield_pct):
    if not _ok(eps) or not bond_yield_pct:
        return None
    g = float(np.clip(growth_pct or 0, 0, 15))
    return eps * (8.5 + 2 * g) * 4.4 / bond_yield_pct


def epv(norm_eps, r_pct):
    if not _ok(norm_eps):
        return None
    return norm_eps / (r_pct / 100)


def dcf(base_cash_per_share, g1_pct, r_pct, tg_pct, years1=5, years2=5):
    """Two-stage: g1 for `years1`, then linear fade to terminal growth over `years2`, then Gordon terminal."""
    if not _ok(base_cash_per_share):
        return None
    r, tg = r_pct / 100, tg_pct / 100
    if r <= tg:
        return None
    g1 = float(np.clip(g1_pct or 0, -10, 25)) / 100
    pv, cf = 0.0, base_cash_per_share
    n = years1 + years2
    for t in range(1, n + 1):
        g = g1 if t <= years1 else g1 + (tg - g1) * (t - years1) / years2
        cf *= 1 + g
        pv += cf / (1 + r) ** t
    terminal = cf * (1 + tg) / (r - tg)
    pv += terminal / (1 + r) ** n
    return pv


def ddm(dps, g_pct, r_pct):
    if not _ok(dps):
        return None
    r, g = r_pct / 100, float(np.clip(g_pct or 0, -5, 10)) / 100
    if r <= g:
        return None
    return dps * (1 + g) / (r - g)


def justified_pb(bvps, roe_pct, g_pct, r_pct):
    if not (_ok(bvps) and roe_pct):
        return None
    r, g, roe = r_pct / 100, float(np.clip(g_pct or 0, 0, 10)) / 100, roe_pct / 100
    if r <= g or roe <= g:
        return None
    return bvps * (roe - g) / (r - g)


def relative_pe(eps, sector_pe):
    if not (_ok(eps) and _ok(sector_pe)):
        return None
    return eps * min(sector_pe, 30)


def peg_fair(eps, growth_pct, div_yield_pct=0):
    if not _ok(eps) or growth_pct is None:
        return None
    fair_pe = float(np.clip((growth_pct or 0) + (div_yield_pct or 0), 5, 25))
    return eps * fair_pe


def fair_value(inputs, settings):
    """inputs: eps, norm_eps, bvps, growth_pct, dps, roe_pct, sector_pe, div_yield_pct, fcf_ps (optional).
    Returns dict with each model's value, blended fair value and buy zones."""
    r = settings["cost_of_equity_pct"]
    tg = settings["terminal_growth_pct"]
    rf = settings["risk_free_pct"]
    eps = inputs.get("eps")
    norm_eps = inputs.get("norm_eps") or eps
    g = inputs.get("growth_pct")
    g_dcf = None if g is None else float(np.clip(g, -5, 20))
    cash_base = inputs.get("fcf_ps") if _ok(inputs.get("fcf_ps")) else norm_eps
    models = {
        "Graham Number": graham_number(eps, inputs.get("bvps")),
        "Graham Formula": graham_formula(norm_eps, g, rf),
        "Earnings Power Value": epv(norm_eps, r),
        "DCF (2-stage)": dcf(cash_base, g_dcf if g_dcf is not None else tg, r, tg),
        "Dividend Discount": ddm(inputs.get("dps"), min(g or 0, tg) if g is not None else tg, r),
        "Justified P/B (ROE)": justified_pb(inputs.get("bvps"), inputs.get("roe_pct"), min(g or tg, tg), r),
        "Sector P/E": relative_pe(norm_eps, inputs.get("sector_pe")),
        "Lynch PEGY": peg_fair(norm_eps, g, inputs.get("div_yield_pct")),
    }
    vals = [v for v in models.values() if _ok(v)]
    if not vals:
        return {"models": models, "fair_value": None}
    # Discard extreme outliers (beyond 3x / 1/3 of median) before final median
    med = float(np.median(vals))
    trimmed = [v for v in vals if med / 3 <= v <= med * 3] or vals
    fv = float(np.median(trimmed))
    mos = settings["margin_of_safety_pct"] / 100
    zones = {
        "strong_buy_below": round(fv * (1 - mos - 0.10), 2),
        "buy_below": round(fv * (1 - mos), 2),
        "accumulate_below": round(fv * 0.90, 2),
        "fair_value": round(fv, 2),
        "overvalued_above": round(fv * 1.20, 2),
    }
    return {"models": {k: (round(v, 2) if _ok(v) else None) for k, v in models.items()},
            "fair_value": round(fv, 2), "low": round(min(trimmed), 2), "high": round(max(trimmed), 2),
            "zones": zones, "n_models": len(trimmed)}


def verdict(price, fv_result):
    """Morningstar-style star rating and plain-language verdict from price vs fair value."""
    fv = fv_result.get("fair_value")
    if not fv or not price:
        return {"stars": None, "label": "ডেটা অপর্যাপ্ত", "upside_pct": None}
    ratio = price / fv
    if ratio <= 0.60:
        stars, label = 5, "অত্যন্ত অবমূল্যায়িত — শক্তিশালী কেনার জোন"
    elif ratio <= 0.80:
        stars, label = 4, "অবমূল্যায়িত — কেনার জোন (মার্জিন অব সেফটি আছে)"
    elif ratio <= 1.05:
        stars, label = 3, "ন্যায্য দামের কাছাকাছি — ধাপে ধাপে জমানো যায়"
    elif ratio <= 1.25:
        stars, label = 2, "কিছুটা অতিমূল্যায়িত — অপেক্ষা করুন"
    else:
        stars, label = 1, "অতিমূল্যায়িত — নতুন কেনা এড়িয়ে চলুন"
    return {"stars": stars, "label": label, "upside_pct": round((fv / price - 1) * 100, 1), "price_to_fv": round(ratio, 2)}
