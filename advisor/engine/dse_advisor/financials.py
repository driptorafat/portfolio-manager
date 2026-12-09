"""Uploaded financial statements -> ratios, scores, yearly comparison, valuation and an advisor-style report.

Accepted inputs
  * Excel/CSV in the template layout (fields as rows, periods as columns) — or periods as rows
  * PDF annual/quarterly reports -> extracted by Claude (ai.py) into the same fields
  * Manual entry in the app's table editor
All money fields must use ONE consistent unit per company (e.g. BDT million). Per-share fields are in BDT.
"""
import io
import math
import re

import numpy as np
import pandas as pd

from . import valuation

FIELDS = [
    # key, Bangla/English label, group
    ("revenue", "Revenue / বিক্রয় আয়", "Income"),
    ("cogs", "Cost of Goods Sold / বিক্রিত পণ্যের ব্যয়", "Income"),
    ("gross_profit", "Gross Profit / মোট মুনাফা", "Income"),
    ("sga", "Admin + Selling Expenses / প্রশাসনিক ও বিক্রয় ব্যয়", "Income"),
    ("operating_profit", "Operating Profit (EBIT) / পরিচালন মুনাফা", "Income"),
    ("finance_cost", "Finance Cost / সুদ ব্যয়", "Income"),
    ("other_income", "Other / Non-operating Income / অন্যান্য আয়", "Income"),
    ("profit_before_tax", "Profit Before Tax / করপূর্ব মুনাফা", "Income"),
    ("tax", "Income Tax / আয়কর", "Income"),
    ("net_profit", "Net Profit (to owners) / নিট মুনাফা", "Income"),
    ("depreciation", "Depreciation & Amortization / অবচয়", "Income"),
    ("eps", "EPS (BDT) / শেয়ারপ্রতি আয়", "Per share"),
    ("dps", "Cash Dividend per Share (BDT) / শেয়ারপ্রতি নগদ লভ্যাংশ", "Per share"),
    ("stock_dividend_pct", "Stock Dividend % / বোনাস শেয়ার %", "Per share"),
    ("nav_ps", "NAV per Share (BDT) / শেয়ারপ্রতি সম্পদমূল্য", "Per share"),
    ("shares", "Shares Outstanding / শেয়ার সংখ্যা (same unit scale as money ÷ BDT)", "Per share"),
    ("price", "Share Price at Period End (BDT) / বছরশেষে দাম", "Per share"),
    ("total_assets", "Total Assets / মোট সম্পদ", "Balance"),
    ("current_assets", "Current Assets / চলতি সম্পদ", "Balance"),
    ("cash", "Cash & Equivalents / নগদ", "Balance"),
    ("receivables", "Trade Receivables / প্রাপ্য", "Balance"),
    ("inventory", "Inventory / মজুদ", "Balance"),
    ("ppe", "Property, Plant & Equipment (net) / স্থায়ী সম্পদ", "Balance"),
    ("total_liabilities", "Total Liabilities / মোট দায়", "Balance"),
    ("current_liabilities", "Current Liabilities / চলতি দায়", "Balance"),
    ("short_term_debt", "Short-term Borrowings / স্বল্পমেয়াদি ঋণ", "Balance"),
    ("long_term_debt", "Long-term Borrowings / দীর্ঘমেয়াদি ঋণ", "Balance"),
    ("total_equity", "Shareholders' Equity / মালিকানা স্বত্ব", "Balance"),
    ("retained_earnings", "Retained Earnings / সংরক্ষিত আয়", "Balance"),
    ("operating_cash_flow", "Net Operating Cash Flow / পরিচালন নগদ প্রবাহ", "Cash flow"),
    ("capex", "Capital Expenditure (positive number) / মূলধনী ব্যয়", "Cash flow"),
    ("dividends_paid", "Dividends Paid (positive) / প্রদত্ত লভ্যাংশ", "Cash flow"),
]
FIELD_KEYS = [f[0] for f in FIELDS]
LABELS = {f[0]: f[1] for f in FIELDS}
LABELS["fcf"] = "Free Cash Flow / ফ্রি ক্যাশ ফ্লো"

