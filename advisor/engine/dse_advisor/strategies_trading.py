"""Short/medium-term trading strategies, adapted to DSE (no short selling, T+2 settlement, circuit breakers).

Each strategy looks at the latest bar of an enriched price frame and returns a Setup or None.
Sources of the rules (well-known, published systems):
  * Minervini "Trend Template" / SEPA (Trade Like a Stock Market Wizard)
  * Turtle / Donchian channel breakout (Richard Dennis), Darvas box
  * Connors RSI(2) mean reversion (Short Term Trading Strategies That Work)
  * Trend pullback to 21-EMA (O'Neil / swing trading playbooks)
  * MACD + ADX trend confirmation (Appel, Wilder)
  * Bollinger squeeze breakout (John Bollinger)
  * Supertrend flip (ATR trailing trend)
  * OBV accumulation divergence (Granville)
  * 52-week-high momentum (George & Hwang 2004)
"""
from dataclasses import asdict, dataclass, field

import numpy as np


@dataclass
class Setup:
    strategy: str
    name_bn: str
    style: str          # "breakout" | "pullback" | "mean_reversion" | "momentum"
    entry: float
    stop: float
    target1: float
    target2: float
    strength: float     # 0..1
    reasons: list = field(default_factory=list)

    @property
    def risk(self):
        return max(self.entry - self.stop, 1e-9)

    def to_dict(self):
        d = asdict(self)
        d["rr"] = round((self.target1 - self.entry) / self.risk, 2)
        d["risk_pct"] = round(100 * self.risk / self.entry, 2)
        return d


def _plan(entry, stop, atr, r_mult=(2.0, 3.0), max_stop_pct=0.10):
    stop = max(stop, entry * (1 - max_stop_pct))   # never risk more than ~10% on a swing trade
    stop = min(stop, entry - 0.5 * atr) if atr and not np.isnan(atr) else stop
    risk = entry - stop
    return round(entry, 2), round(stop, 2), round(entry + r_mult[0] * risk, 2), round(entry + r_mult[1] * risk, 2)


def trend_template(df):
    """Minervini Stage-2 trend template — a filter more than a trigger."""
    x = df.iloc[-1]
    if np.isnan(x.get("sma200", np.nan)):
        return False, []
    sma200_1m = df["sma200"].iloc[-22] if len(df) > 22 else np.nan
    checks = [
        (x.close > x.sma150 and x.close > x.sma200, "দাম ১৫০ ও ২০০ দিনের গড়ের উপরে"),
        (x.sma150 > x.sma200, "১৫০-দিনের গড় > ২০০-দিনের গড়"),
        (not np.isnan(sma200_1m) and x.sma200 > sma200_1m, "২০০-দিনের গড় অন্তত ১ মাস ধরে ঊর্ধ্বমুখী"),
        (x.sma50 > x.sma150 and x.close > x.sma50, "৫০-দিনের গড় > ১৫০ ও দাম ৫০-দিনের উপরে"),
        (x.close >= 1.25 * x.lo52, "৫২-সপ্তাহের নিম্ন থেকে ২৫%+ উপরে"),
        (x.close >= 0.75 * x.hi52, "৫২-সপ্তাহের সর্বোচ্চের ২৫% এর মধ্যে"),
    ]
    ok = all(c for c, _ in checks)
    return ok, [t for c, t in checks if c]


