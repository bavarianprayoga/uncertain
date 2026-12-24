# Uncertain

How far could a currency move?

[![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/bavarianprayoga/uncertain/blob/master/currency_ranges.ipynb)

Nobody can reliably say which way an exchange rate will go. But it is possible to say **how far it is likely to move**, and to check how often that turns out right.

Pick any two of 29 currencies, an amount and a time frame. The app shows the range the rate is likely to stay in, how often ranges like it have held for that pair since 2010, and what it would have said on any past day.

![The app showing the likely range for 1,000 euros in US dollars](images/app.png)

## Run the app

```
pip install -r requirements.txt
streamlit run app.py
```

It fetches the latest European Central Bank rates when it starts, and falls back to the saved ones if it can't.

## Does it work?

An 80% range should hold about 80% of the time, in calm and volatile markets alike. The [notebook](currency_ranges.ipynb) tests this on every trading day since 2010, for 28 currencies against the US dollar.

![How often the 80% range held for each currency, for a fixed range and for GARCH](images/results_by_currency.png)

- **Ranges that adapt to recent volatility hold up.** Split by currency, time frame and market mood, 88% of GARCH's results landed between 75% and 85%. For a fixed-width range, only 29% did.
- **GARCH is only slightly better than a much simpler method.** Against a weighted average of recent moves, it was clearly better in 43 of 84 comparisons and worse in 5, but the typical gain is under 1%.
- **Predicting direction didn't work.** Tested on days it had never seen, LightGBM got the direction right 50.8% of the time. Its average error was worse than saying "no change" for all 28 currencies.
- **Some currencies are harder.** The Malaysian ringgit and the Chinese yuan are the weakest. The app shows the track record for each pair, so you can judge for yourself.

## How it's tested

Every range is built using only what was known on that day: the model is refitted each January on earlier data, then used for the year ahead. The notebook also replaces the "future" with random numbers and confirms that no earlier range changes.

That check is there because of a mistake in the first version of this project, which predicted direction and tested itself on days it had already trained on. It showed 62-71% accuracy on real currency pairs. It also showed about 75% on pure random noise, which nobody can predict. It was certain and wrong. This version tells you how unsure it is, which is where the name comes from. The old code is still in the git history (`026a71e`).

## What's here

| File | What it does |
|---|---|
| `app.py` | The app |
| `model.py` | Builds and tests the ranges, for both the app and the notebook |
| `currency_ranges.ipynb` | The full test, with results |
| `data/ecb_rates.csv` | Daily rates against the euro, April 2005 to December 2026 |

Rates come from the European Central Bank, via [Frankfurter](https://frankfurter.dev). Rates between two other currencies are calculated from their euro rates. These are reference rates, not what a bank or card would charge. This is a learning project, not financial advice.
