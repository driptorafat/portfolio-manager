"""Writes the daily scan as a standalone HTML report (data/reports/YYYY-MM-DD.html)."""
import html

import pandas as pd

from .config import REPORTS_DIR

CSS = """body{font-family:-apple-system,'Noto Sans Bengali',sans-serif;max-width:1200px;margin:24px auto;padding:0 16px;color:#111;background:#fff}
table{border-collapse:collapse;width:100%;font-size:13px;margin:8px 0 24px}th,td{border:1px solid #ddd;padding:5px 8px;text-align:left}
th{background:#f3f4f6}h1{font-size:22px}h2{font-size:18px;margin-top:28px}.box{padding:10px 14px;border-radius:8px;background:#eef2ff}
.muted{color:#666;font-size:12px}@media (prefers-color-scheme:dark){body{background:#111;color:#eee}th{background:#222}td,th{border-color:#333}.box{background:#1e1b4b}}"""


def write_daily_report(res):
    d = res["date"]
    reg = res["regime"]
    trade_rows = [{"Code": p["code"], "Score": p["score"], "Setup": p["best"]["strategy"], "Close": p["close"],
                   "Entry": p["best"]["entry"], "Stop": p["best"]["stop"], "Target1": p["best"]["target1"],
                   "Target2": p["best"]["target2"], "R:R": p["best"]["rr"], "Qty": p["qty"], "RS": p["rs"]}
                  for p in res["trading"][:20]]
    lt = res["longterm"]
    lt_html = ""
    if isinstance(lt, pd.DataFrame) and not lt.empty:
        cols = ["code", "name", "sector", "price", "fair_value", "upside", "stars", "pe", "roe", "div_yield", "qvm", "timing"]
        lt_html = lt[cols].head(25).round(2).to_html(index=False, escape=True)
    alerts = "".join(f"<li>{html.escape(str(a))}</li>" for a in res.get("alerts", []))
    doc = f"""<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>DSE Daily Report {d}</title><style>{CSS}</style></head><body>
<h1>DSE দৈনিক রিপোর্ট — {d}</h1>
<div class="box"><b>বাজার:</b> {html.escape(reg.get('label', ''))}<br>{'<br>'.join(html.escape(n) for n in reg.get('notes', []))}</div>
{f'<h2>🔔 অ্যালার্ট</h2><ul>{alerts}</ul>' if alerts else ''}
<h2>📈 সেরা ট্রেডিং সেটআপ</h2>{pd.DataFrame(trade_rows).to_html(index=False) if trade_rows else '<p>আজ কোনো সেটআপ নেই।</p>'}
<h2>🏦 সেরা লং-টার্ম কোম্পানি</h2>{lt_html or '<p>ডেটা নেই।</p>'}
<p class="muted">স্বয়ংক্রিয় নিয়মভিত্তিক বিশ্লেষণ — লাইসেন্সপ্রাপ্ত বিনিয়োগ পরামর্শ নয়।</p></body></html>"""
    path = REPORTS_DIR / f"{d}.html"
    path.write_text(doc, encoding="utf-8")
    return path