def s_minervini(df):
    ok, reasons = trend_template(df)
    if not ok:
        return None
    x = df.iloc[-1]
    # Volatility contraction: last 10-day range tighter than the prior 40-day range
    rng10 = (df["high"].iloc[-10:].max() - df["low"].iloc[-10:].min()) / x.close
    rng40 = (df["high"].iloc[-50:-10].max() - df["low"].iloc[-50:-10].min()) / x.close
    pivot = df["high"].iloc[-11:-1].max()
    tight = rng10 < 0.6 * rng40
    near_pivot = x.close >= 0.97 * pivot
    if not (tight or x.close > pivot):
        return None
    entry = max(pivot * 1.005, x.close) if near_pivot else pivot * 1.005
    e, s, t1, t2 = _plan(entry, min(x.ll10, entry * 0.92), x.atr14, (2.5, 4.0), 0.08)
    if tight:
        reasons.append(f"ভোলাটিলিটি সংকোচন (VCP): ১০ দিনের রেঞ্জ {rng10:.1%} বনাম আগের {rng40:.1%}")
    reasons.append(f"পিভট {pivot:.2f} এর উপরে ভলিউমসহ ক্লোজ হলে এন্ট্রি")
    return Setup("Minervini SEPA / VCP", "মিনারভিনি ট্রেন্ড টেমপ্লেট (স্টেজ-২)", "breakout", e, s, t1, t2,
                 0.9 if tight else 0.75, reasons)


def s_donchian(df):
    x, p = df.iloc[-1], df.iloc[-2]
    if np.isnan(p.hh55) or x.vol_avg20 == 0:
        return None
    vol_ratio = x.volume / x.vol_avg20 if x.vol_avg20 else 0
    if x.close > p.hh55 and vol_ratio >= 1.5 and x.close > x.sma50:
        e, s, t1, t2 = _plan(x.close, x.close - 2 * x.atr14, x.atr14)
        return Setup("Turtle 55-day Breakout", "টার্টল/ডারভাস ৫৫-দিনের ব্রেকআউট", "breakout", e, s, t1, t2,
                     min(1.0, 0.5 + vol_ratio / 6),
                     [f"৫৫ দিনের সর্বোচ্চ ({p.hh55:.2f}) ভেঙেছে", f"ভলিউম গড়ের {vol_ratio:.1f} গুণ",
                      "স্টপ: ২×ATR; ২০-দিনের নিম্ন ভাঙলে ট্রেইলিং এক্সিট"])
    return None


def s_pullback(df):
    x = df.iloc[-1]
    if np.isnan(x.sma200) or np.isnan(x.ema21):
        return None
    uptrend = x.close > x.sma50 > x.sma200 and x.adx14 > 18
    touched = df["low"].iloc[-3:].min() <= x.ema21 * 1.01
    bounce = x.close > x.ema21 and x.close > df["close"].iloc[-2]
    if uptrend and touched and bounce and 40 <= x.rsi14 <= 65:
        e, s, t1, t2 = _plan(x.close, min(df["low"].iloc[-5:].min(), x.sma50) * 0.99, x.atr14)
        return Setup("Trend Pullback to 21-EMA", "আপট্রেন্ডে ২১-EMA তে পুলব্যাক", "pullback", e, s, t1, t2, 0.75,
                     ["৫০ > ২০০ দিনের গড় — শক্তিশালী আপট্রেন্ড", f"ADX {x.adx14:.0f} — ট্রেন্ড সক্রিয়",
                      "২১-EMA ছুঁয়ে আবার উপরে ক্লোজ", f"RSI {x.rsi14:.0f} — অতিরিক্ত কেনা নয়"])
    return None


def s_rsi2(df):
    x = df.iloc[-1]
    if np.isnan(x.sma200):
        return None
    if x.close > x.sma200 and x.rsi2 < 10 and x.close < x.sma10:
        e, s, _, _ = _plan(x.close, x.close - 2.5 * x.atr14, x.atr14)
        t1 = round(max(x.sma10, e + (e - s)), 2)
        return Setup("Connors RSI(2) Mean Reversion", "কনর্স RSI-2 মিন রিভার্সন", "mean_reversion", e, s, t1,
                     round(t1 + (e - s), 2), 0.6,
                     [f"RSI(2) = {x.rsi2:.1f} (<10) — স্বল্পমেয়াদে অতিরিক্ত বিক্রি", "দীর্ঘমেয়াদি আপট্রেন্ডে (২০০-দিনের উপরে)",
                      "১০-দিনের গড়ের উপরে ক্লোজ হলে লাভ তুলে নিন (সাধারণত ৩–৭ দিন)"])
    return None