# Common aliases that appear in Bangladeshi annual reports -> our keys (used for messy spreadsheets)
ALIASES = {
    "revenue": ["revenue", "turnover", "net sales", "sales", "net revenue", "total revenue", "gross revenue"],
    "cogs": ["cost of goods sold", "cost of sales", "cogs", "cost of revenue"],
    "gross_profit": ["gross profit"],
    "sga": ["administrative", "selling", "sg&a", "operating expenses", "distribution"],
    "operating_profit": ["operating profit", "profit from operations", "ebit", "operating income"],
    "finance_cost": ["finance cost", "financial expense", "interest expense", "finance expense"],
    "other_income": ["other income", "non-operating income", "finance income"],
    "profit_before_tax": ["profit before tax", "pbt", "profit before income tax"],
    "tax": ["income tax", "tax expense", "tax"],
    "net_profit": ["net profit", "profit after tax", "profit for the year", "net income", "pat"],
    "depreciation": ["depreciation"],
    "eps": ["eps", "earnings per share", "basic eps"],
    "dps": ["dps", "dividend per share", "cash dividend per share"],
    "stock_dividend_pct": ["stock dividend", "bonus share"],
    "nav_ps": ["nav per share", "navps", "net asset value per share", "book value per share"],
    "shares": ["shares outstanding", "number of shares", "no. of shares", "shares"],
    "price": ["price", "market price", "closing price"],
    "total_assets": ["total assets"],
    "current_assets": ["current assets", "total current assets"],
    "cash": ["cash and cash equivalents", "cash & cash equivalents", "cash"],
    "receivables": ["trade receivables", "accounts receivable", "receivables", "trade and other receivables"],
    "inventory": ["inventories", "inventory", "stock in trade"],
    "ppe": ["property, plant and equipment", "property plant and equipment", "ppe", "fixed assets"],
    "total_liabilities": ["total liabilities"],
    "current_liabilities": ["current liabilities", "total current liabilities"],
    "short_term_debt": ["short term loan", "short-term borrowings", "short term borrowings", "bank overdraft"],
    "long_term_debt": ["long term loan", "long-term borrowings", "long term borrowings", "term loan"],
    "total_equity": ["total equity", "shareholders' equity", "shareholders equity", "equity attributable"],
    "retained_earnings": ["retained earnings"],
    "operating_cash_flow": ["net cash from operating", "operating cash flow", "net cash generated from operating", "cash flows from operating"],
    "capex": ["capital expenditure", "acquisition of property", "purchase of property", "capex"],
    "dividends_paid": ["dividend paid", "dividends paid"],
}


def template_frame(periods=None):
    periods = periods or ["2021", "2022", "2023", "2024", "2025"]
    df = pd.DataFrame({"field": FIELD_KEYS, "label": [LABELS[k] for k in FIELD_KEYS]})
    for p in periods:
        df[p] = np.nan
    return df


def template_bytes(fmt="xlsx", periods=None):
    df = template_frame(periods)
    buf = io.BytesIO()
    if fmt == "csv":
        buf.write(df.to_csv(index=False).encode("utf-8-sig"))
    else:
        with pd.ExcelWriter(buf, engine="openpyxl") as xw:
            df.to_excel(xw, index=False, sheet_name="financials")
            pd.DataFrame({"Instructions / নির্দেশনা": [
                "প্রতিটি কলাম একটি বছর (যেমন 2024) বা কোয়ার্টার (যেমন 2024-Q3)।",
                "সব টাকার অঙ্ক একই এককে দিন (যেমন মিলিয়ন টাকা)। শেয়ার সংখ্যাও সেই স্কেলে (মিলিয়ন শেয়ার)।",
                "EPS, DPS, NAV per share, price — টাকায় (শেয়ারপ্রতি)।",
                "Capex ও Dividends paid ধনাত্মক সংখ্যা হিসেবে দিন।",
                "যা জানা নেই খালি রাখুন — বিশ্লেষণ যতটুকু ডেটা আছে ততটুকু করবে।",
            ]}).to_excel(xw, index=False, sheet_name="README")
    return buf.getvalue()


def _match_field(label):
    s = str(label).strip().lower()
    if s in FIELD_KEYS:
        return s
    for k, als in ALIASES.items():
        for a in als:
            if s == a or s.startswith(a):
                return k
    for k, als in ALIASES.items():
        for a in als:
            if len(a) > 4 and a in s:
                return k
    return None


_PERIOD_RE = re.compile(r"^(19|20)\d{2}([-_ ]?(Q[1-4]|H[12]|9M))?$", re.I)


def _to_num(v):
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return np.nan
    if isinstance(v, (int, float, np.number)):
        return float(v)
    s = str(v).strip().replace(",", "").replace("৳", "").replace("Tk", "")
    neg = s.startswith("(") and s.endswith(")")
    s = s.strip("()")
    try:
        return -float(s) if neg else float(s)
    except ValueError:
        return np.nan


def parse_table(df):
    """Accepts template-style (fields as rows) or periods-as-rows frames. Returns frame indexed by period with FIELD_KEYS columns."""
    df = df.copy()
    df.columns = [str(c).strip() for c in df.columns]
    period_cols = [c for c in df.columns if _PERIOD_RE.match(c.replace(".0", ""))]
    if period_cols:
        key_col = "field" if "field" in df.columns else df.columns[0]
        out = {}
        for _, row in df.iterrows():
            k = _match_field(row[key_col]) or (_match_field(row["label"]) if "label" in df.columns else None)
            if not k:
                continue
            for p in period_cols:
                v = _to_num(row[p])
                if not np.isnan(v):
                    out.setdefault(p.replace(".0", "").upper().replace(" ", "-").replace("_", "-"), {})[k] = v
        res = pd.DataFrame(out).T
    else:
        pcol = df.columns[0]
        res = pd.DataFrame(index=df[pcol].astype(str).str.replace(".0", "", regex=False))
        for c in df.columns[1:]:
            k = _match_field(c)
            if k:
                res[k] = [_to_num(v) for v in df[c]]
    res = res.reindex(columns=FIELD_KEYS)
    res = res.dropna(how="all")
    res.index.name = "period"
    return res.sort_index()


