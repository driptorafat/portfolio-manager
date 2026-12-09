"""Central settings. Values can be overridden from the app's Settings page (stored in the DB)."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# On the server (Render) DATA_DIR=/data is a persistent disk; locally it is ./data
DATA_DIR = Path(os.environ.get("DATA_DIR") or ROOT / "data")
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "dse_advisor.sqlite"
REPORTS_DIR = DATA_DIR / "reports"
REPORTS_DIR.mkdir(exist_ok=True)
UPLOADS_DIR = DATA_DIR / "uploads"
UPLOADS_DIR.mkdir(exist_ok=True)

DSE_BASE = "https://www.dse.com.bd"
USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
REQUEST_PAUSE_SEC = 0.35  # be polite to the exchange's servers

# Defaults (editable in Settings)
DEFAULTS = {
    "capital_bdt": 500000.0,          # trading capital
    "risk_per_trade_pct": 1.0,        # % of capital risked per trade (stop distance x qty)
    "max_position_pct": 15.0,         # max % of capital in one stock
    "min_avg_turnover_mn": 10.0,      # liquidity filter: 20-day average traded value (BDT mn) = 1 crore
    "cost_of_equity_pct": 15.0,       # required return for DCF / DDM in BDT terms
    "risk_free_pct": 11.0,            # ~10y BD govt bond yield
    "terminal_growth_pct": 5.0,       # long-run nominal growth
    "margin_of_safety_pct": 30.0,     # buy only below fair value x (1 - MOS)
    "brokerage_pct": 0.40,            # round-trip-ish commission + fees per side (approx.)
    "exclude_categories": "Z",        # DSE categories to exclude (comma separated)
    "anthropic_model": "claude-opus-5-5",
}

MARKET_OPEN = "10:00"
MARKET_CLOSE = "14:20"
