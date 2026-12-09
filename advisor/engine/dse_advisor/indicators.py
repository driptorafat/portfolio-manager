"""Technical indicators (pure pandas/numpy, no TA-Lib dependency)."""
import numpy as np
import pandas as pd


def sma(s, n):
    return s.rolling(n, min_periods=n).mean()


def ema(s, n):
    return s.ewm(span=n, adjust=False, min_periods=n).mean()


def rsi(close, n=14):
    d = close.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False, min_periods=n).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False, min_periods=n).mean()
    rs = up / dn.replace(0, np.nan)
    return (100 - 100 / (1 + rs)).fillna(100)


def macd(close, fast=12, slow=26, signal=9):
    m = ema(close, fast) - ema(close, slow)
    s = m.ewm(span=signal, adjust=False).mean()
    return m, s, m - s


def true_range(df):
    pc = df["close"].shift()
    return pd.concat([df["high"] - df["low"], (df["high"] - pc).abs(), (df["low"] - pc).abs()], axis=1).max(axis=1)


def atr(df, n=14):
    return true_range(df).ewm(alpha=1 / n, adjust=False, min_periods=n).mean()


def bollinger(close, n=20, k=2.0):
    m = sma(close, n)
    sd = close.rolling(n, min_periods=n).std()
    return m - k * sd, m, m + k * sd


def adx(df, n=14):
    up = df["high"].diff()
    dn = -df["low"].diff()
    plus_dm = np.where((up > dn) & (up > 0), up, 0.0)
    minus_dm = np.where((dn > up) & (dn > 0), dn, 0.0)
    tr = true_range(df)
    atr_ = tr.ewm(alpha=1 / n, adjust=False, min_periods=n).mean()
    pdi = 100 * pd.Series(plus_dm, index=df.index).ewm(alpha=1 / n, adjust=False, min_periods=n).mean() / atr_
    mdi = 100 * pd.Series(minus_dm, index=df.index).ewm(alpha=1 / n, adjust=False, min_periods=n).mean() / atr_
    dx = 100 * (pdi - mdi).abs() / (pdi + mdi).replace(0, np.nan)
    return dx.ewm(alpha=1 / n, adjust=False, min_periods=n).mean(), pdi, mdi


def obv(df):
    sign = np.sign(df["close"].diff()).fillna(0)
    return (sign * df["volume"]).cumsum()


def mfi(df, n=14):
    tp = (df["high"] + df["low"] + df["close"]) / 3
    mf = tp * df["volume"]
    pos = mf.where(tp > tp.shift(), 0.0).rolling(n).sum()
    neg = mf.where(tp < tp.shift(), 0.0).rolling(n).sum()
    return 100 - 100 / (1 + pos / neg.replace(0, np.nan))


def stochastic(df, k=14, d=3):
    ll = df["low"].rolling(k).min()
    hh = df["high"].rolling(k).max()
    kline = 100 * (df["close"] - ll) / (hh - ll).replace(0, np.nan)
    return kline, kline.rolling(d).mean()


def supertrend(df, n=10, mult=3.0):
    a = atr(df, n)
    hl2 = (df["high"] + df["low"]) / 2
    upper = (hl2 + mult * a).values
    lower = (hl2 - mult * a).values
    close = df["close"].values
    trend = np.ones(len(df))
    fu, fl = upper.copy(), lower.copy()
    for i in range(1, len(df)):
        if np.isnan(upper[i]):
            continue
        fu[i] = upper[i] if (upper[i] < fu[i - 1] or close[i - 1] > fu[i - 1]) else fu[i - 1]
        fl[i] = lower[i] if (lower[i] > fl[i - 1] or close[i - 1] < fl[i - 1]) else fl[i - 1]
        if close[i] > fu[i - 1]:
            trend[i] = 1
        elif close[i] < fl[i - 1]:
            trend[i] = -1
        else:
            trend[i] = trend[i - 1]
    line = np.where(trend == 1, fl, fu)
    return pd.Series(line, index=df.index), pd.Series(trend, index=df.index)


def enrich(df):
    """Adds the standard indicator columns used by strategies and charts."""
    if df.empty:
        return df
    df = df.copy()
    c = df["close"]
    for n in (10, 20, 50, 150, 200):
        df[f"sma{n}"] = sma(c, n)
    df["ema9"] = ema(c, 9)
    df["ema21"] = ema(c, 21)
    df["rsi14"] = rsi(c, 14)
    df["rsi2"] = rsi(c, 2)
    df["macd"], df["macd_sig"], df["macd_hist"] = macd(c)
    df["atr14"] = atr(df, 14)
    df["bb_lo"], df["bb_mid"], df["bb_hi"] = bollinger(c)
    df["adx14"], df["pdi"], df["mdi"] = adx(df)
    df["obv"] = obv(df)
    df["mfi14"] = mfi(df)
    df["vol_avg20"] = df["volume"].rolling(20).mean()
    df["val_avg20"] = df["value_mn"].rolling(20).mean() if "value_mn" in df else np.nan
    df["hh20"] = df["high"].rolling(20).max()
    df["hh55"] = df["high"].rolling(55).max()
    df["ll10"] = df["low"].rolling(10).min()
    df["ll20"] = df["low"].rolling(20).min()
    df["hi52"] = df["high"].rolling(250, min_periods=120).max()
    df["lo52"] = df["low"].rolling(250, min_periods=120).min()
    df["st_line"], df["st_dir"] = supertrend(df)
    df["ret_1m"] = c.pct_change(21)
    df["ret_3m"] = c.pct_change(63)
    df["ret_6m"] = c.pct_change(126)
    df["ret_12m"] = c.pct_change(250)
    df["volatility"] = c.pct_change().rolling(60).std() * np.sqrt(250)
    return df