def read_upload(name, data):
    if name.lower().endswith(".csv"):
        return parse_table(pd.read_csv(io.BytesIO(data)))
    xl = pd.ExcelFile(io.BytesIO(data))
    frames = [parse_table(xl.parse(s)) for s in xl.sheet_names if s.lower() != "readme"]
    frames = [f for f in frames if not f.empty]
    if not frames:
        return pd.DataFrame(columns=FIELD_KEYS)
    out = frames[0]
    for f in frames[1:]:
        out = out.combine_first(f)
    return out


def pdf_text(data, max_pages=400):
    import pdfplumber
    parts = []
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for i, page in enumerate(pdf.pages[:max_pages]):
            t = page.extract_text() or ""
            parts.append(f"\n--- page {i + 1} ---\n{t}")
    return "".join(parts)


# ------------------------------------------------------------------ analytics
def _fill_derived(f):
    f = f.copy()
    g = lambda k: f[k] if k in f else pd.Series(np.nan, index=f.index)  # noqa: E731
    f["gross_profit"] = g("gross_profit").fillna(g("revenue") - g("cogs"))
    f["cogs"] = g("cogs").fillna(g("revenue") - g("gross_profit"))
    f["total_liabilities"] = g("total_liabilities").fillna(g("total_assets") - g("total_equity"))
    f["total_equity"] = g("total_equity").fillna(g("total_assets") - g("total_liabilities"))
    f["total_debt"] = g("short_term_debt").fillna(0) + g("long_term_debt").fillna(0)
    f.loc[g("short_term_debt").isna() & g("long_term_debt").isna(), "total_debt"] = np.nan
    f["shares"] = g("shares").fillna(g("net_profit") / g("eps"))
    f["eps"] = g("eps").fillna(g("net_profit") / g("shares"))
    f["nav_ps"] = g("nav_ps").fillna(g("total_equity") / g("shares"))
    f["fcf"] = g("operating_cash_flow") - g("capex").abs()
    f["ebitda"] = g("operating_profit") + g("depreciation")
    return f


def ratios(raw):
    f = _fill_derived(raw)
    r = pd.DataFrame(index=f.index)
    avg = lambda k: (f[k] + f[k].shift()) / 2  # noqa: E731
    eq_avg = avg("total_equity").fillna(f["total_equity"])
    ta_avg = avg("total_assets").fillna(f["total_assets"])
    r["Revenue"] = f["revenue"]
    r["Net Profit"] = f["net_profit"]
    r["EPS"] = f["eps"]
    r["NAV/share"] = f["nav_ps"]
    r["DPS"] = f["dps"]
    r["Gross Margin %"] = 100 * f["gross_profit"] / f["revenue"]
    r["Operating Margin %"] = 100 * f["operating_profit"] / f["revenue"]
    r["Net Margin %"] = 100 * f["net_profit"] / f["revenue"]
    r["ROE %"] = 100 * f["net_profit"] / eq_avg
    r["ROA %"] = 100 * f["net_profit"] / ta_avg
    tax_rate = (f["tax"] / f["profit_before_tax"]).clip(0, 0.5).fillna(0.275)
    invested = f["total_equity"] + f["total_debt"].fillna(0) - f["cash"].fillna(0)
    r["ROIC %"] = 100 * f["operating_profit"] * (1 - tax_rate) / invested.where(invested > 0)
    r["Current Ratio"] = f["current_assets"] / f["current_liabilities"]
    r["Quick Ratio"] = (f["current_assets"] - f["inventory"].fillna(0)) / f["current_liabilities"]
    r["Debt/Equity"] = f["total_debt"] / f["total_equity"]
    r["Liabilities/Equity"] = f["total_liabilities"] / f["total_equity"]
    r["Interest Coverage"] = f["operating_profit"] / f["finance_cost"].where(f["finance_cost"] > 0)
    r["Asset Turnover"] = f["revenue"] / ta_avg
    r["Receivable Days"] = 365 * f["receivables"] / f["revenue"]
    r["Inventory Days"] = 365 * f["inventory"] / f["cogs"]
    r["Operating Cash Flow"] = f["operating_cash_flow"]
    r["Free Cash Flow"] = f["fcf"]
    r["FCF Margin %"] = 100 * f["fcf"] / f["revenue"]
    r["OCF / Net Profit"] = f["operating_cash_flow"] / f["net_profit"].where(f["net_profit"] > 0)
    r["Accruals % Assets"] = 100 * (f["net_profit"] - f["operating_cash_flow"]) / f["total_assets"]
    r["Capex / Depreciation"] = f["capex"].abs() / f["depreciation"].where(f["depreciation"] > 0)
    r["Payout %"] = 100 * f["dps"] / f["eps"].where(f["eps"] > 0)
    r["Revenue Growth %"] = 100 * f["revenue"].pct_change(fill_method=None)
    r["Net Profit Growth %"] = 100 * f["net_profit"].pct_change(fill_method=None)
    r["EPS Growth %"] = 100 * f["eps"].pct_change(fill_method=None)
    r["NAV Growth %"] = 100 * f["nav_ps"].pct_change(fill_method=None)
    if f["price"].notna().any():
        r["P/E"] = f["price"] / f["eps"].where(f["eps"] > 0)
        r["P/B"] = f["price"] / f["nav_ps"].where(f["nav_ps"] > 0)
        r["Dividend Yield %"] = 100 * f["dps"] / f["price"]
    return r.replace([np.inf, -np.inf], np.nan), f