def s_macd_adx(df):
    x, p = df.iloc[-1], df.iloc[-2]
    crossed = p.macd <= p.macd_sig and x.macd > x.macd_sig
    if crossed and x.macd > 0 and x.adx14 > 20 and x.pdi > x.mdi and x.close > x.sma50:
        e, s, t1, t2 = _plan(x.close, x.close - 2 * x.atr14, x.atr14)
        return Setup("MACD Cross + ADX", "MACD ক্রসওভার + ADX ট্রেন্ড", "momentum", e, s, t1, t2, 0.65,
                     ["শূন্যরেখার উপরে MACD সিগন্যাল লাইন অতিক্রম করেছে", f"ADX {x.adx14:.0f}, +DI > −DI"])
    return None


def s_bb_squeeze(df):
    x = df.iloc[-1]
    bw = (df["bb_hi"] - df["bb_lo"]) / df["bb_mid"]
    if bw.iloc[-130:].dropna().empty:
        return None
    squeeze = bw.iloc[-6:-1].min() <= bw.iloc[-130:].quantile(0.15)
    if squeeze and x.close > x.bb_hi and x.volume > 1.3 * x.vol_avg20:
        e, s, t1, t2 = _plan(x.close, x.bb_mid, x.atr14)
        return Setup("Bollinger Squeeze Breakout", "বলিঙ্গার স্কুইজ ব্রেকআউট", "breakout", e, s, t1, t2, 0.7,
                     ["৬ মাসের মধ্যে সবচেয়ে সংকুচিত ব্যান্ড, এখন উপরের ব্যান্ড ভেঙেছে", "ভলিউম গড়ের উপরে"])
    return None


def s_supertrend(df):
    x, p = df.iloc[-1], df.iloc[-2]
    if p.st_dir == -1 and x.st_dir == 1 and x.close > x.sma50:
        e, s, t1, t2 = _plan(x.close, x.st_line, x.atr14)
        return Setup("Supertrend Flip", "সুপারট্রেন্ড বুলিশ ফ্লিপ", "momentum", e, s, t1, t2, 0.55,
                     ["সুপারট্রেন্ড (10, 3) বেয়ারিশ থেকে বুলিশ", "সুপারট্রেন্ড লাইনই ট্রেইলিং স্টপ"])
    return None


def s_obv_accum(df):
    x = df.iloc[-1]
    if len(df) < 60:
        return None
    obv_new_high = x.obv >= df["obv"].iloc[-60:].max()
    price_below_high = x.close < 0.95 * df["high"].iloc[-60:].max()
    if obv_new_high and price_below_high and x.close > x.sma50 and x.mfi14 < 80:
        e, s, t1, t2 = _plan(x.close, x.ll20, x.atr14)
        return Setup("OBV Accumulation", "OBV অ্যাকিউমুলেশন (স্মার্ট মানি)", "breakout", e, s, t1, t2, 0.55,
                     ["OBV ৬০-দিনের সর্বোচ্চে কিন্তু দাম এখনো নিচে — নীরবে কেনা হচ্ছে", "৬০-দিনের সর্বোচ্চ দাম ভাঙলে নিশ্চিত"])
    return None


def s_52w_high(df):
    x = df.iloc[-1]
    if np.isnan(x.hi52):
        return None
    if x.close >= 0.98 * x.hi52 and x.ret_6m > 0.15 and x.close > x.sma50:
        e, s, t1, t2 = _plan(x.close, max(x.sma50, x.close - 2.5 * x.atr14), x.atr14)
        return Setup("52-Week High Momentum", "৫২-সপ্তাহের সর্বোচ্চ মোমেন্টাম", "momentum", e, s, t1, t2, 0.6,
                     [f"৫২-সপ্তাহের সর্বোচ্চের ২% এর মধ্যে ({x.hi52:.2f})", f"৬ মাসে রিটার্ন {x.ret_6m:.0%}"])
    return None


