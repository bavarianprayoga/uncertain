"""Ranges for how far an exchange rate is likely to move, built only from past rates."""

import numpy as np
import pandas as pd
from arch import arch_model
from pandas.tseries.holiday import AbstractHolidayCalendar, EasterMonday, GoodFriday, Holiday
from pandas.tseries.offsets import CustomBusinessDay

CURRENCIES = {
    "AUD": "Australian dollar", "BRL": "Brazilian real", "CAD": "Canadian dollar", "CHF": "Swiss franc",
    "CNY": "Chinese yuan", "CZK": "Czech koruna", "DKK": "Danish krone", "EUR": "Euro", "GBP": "British pound",
    "HKD": "Hong Kong dollar", "HUF": "Hungarian forint", "IDR": "Indonesian rupiah", "ILS": "Israeli shekel",
    "INR": "Indian rupee", "JPY": "Japanese yen", "KRW": "South Korean won", "MXN": "Mexican peso",
    "MYR": "Malaysian ringgit", "NOK": "Norwegian krone", "NZD": "New Zealand dollar", "PHP": "Philippine peso",
    "PLN": "Polish zloty", "RON": "Romanian leu", "SEK": "Swedish krona", "SGD": "Singapore dollar",
    "THB": "Thai baht", "TRY": "Turkish lira", "USD": "US dollar", "ZAR": "South African rand",
}
METHODS = ["Fixed", "Weighted average", "GARCH"]
FIRST_TEST_YEAR = 2010
WARMUP = 60  # skip the first days, before the volatility estimates settle


class EcbHolidays(AbstractHolidayCalendar):
    rules = [
        Holiday("New Year's Day", month=1, day=1), GoodFriday, EasterMonday, Holiday("Labour Day", month=5, day=1),
        Holiday("Christmas Day", month=12, day=25), Holiday("Boxing Day", month=12, day=26),
    ]


TRADING_DAY = CustomBusinessDay(calendar=EcbHolidays())


def pair_rate(euro_rates, base, quote):
    """How much `quote` one unit of `base` buys, from the ECB's rates against the euro."""
    rates = euro_rates.assign(EUR=1.0)
    return (rates[quote] / rates[base]).dropna()


def daily_moves(rate):
    return 100 * np.log(rate).diff().dropna()  # in percent


def future_move(moves, days):
    return moves.rolling(days).sum().shift(-days)


def estimate_variance(moves, max_days, methods=METHODS, train_until=None):
    """Variance of the total move over the next 1 to `max_days` days, as estimated on each day."""
    days = np.arange(1, max_days + 1)
    variance = {}
    if "Fixed" in methods:
        variance["Fixed"] = pd.DataFrame(np.outer(np.ones(len(moves)), days), moves.index, days)
    if "Weighted average" in methods:
        daily = (moves ** 2).ewm(alpha=0.06, adjust=False).mean()
        variance["Weighted average"] = pd.DataFrame(np.outer(daily, days), moves.index, days)
    if "GARCH" in methods:
        # Scaled up by 100 because the fitting can silently fail when moves are tiny.
        garch = arch_model(moves * 100, mean="Zero", vol="GARCH", p=1, q=1, dist="t", rescale=False)
        fit = garch.fit(last_obs=train_until, disp="off")  # learns only from days before train_until
        total = fit.forecast(horizon=max_days, start=0, reindex=False).variance.cumsum(axis=1) / 100 ** 2
        variance["GARCH"] = total.set_axis(days, axis=1)
    return variance


def forecast(moves, max_days, confidence=0.8):
    """GARCH ranges, in percent, for 1 to `max_days` trading days after the last day in `moves`."""
    variance = estimate_variance(moves, max_days, ["GARCH"])["GARCH"]
    tail = (1 - confidence) / 2
    rows = []
    for days in range(1, max_days + 1):
        volatility = np.sqrt(variance[days])
        low, high = (future_move(moves, days) / volatility).iloc[WARMUP:].quantile([tail, 1 - tail])
        rows.append((low * volatility.iloc[-1], high * volatility.iloc[-1]))
    dates = pd.date_range(moves.index[-1], periods=max_days + 1, freq=TRADING_DAY)[1:]
    return pd.DataFrame(rows, index=dates, columns=["low", "high"])


def backtest(moves, horizons, confidence=0.8, methods=METHODS, years=None):
    """The range each method would have given on every past day, next to what really happened."""
    tail = (1 - confidence) / 2
    ranges = []
    for year in years or range(FIRST_TEST_YEAR, moves.index[-1].year + 1):
        days = moves.index[moves.index.year == year]
        start = moves.index.get_loc(days[0])
        variance = estimate_variance(moves[:days[-1]], max(horizons), methods, train_until=days[0])
        for horizon in horizons:
            actual = future_move(moves, horizon)
            for method in methods:
                volatility = np.sqrt(variance[method][horizon])
                # Stop `horizon` days early: later outcomes were not known yet when the year began.
                past = (actual / volatility).iloc[WARMUP:start - horizon]
                low, high = past.quantile([tail, 1 - tail])
                ranges.append(pd.DataFrame({
                    "horizon": horizon, "method": method, "actual": actual[days],
                    "low": low * volatility[days], "high": high * volatility[days],
                }))
    return pd.concat(ranges)


def evaluate(moves, ranges, confidence=0.8):
    """Mark which ranges held, and whether the market was calm, normal or volatile at the time."""
    results = ranges.dropna().copy()
    results["held"] = results.actual.between(results.low, results.high)
    miss = (results.low - results.actual).clip(lower=0) + (results.actual - results.high).clip(lower=0)
    results["score"] = (results.high - results.low) + miss * 2 / (1 - confidence)
    recent = moves.rolling(20).std()[lambda s: s.index.year >= ranges.index[0].year]
    period = pd.qcut(recent, 3, labels=["Calm", "Normal", "Volatile"])
    results["period"] = period.reindex(results.index).values
    return results