def cagr_table(f, keys=("revenue", "net_profit", "eps", "nav_ps", "operating_cash_flow", "fcf", "dps")):
    n = len(f)
    windows = [w for w in (3, 5, 10, 15, 20) if w < n] + [n - 1]
    windows = sorted(set(w for w in windows if w >= 1))
    rows = {}
    for k in keys:
        if k not in f:
            continue
        s = f[k]
        row = {}
        for w in windows:
            a, b = s.iloc[-1 - w], s.iloc[-1]
            row[f"{w}Y"] = round(((b / a) ** (1 / w) - 1) * 100, 1) if (a and b and a > 0 and b > 0) else None
        rows[LABELS.get(k, k)] = row
    return pd.DataFrame(rows).T


def piotroski(f):
    """Full 9-point Piotroski F-score per period (needs current and prior period)."""
    out = {}
    idx = list(f.index)
    for i in range(1, len(idx)):
        c, p = f.loc[idx[i]], f.loc[idx[i - 1]]
        def val(s, k):
            v = s.get(k)
            return None if v is None or (isinstance(v, float) and np.isnan(v)) else v
        roa = lambda s: (val(s, "net_profit") / val(s, "total_assets")) if (val(s, "net_profit") is not None and val(s, "total_assets")) else None  # noqa: E731
        lev = lambda s: (val(s, "long_term_debt") or 0) / val(s, "total_assets") if val(s, "total_assets") else None  # noqa: E731
        cr = lambda s: val(s, "current_assets") / val(s, "current_liabilities") if (val(s, "current_assets") and val(s, "current_liabilities")) else None  # noqa: E731
        gm = lambda s: val(s, "gross_profit") / val(s, "revenue") if (val(s, "gross_profit") is not None and val(s, "revenue")) else None  # noqa: E731
        at = lambda s: val(s, "revenue") / val(s, "total_assets") if (val(s, "revenue") and val(s, "total_assets")) else None  # noqa: E731
        tests = {
            "ROA > 0": (roa(c) > 0) if roa(c) is not None else None,
            "Operating CF > 0": (val(c, "operating_cash_flow") > 0) if val(c, "operating_cash_flow") is not None else None,
            "ROA improved": (roa(c) > roa(p)) if (roa(c) is not None and roa(p) is not None) else None,
            "CFO > Net income (quality)": (val(c, "operating_cash_flow") > val(c, "net_profit")) if (val(c, "operating_cash_flow") is not None and val(c, "net_profit") is not None) else None,
            "Leverage fell": (lev(c) <= lev(p)) if (lev(c) is not None and lev(p) is not None) else None,
            "Current ratio improved": (cr(c) > cr(p)) if (cr(c) and cr(p)) else None,
            "No new shares issued": (val(c, "shares") <= val(p, "shares") * 1.001) if (val(c, "shares") and val(p, "shares")) else None,
            "Gross margin improved": (gm(c) > gm(p)) if (gm(c) is not None and gm(p) is not None) else None,
            "Asset turnover improved": (at(c) > at(p)) if (at(c) and at(p)) else None,
        }
        known = {k: v for k, v in tests.items() if v is not None}
        out[idx[i]] = {"score": sum(bool(v) for v in known.values()), "tested": len(known), "tests": tests}
    return out


def altman_z(f):
    """Altman Z''-score for emerging markets / non-manufacturers (works for DSE companies)."""
    out = {}
    for p, s in f.iterrows():
        ta, tl = s.get("total_assets"), s.get("total_liabilities")
        if not ta or np.isnan(ta) or not tl or np.isnan(tl):
            continue
        wc = (s.get("current_assets") or np.nan) - (s.get("current_liabilities") or np.nan)
        x1 = wc / ta
        x2 = (s.get("retained_earnings") if not np.isnan(s.get("retained_earnings", np.nan)) else 0) / ta
        x3 = s.get("operating_profit", np.nan) / ta
        x4 = s.get("total_equity", np.nan) / tl
        if any(np.isnan(v) for v in (x1, x3, x4)):
            continue
        z = 3.25 + 6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * x4
        zone = "নিরাপদ" if z > 5.85 else ("ধূসর অঞ্চল" if z > 4.35 else "বিপদ অঞ্চল")
        out[p] = {"z": round(z, 2), "zone": zone}
    return out