STRATEGIES = [s_minervini, s_donchian, s_pullback, s_rsi2, s_macd_adx, s_bb_squeeze, s_supertrend, s_obv_accum, s_52w_high]


def technical_rating(df):
    """TradingView-style summary: counts bullish/bearish votes from MAs and oscillators. Returns (-1..1, label, votes)."""
    x = df.iloc[-1]
    votes = []
    for n in ("sma10", "sma20", "sma50", "sma200", "ema9", "ema21"):
        v = x.get(n)
        if v is not None and not np.isnan(v):
            votes.append(1 if x.close > v else -1)
    if not np.isnan(x.rsi14):
        votes.append(1 if x.rsi14 < 30 else (-1 if x.rsi14 > 70 else (1 if x.rsi14 > 50 else -1)))
    if not np.isnan(x.macd):
        votes.append(1 if x.macd > x.macd_sig else -1)
    if not np.isnan(x.adx14):
        votes.append((1 if x.pdi > x.mdi else -1) if x.adx14 > 20 else 0)
    votes.append(int(x.st_dir))
    if not np.isnan(x.mfi14):
        votes.append(1 if x.mfi14 < 20 else (-1 if x.mfi14 > 80 else 0))
    score = float(np.mean(votes)) if votes else 0.0
    if score > 0.5:
        label = "Strong Buy / জোরালো কেনা"
    elif score > 0.1:
        label = "Buy / কেনা"
    elif score < -0.5:
        label = "Strong Sell / জোরালো বিক্রি"
    elif score < -0.1:
        label = "Sell / বিক্রি"
    else:
        label = "Neutral / নিরপেক্ষ"
    return score, label


def exit_signals(df, entry_price=None):
    """Checks an open long position for exit / risk-management signals."""
    x = df.iloc[-1]
    sig = []
    if x.st_dir == -1:
        sig.append("সুপারট্রেন্ড বেয়ারিশ — ট্রেইলিং স্টপ হিট")
    if not np.isnan(x.sma50) and x.close < x.sma50 and df["close"].iloc[-2] >= df["sma50"].iloc[-2]:
        sig.append("৫০-দিনের গড়ের নিচে ক্লোজ — মধ্যমেয়াদি দুর্বলতা")
    if not np.isnan(x.sma200) and x.close < x.sma200:
        sig.append("২০০-দিনের গড়ের নিচে — দীর্ঘমেয়াদি ডাউনট্রেন্ড")
    if x.rsi14 > 80:
        sig.append(f"RSI {x.rsi14:.0f} — অতিরিক্ত কেনা, আংশিক লাভ তুলুন")
    if entry_price and x.close < entry_price * 0.92:
        sig.append("এন্ট্রি থেকে ৮%+ লোকসান — O'Neil নিয়মে কাট-লস")
    return sig


def evaluate(df):
    """Run all strategies on an enriched frame. Returns list of Setup dicts."""
    if df is None or len(df) < 60:
        return []
    out = []
    for f in STRATEGIES:
        try:
            s = f(df)
        except Exception:  # noqa: BLE001 — skip a strategy on bad data
            s = None
        if s and s.entry > s.stop:
            out.append(s.to_dict())
    return out


def position_size(entry, stop, capital, risk_pct, max_pos_pct, regime_mult=1.0):
    """Fixed-fractional sizing (Van Tharp): risk a fixed % of capital between entry and stop."""
    risk_amt = capital * risk_pct / 100 * regime_mult
    per_share = max(entry - stop, 1e-9)
    qty = int(risk_amt / per_share)
    qty = min(qty, int(capital * max_pos_pct / 100 / entry))
    return max(qty, 0)
