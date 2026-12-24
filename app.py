import io
import random
from pathlib import Path

import numpy as np
import pandas as pd
import plotly.graph_objects as go
import requests
import streamlit as st

from model import CURRENCIES, backtest, daily_moves, evaluate, forecast, pair_rate

SAVED_RATES = Path(__file__).parent / "data" / "ecb_rates.csv"
API = "https://api.frankfurter.dev/v2/providers/ecb/rates.csv"
TIME_FRAMES = {"1 day": 1, "1 week": 5, "2 weeks": 10, "1 month": 21}  # in trading days
CONFIDENCE = {"50%": 0.5, "80%": 0.8, "95%": 0.95}
FIRST_REPLAY_DAY = pd.Timestamp("2010-01-04")


@st.cache_data(ttl="1h", show_spinner="Loading rates...")
def load_rates():
    """Saved ECB rates, topped up with the days published since."""
    saved = pd.read_csv(SAVED_RATES, parse_dates=["date"], index_col="date")
    params = {"base": "EUR", "quotes": ",".join(saved.columns), "from": f"{saved.index[-1]:%Y-%m-%d}"}
    try:
        response = requests.get(API, params=params, timeout=15)
        response.raise_for_status()
    except requests.RequestException:  # the free API has no uptime guarantee
        return saved, False
    new = pd.read_csv(io.StringIO(response.text), parse_dates=["date"]).pivot(index="date", columns="quote", values="rate")
    rates = pd.concat([saved, new])
    return rates[~rates.index.duplicated(keep="last")], True


@st.cache_data(show_spinner="Testing...")
def track_record(moves, days, confidence):
    return evaluate(moves, backtest(moves, [days], confidence, methods=["GARCH"]), confidence)


def number(value):
    return f"{value:,.{0 if value >= 1000 else 2 if value >= 1 else 6}f}"


def date(day):
    return f"{day.day} {day:%B %Y}"


def show(fig, height, top):
    fig.update_layout(height=height, margin=dict(l=0, r=0, t=top, b=0), hovermode="x unified", showlegend=False)
    fig.update_xaxes(showgrid=False)
    st.plotly_chart(fig, width="stretch", config={"displayModeBar": False})


def range_chart(before, ranges, after):
    """The rate so far in grey, then the range and what happened next in color."""
    start = before.iloc[-1:]
    day, now = start.index[0], start.iloc[0]
    low = pd.concat([start, now * np.exp(ranges.low / 100)])
    high = pd.concat([start, now * np.exp(ranges.high / 100)])
    after = pd.concat([start, after])
    value = "%{y:,.5~g}"
    fig = go.Figure()
    fig.add_scatter(x=high.index, y=high, mode="lines", line_width=0, name="High", hovertemplate=value)
    fig.add_scatter(x=low.index, y=low, mode="lines", line_width=0, name="Low", hovertemplate=value,
                    fill="tonexty", fillcolor=WASH)
    fig.add_scatter(x=before.index, y=before, mode="lines", line=dict(color=SOFT, width=2), name="Rate", hovertemplate=value)
    fig.add_scatter(x=after.index, y=after, mode="lines", line=dict(color=BLUE, width=3), name="After", hovertemplate=value)
    fig.add_vline(day, line=dict(color=INK, width=2))
    fig.add_scatter(x=[day], y=[now], mode="markers", hoverinfo="skip", marker=dict(color=INK, size=12))
    fig.add_annotation(x=day, y=1, yref="paper", xanchor="right", yanchor="bottom", showarrow=False,
                       text=f"{date(day)}: <b>{number(now)}</b>", font=dict(color=INK, size=14))
    fig.update_yaxes(zeroline=False, tickformat=",", gridcolor=LINE)
    show(fig, 500, top=30)