def beneish(f):
    """Beneish M-score (8-variable) — probability of earnings manipulation. > -1.78 = red flag."""
    out = {}
    idx = list(f.index)
    for i in range(1, len(idx)):
        c, p = f.loc[idx[i]], f.loc[idx[i - 1]]
        try:
            dsri = (c.receivables / c.revenue) / (p.receivables / p.revenue)
            gmi = ((p.revenue - p.cogs) / p.revenue) / ((c.revenue - c.cogs) / c.revenue)
            aqi = (1 - (c.current_assets + c.ppe) / c.total_assets) / (1 - (p.current_assets + p.ppe) / p.total_assets)
            sgi = c.revenue / p.revenue
            depi = (p.depreciation / (p.depreciation + p.ppe)) / (c.depreciation / (c.depreciation + c.ppe))
            sgai = (c.sga / c.revenue) / (p.sga / p.revenue)
            lvgi = (c.total_liabilities / c.total_assets) / (p.total_liabilities / p.total_assets)
            tata = (c.net_profit - c.operating_cash_flow) / c.total_assets
        except (ZeroDivisionError, TypeError, AttributeError):
            continue
        vals = [dsri, gmi, aqi, sgi, depi, sgai, lvgi, tata]
        if any(v is None or np.isnan(v) or np.isinf(v) for v in vals):
            continue
        m = -4.84 + 0.92 * dsri + 0.528 * gmi + 0.404 * aqi + 0.892 * sgi + 0.115 * depi - 0.172 * sgai + 4.679 * tata - 0.327 * lvgi
        out[idx[i]] = {"m": round(m, 2), "flag": m > -1.78}
    return out


def common_size(f):
    cs = pd.DataFrame(index=f.index)
    for k in ("cogs", "gross_profit", "sga", "operating_profit", "finance_cost", "tax", "net_profit"):
        if k in f:
            cs[LABELS[k] + " (% রাজস্ব)"] = 100 * f[k] / f["revenue"]
    for k in ("cash", "receivables", "inventory", "ppe", "current_assets", "total_liabilities", "total_equity"):
        if k in f:
            cs[LABELS[k] + " (% মোট সম্পদ)"] = 100 * f[k] / f["total_assets"]
    return cs.replace([np.inf, -np.inf], np.nan)


def ttm_from_quarters(q):
    """Builds trailing-twelve-month flows from quarterly rows (index like 2024-Q1). Balance items = latest."""
    if len(q) < 4:
        return None
    flows = ["revenue", "cogs", "gross_profit", "sga", "operating_profit", "finance_cost", "other_income",
             "profit_before_tax", "tax", "net_profit", "depreciation", "eps", "operating_cash_flow", "capex", "dividends_paid", "dps"]
    last4 = q.iloc[-4:]
    t = q.iloc[-1].copy()
    for k in flows:
        if k in last4 and last4[k].notna().all():
            t[k] = last4[k].sum()
    return t


def yoy_comparison(r, cols=None):
    """Long table: metric x period with value and change vs previous period."""
    cols = cols or [c for c in r.columns if not c.endswith("Growth %")]
    t = r[cols].T
    chg = r[cols].pct_change(fill_method=None).T * 100
    return t, chg.replace([np.inf, -np.inf], np.nan)


# ------------------------------------------------------------------ valuation + report
def valuation_from_statements(f, r, settings, price=None, sector_pe=None):
    last = f.iloc[-1]
    eps_s = f["eps"].dropna()
    eps = eps_s.iloc[-1] if not eps_s.empty else None
    norm_eps = float(eps_s.iloc[-5:].mean()) if not eps_s.empty else None
    rev_c = _cagr_series(f["revenue"])
    eps_c = _cagr_series(f["eps"])
    gs = [g for g in (rev_c, eps_c) if g is not None]
    growth = float(np.clip(min(gs), -10, 20)) if gs else None
    fcf_ps = None
    if "fcf" in f and f["shares"].notna().any():
        fcf_ps_series = (f["fcf"] / f["shares"]).dropna()
        if len(fcf_ps_series):
            fcf_ps = float(fcf_ps_series.iloc[-3:].mean())
    roe_s = r["ROE %"].dropna()
    roe = float(roe_s.iloc[-5:].mean()) if not roe_s.empty else None
    dps = last.get("dps") if not np.isnan(last.get("dps", np.nan)) else None
    price = price or (last.get("price") if not np.isnan(last.get("price", np.nan)) else None)
    inputs = {"eps": eps, "norm_eps": norm_eps, "bvps": last.get("nav_ps"), "growth_pct": growth,
              "dps": dps, "roe_pct": roe, "sector_pe": sector_pe, "fcf_ps": fcf_ps if (fcf_ps and fcf_ps > 0) else None,
              "div_yield_pct": (dps / price * 100) if (dps and price) else 0}
    fv = valuation.fair_value(inputs, settings)
    return inputs, fv, valuation.verdict(price, fv), price


