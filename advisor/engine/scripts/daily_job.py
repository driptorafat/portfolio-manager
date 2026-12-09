"""Run by the scheduler after DSE closes: refresh data, scan, write a report."""
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from dse_advisor import db, scanner, sync, report  # noqa: E402

if __name__ == "__main__":
    full = "--full" in sys.argv
    print(f"[{datetime.now():%Y-%m-%d %H:%M}] daily job start", flush=True)
    sync.daily_update(full=full)
    res = scanner.run_daily()
    path = report.write_daily_report(res)
    print(f"report: {path}", flush=True)