st.set_page_config(page_title="Uncertain", page_icon=":material/contrast:", layout="wide")
dark = st.context.theme.type == "dark"
PAGE, INK, SOFT, LINE = ("#191919", "#ececec", "#a6a6a6", "#2e2e2e") if dark else ("#e4e4e4", "#161616", "#525252", "#d0d0d0")
BLUE, WASH = ("#5b93f0", "rgba(91,147,240,0.35)") if dark else ("#2f6fdb", "rgba(47,111,219,0.3)")
st.html(f"""<style>
.stMainBlockContainer {{ max-width: 100rem; padding: 2rem 2.5rem; word-spacing: 0.12em; }}
button, input {{ word-spacing: inherit; }}
h1, h2 {{ letter-spacing: -0.035em !important; line-height: 1 !important; padding: 0 0 0.5rem !important; }}
[data-testid="stWidgetLabel"] p, .stButton p {{ font-weight: 600; }}
[data-testid="stButtonGroup"] button {{ padding-inline: 0.65rem; }}
.stButton button {{ border-color: {INK}; background: none; }}
.stButton button[kind="primary"] {{ background: {INK}; color: {PAGE}; }}
[data-testid="stCaptionContainer"], [data-testid="stCaptionContainer"] a {{ color: {SOFT} !important; opacity: 1; }}
@media (max-width: 40rem) {{ .stMainBlockContainer {{ padding: 1.25rem 1rem; }} }}
</style>""")

euro_rates, up_to_date = load_rates()
first_day, last_day = FIRST_REPLAY_DAY.date(), euro_rates.index[-1].date()
if "day" not in st.session_state:
    st.session_state.day = last_day


def random_day():
    st.session_state.day = random.choice(euro_rates[FIRST_REPLAY_DAY:].index).date()


def latest_day():
    st.session_state.day = last_day


page = st.container(horizontal=True, gap="large")
controls, viewer = page.container(width=304), page.container(width="stretch")

with controls:
    st.title("Uncertain", anchor=False)
    names = list(CURRENCIES)
    amount = st.number_input("Amount", min_value=1, value=1000, step=100)
    base = st.selectbox("From", names, index=names.index("EUR"), format_func=lambda c: f"{c} - {CURRENCIES[c]}")
    others = [c for c in names if c != base]
    quote = st.selectbox("To", others, index=others.index("USD") if base != "USD" else others.index("EUR"),
                         format_func=lambda c: f"{c} - {CURRENCIES[c]}")
    time_frame = st.segmented_control("Time frame", list(TIME_FRAMES), default="2 weeks", required=True)
    sureness = st.segmented_control("Confidence", list(CONFIDENCE), default="80%", required=True)
    st.date_input("Day", key="day", min_value=first_day, max_value=last_day)
    with st.container(horizontal=True):
        st.button("Random day", on_click=random_day, type="primary")
        st.button("Latest day", on_click=latest_day)
    if not up_to_date:
        st.warning(f"Offline: rates up to {date(last_day)}")
    st.caption("European Central Bank rates via [Frankfurter](https://frankfurter.dev). "
               "[Source on GitHub](https://github.com/bavarianprayoga/uncertain).")

days, confidence = TIME_FRAMES[time_frame], CONFIDENCE[sureness]
rate = pair_rate(euro_rates, base, quote)
moves = daily_moves(rate)
worth = amount * rate

with viewer:
    before = worth[:pd.Timestamp(st.session_state.day)]
    after = worth[before.index[-1]:].iloc[1:days + 1]
    ranges = forecast(moves[:before.index[-1]], days, confidence)
    low, high = before.iloc[-1] * np.exp(ranges.iloc[-1] / 100)[["low", "high"]]
    st.header(f"{number(low)} to {number(high)} {quote}", anchor=False)
    outcome = ""
    if len(after) == days:
        outcome = f": {number(after.iloc[-1])}, {'inside' if low <= after.iloc[-1] <= high else 'outside'} the range"
    st.caption(date(ranges.index[-1]) + outcome)
    range_chart(before[-(3 * days + 10):], ranges, after)

    results = track_record(moves, days, confidence)
    held = results.groupby("period", observed=True).held.mean() * 100
    by_year = results.groupby(results.index.year).held.mean() * 100
    st.markdown(f"**{sureness} ranges held {results.held.mean() * 100:.0f}% of the time**")
    st.caption(", ".join(f"{period} {share:.0f}%" for period, share in held.items()))
    fig = go.Figure(go.Bar(x=by_year.index, y=by_year, name="Held", hovertemplate="%{y:.0f}%", marker=dict(color=SOFT, opacity=0.5)))
    fig.add_hline(confidence * 100, line=dict(color=INK, width=2))
    fig.update_xaxes(dtick=2)
    fig.update_yaxes(range=[0, 100], tickvals=[0, confidence * 100], ticksuffix="%", showgrid=False)
    show(fig, 110, top=5)