def _cagr_series(s):
    s = s.dropna()
    if len(s) < 3 or s.iloc[0] <= 0 or s.iloc[-1] <= 0:
        return None
    return ((s.iloc[-1] / s.iloc[0]) ** (1 / (len(s) - 1)) - 1) * 100


def _fmt(v, d=1, suf=""):
    if v is None or (isinstance(v, float) and (np.isnan(v) or np.isinf(v))):
        return "—"
    return f"{v:,.{d}f}{suf}"


def _trend_word(s):
    s = s.dropna()
    if len(s) < 3:
        return "পর্যাপ্ত ইতিহাস নেই"
    slope = np.polyfit(range(len(s)), s.values, 1)[0]
    rel = slope / (abs(s.mean()) or 1)
    if rel > 0.03:
        return "ঊর্ধ্বমুখী"
    if rel < -0.03:
        return "নিম্নমুখী"
    return "স্থিতিশীল"


def advisor_report(code, f, r, settings, price=None, sector_pe=None, dse_profile=None):
    """Rule-based, advisor-style narrative (Markdown, Bangla). Returns (markdown, summary_dict)."""
    inputs, fv, verdict, price = valuation_from_statements(f, r, settings, price, sector_pe)
    pio = piotroski(f)
    alt = altman_z(f)
    ben = beneish(f)
    cg = cagr_table(f)
    last_p = f.index[-1]
    lr = r.iloc[-1]
    n = len(f)
    score = 0
    strengths, risks, actions = [], [], []

    def add(cond, good, bad, w=1):
        nonlocal score
        if cond is None:
            return
        if cond:
            strengths.append(good)
            score += w
        elif bad:
            risks.append(bad)
            score -= w

    roe_avg = r["ROE %"].dropna().iloc[-5:].mean() if r["ROE %"].notna().any() else None
    add(None if roe_avg is None or np.isnan(roe_avg) else roe_avg >= 15,
        f"উচ্চ ও টেকসই ROE (গড় {_fmt(roe_avg)}%) — মূলধন দক্ষভাবে ব্যবহার হচ্ছে (Buffett এর মানদণ্ড ≥১৫%)",
        f"ROE গড় {_fmt(roe_avg)}% — খরচ-অব-ইকুইটি ({settings['cost_of_equity_pct']}%) এর নিচে হলে মূল্য সৃষ্টি হচ্ছে না", 2)
    rev_c = _cagr_series(f["revenue"])
    add(None if rev_c is None else rev_c > 8, f"রাজস্ব বার্ষিক {_fmt(rev_c)}% হারে বেড়েছে",
        f"রাজস্ব প্রবৃদ্ধি দুর্বল ({_fmt(rev_c)}% CAGR)")
    eps_c = _cagr_series(f["eps"])
    add(None if eps_c is None else eps_c > 8, f"EPS বার্ষিক {_fmt(eps_c)}% হারে বেড়েছে",
        f"EPS প্রবৃদ্ধি দুর্বল/ঋণাত্মক ({_fmt(eps_c)}% CAGR)", 2)
    nm = r["Net Margin %"].dropna()
    if len(nm) >= 3:
        diff = nm.iloc[-1] - nm.iloc[:-1].mean()
        add(None if abs(diff) < 0.5 else diff > 0, f"নিট মার্জিন উন্নত হচ্ছে ({_fmt(nm.iloc[-1])}% বনাম গড় {_fmt(nm.iloc[:-1].mean())}%)",
            f"নিট মার্জিন সংকুচিত ({_fmt(nm.iloc[-1])}% বনাম গড় {_fmt(nm.iloc[:-1].mean())}%) — খরচ চাপ বা মূল্য প্রতিযোগিতা")
    de = lr.get("Debt/Equity")
    add(None if de is None or np.isnan(de) else de < 0.5, f"ঋণ কম (D/E {_fmt(de, 2)})", f"ঋণের চাপ বেশি (D/E {_fmt(de, 2)})", 2)
    ic = lr.get("Interest Coverage")
    if ic is not None and not np.isnan(ic):
        add(ic > 4, f"সুদ পরিশোধ ক্ষমতা ভালো (কভারেজ {_fmt(ic)}x)", f"সুদ কভারেজ দুর্বল ({_fmt(ic)}x) — সুদের হার বাড়লে মুনাফা ঝুঁকিতে")
    ocf_ni = r["OCF / Net Profit"].dropna().iloc[-3:].mean() if r["OCF / Net Profit"].notna().any() else None
    add(None if ocf_ni is None or np.isnan(ocf_ni) else ocf_ni >= 0.9,
        f"আয়ের মান ভালো — পরিচালন নগদ প্রবাহ নিট মুনাফার {_fmt(ocf_ni, 2)} গুণ",
        f"আয়ের মান প্রশ্নবিদ্ধ — নগদ প্রবাহ নিট মুনাফার মাত্র {_fmt(ocf_ni, 2)} গুণ (কাগুজে মুনাফা?)", 2)
    fcf = f["fcf"].dropna()
    if len(fcf):
        add(fcf.iloc[-3:].mean() > 0, "ধারাবাহিকভাবে ফ্রি ক্যাশ ফ্লো ইতিবাচক", "ফ্রি ক্যাশ ফ্লো ঋণাত্মক — প্রবৃদ্ধির জন্য ঋণ/শেয়ারের ওপর নির্ভরশীল")
    cr = lr.get("Current Ratio")
    if cr is not None and not np.isnan(cr):
        add(cr >= 1.2, f"স্বল্পমেয়াদি তারল্য পর্যাপ্ত (কারেন্ট রেশিও {_fmt(cr, 2)})", f"তারল্য সংকটের ঝুঁকি (কারেন্ট রেশিও {_fmt(cr, 2)})")
    if f["shares"].notna().sum() >= 2:
        sh = f["shares"].dropna()
        dil = (sh.iloc[-1] / sh.iloc[0] - 1) * 100
        add(dil < 15, "শেয়ার সংখ্যা মোটামুটি স্থির — ডাইলিউশন কম", f"শেয়ার সংখ্যা {_fmt(dil)}% বেড়েছে (বোনাস/রাইট) — প্রতি শেয়ারে আয় কমে যায়")
    if pio:
        lp = pio[list(pio)[-1]]
        add(lp["score"] >= 0.6 * lp["tested"], f"Piotroski F-score {lp['score']}/{lp['tested']} — আর্থিক অবস্থা শক্তিশালী হচ্ছে",
            f"Piotroski F-score {lp['score']}/{lp['tested']} — মৌলিক অবস্থা দুর্বল হচ্ছে")
    if alt:
        la = alt[list(alt)[-1]]
        add(la["z"] > 4.35, f"Altman Z'' = {la['z']} ({la['zone']}) — দেউলিয়া ঝুঁকি কম",
            f"Altman Z'' = {la['z']} ({la['zone']}) — আর্থিক সংকটের ঝুঁকি", 2)
    if ben:
        lb = ben[list(ben)[-1]]
        if lb["flag"]:
            risks.append(f"Beneish M-score {lb['m']} (> −1.78) — হিসাব কারসাজির সম্ভাবনা; অডিটরের মতামত ও নোট পড়ুন")
            score -= 2
        else:
            strengths.append(f"Beneish M-score {lb['m']} — কারসাজির লক্ষণ নেই")
    payout = r["Payout %"].dropna()
    if len(payout):
        p_last = payout.iloc[-1]
        add(20 <= p_last <= 80, f"লভ্যাংশ নীতি টেকসই (পে-আউট {_fmt(p_last)}%)",
            f"পে-আউট {_fmt(p_last)}% — {'অতিরিক্ত, টেকসই নাও হতে পারে' if p_last > 80 else 'কম, শেয়ারহোল্ডাররা নগদ কম পাচ্ছেন'}")
    if dse_profile:
        if dse_profile.get("category") == "Z":
            risks.append("DSE তে Z ক্যাটাগরি — লেনদেন নিষ্পত্তি ধীর ও ঝুঁকি বেশি")
            score -= 3
        if (dse_profile.get("sponsor") or 100) < 30:
            risks.append(f"স্পন্সর শেয়ার {_fmt(dse_profile.get('sponsor'))}% — ৩০% এর নিচে")

    # ----- recommendation -----
    stars = verdict.get("stars")
    quality = "উচ্চ" if score >= 8 else ("মাঝারি" if score >= 3 else "নিম্ন")
    if stars is None:
        rec = "দাম/ভ্যালুয়েশন ডেটা অপর্যাপ্ত — বছরশেষের দাম বা বর্তমান দাম দিন"
    elif quality == "উচ্চ" and stars >= 4:
        rec = "**কিনুন (Buy)** — মানসম্পন্ন ব্যবসা, যুক্তিসঙ্গত মার্জিন অব সেফটিতে পাওয়া যাচ্ছে"
    elif quality == "উচ্চ" and stars == 3:
        rec = "**ধাপে ধাপে জমান (Accumulate)** — ভালো ব্যবসা, দাম ন্যায্যের কাছাকাছি; দরপতনে বেশি কিনুন"
    elif quality == "মাঝারি" and stars >= 4:
        rec = "**সতর্কভাবে কিনুন (Speculative Buy)** — সস্তা, কিন্তু মৌলিক দুর্বলতা আছে; পজিশন ছোট রাখুন"
    elif stars <= 2:
        rec = "**এড়িয়ে চলুন / মুনাফা তুলুন (Avoid/Trim)** — দাম ন্যায্য মূল্যের চেয়ে বেশি"
    else:
        rec = "**হোল্ড/পর্যবেক্ষণ (Hold/Watch)** — স্পষ্ট সুবিধা নেই, ভ্যালুয়েশন বা ফলাফলের উন্নতির অপেক্ষা করুন"
    z = fv.get("zones") or {}
    if z:
        actions += [
            f"🎯 ন্যায্য মূল্য (Fair Value): **{_fmt(fv['fair_value'], 2)} টাকা** (মডেলের পরিসর {_fmt(fv.get('low'), 2)}–{_fmt(fv.get('high'), 2)})",
            f"🟢 শক্তিশালী কেনার দাম: ≤ **{_fmt(z['strong_buy_below'], 2)}**",
            f"🟢 কেনার দাম ({settings['margin_of_safety_pct']:.0f}% মার্জিন অব সেফটি): ≤ **{_fmt(z['buy_below'], 2)}**",
            f"🟡 জমানোর জোন: ≤ {_fmt(z['accumulate_below'], 2)}",
            f"🔴 অতিমূল্যায়িত: ≥ {_fmt(z['overvalued_above'], 2)} — এখানে আংশিক মুনাফা তোলার কথা ভাবুন",
        ]
    actions += [
        "📐 পজিশন সাইজ: একটি শেয়ারে পোর্টফোলিওর ৫–১০% এর বেশি নয়; ৩ ধাপে কিনুন (৪০%/৩০%/৩০%)",
        "🔁 পুনর্মূল্যায়ন: প্রতি কোয়ার্টারের রিপোর্ট আপলোড করুন; EPS প্রবৃদ্ধি বা ROE অনুমান ভাঙলে থিসিস পুনর্বিবেচনা করুন",
        "🧾 যাচাই করুন: অডিটরের মতামত (qualified/emphasis of matter), সংশ্লিষ্ট পক্ষ লেনদেন, স্পন্সর শেয়ার বিক্রির ঘোষণা",
    ]

    md = [f"# {code} — আর্থিক উপদেষ্টা রিপোর্ট",
          f"বিশ্লেষিত সময়কাল: **{f.index[0]} – {last_p}** ({n} পিরিয়ড) · বর্তমান/শেষ দাম: **{_fmt(price, 2)} টাকা**", "",
          "## ১. সারসংক্ষেপ ও সুপারিশ",
          f"- ব্যবসার মান: **{quality}** (স্কোর {score})",
          f"- ভ্যালুয়েশন: {'★' * (stars or 0)}{'☆' * (5 - (stars or 0))} — {verdict.get('label')}"
          + (f" (সম্ভাব্য আপসাইড {verdict['upside_pct']}%)" if verdict.get("upside_pct") is not None else ""),
          f"- সুপারিশ: {rec}", "",
          "## ২. কোথায় কেনা যায় — প্রাইস জোন", *[f"- {a}" for a in actions[:5]], "",
          "## ৩. শক্তি", *([f"- ✅ {s}" for s in strengths] or ["- —"]), "",
          "## ৪. ঝুঁকি ও দুর্বলতা", *([f"- ⚠️ {s}" for s in risks] or ["- উল্লেখযোগ্য ঝুঁকি পাওয়া যায়নি (তবুও নোটগুলো পড়ুন)"]), "",
          "## ৫. প্রবৃদ্ধির ধারা",
          f"- রাজস্ব: {_trend_word(f['revenue'])}, নিট মুনাফা: {_trend_word(f['net_profit'])}, EPS: {_trend_word(f['eps'])}, "
          f"মার্জিন: {_trend_word(r['Net Margin %'])}, ROE: {_trend_word(r['ROE %'])}"]
    if not cg.empty:
        md.append("")
        md.append(cg.to_markdown() if hasattr(cg, "to_markdown") else cg.to_string())
    md += ["", "## ৬. ভ্যালুয়েশন মডেল", "| মডেল | মূল্য (টাকা) |", "|---|---|"]
    for k, v in fv.get("models", {}).items():
        md.append(f"| {k} | {_fmt(v, 2)} |")
    md += ["", f"অনুমান: প্রবৃদ্ধি {_fmt(inputs.get('growth_pct'))}%, কস্ট অব ইকুইটি {settings['cost_of_equity_pct']}%, "
           f"টার্মিনাল প্রবৃদ্ধি {settings['terminal_growth_pct']}%, স্বাভাবিক EPS {_fmt(inputs.get('norm_eps'), 2)}",
           "", "## ৭. করণীয়", *[f"- {a}" for a in actions[5:]], "",
           "> ⚖️ এটি স্বয়ংক্রিয় বিশ্লেষণ, লাইসেন্সপ্রাপ্ত বিনিয়োগ পরামর্শ নয়। সিদ্ধান্তের আগে মূল রিপোর্ট ও নিজের ঝুঁকি সক্ষমতা যাচাই করুন।"]
    summary = {"score": score, "quality": quality, "recommendation": rec, "fair_value": fv, "verdict": verdict,
               "inputs": inputs, "strengths": strengths, "risks": risks, "piotroski": pio, "altman": alt, "beneish": ben}
    return "\n".join(md), summary
