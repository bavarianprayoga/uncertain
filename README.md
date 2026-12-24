# How far could USD/IDR move?

[![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/bavarianprayoga/currencyforecast/blob/master/usd_idr_garch.ipynb)

Nobody can reliably say whether the rupiah will be stronger or weaker in two weeks. But it is possible to say **how far the rate is likely to move**, and to check how often that turns out right.

This project builds ranges that should contain the future USD/IDR rate 80% of the time, using a GARCH volatility model, and tests them on every trading day from 2010 to 2026.

![USD/IDR with the 80% range for the next 10 trading days](images/forecast.png)

## Results

![How often the 80% range held in calm, normal and volatile periods](images/how_often_ranges_held.png)

- **Ranges that adapt to recent volatility hold up.** GARCH's 80% range held between 78% and 85% of the time, in calm and volatile periods alike. A fixed-width range swung between 73% and 94%.
- **For the rupiah, GARCH only ties a much simpler method.** It beats the fixed range by 6-10% on a score that rewards narrow ranges and punishes misses. Against a weighted average of recent moves, there is no clear difference.
- **Predicting direction didn't work.** Tested on days it had never seen, LightGBM got the direction right 51.8% of the time. Always guessing "up" got 52.3%.

### Other currencies

The same code, unchanged, on eight more currencies against the US dollar. Each entry is the lowest and highest share of days the 80% range held, across calm, normal and volatile periods and 1, 5 and 10 trading days ahead. Closer to 80% is better.

| | Fixed | Weighted average | GARCH |
|---|---|---|---|
| **Indonesian rupiah** | 73-94% | 76-86% | 78-85% |
| Euro | 77-93% | 74-84% | 79-82% |
| Japanese yen | 74-94% | 73-85% | 79-83% |
| British pound | 76-90% | 71-88% | 76-85% |
| Singapore dollar | 72-92% | 73-86% | 77-84% |
| Australian dollar | 77-93% | 74-87% | 77-85% |
| Turkish lira | 69-98% | 69-85% | 74-85% |
| Malaysian ringgit | 65-94% | 71-88% | 70-89% |
| Hong Kong dollar | 54-94% | 78-83% | 76-85% |

Outside the rupiah, GARCH beat the weighted average in 12 of 24 comparisons, but typically by only 1%. It lost in 2, both for the ringgit, and the rest were too close to call.

## How it's tested

Every range is built using only what was known on that day: the model is refitted each January on earlier data, then used for the year ahead. The notebook also replaces the "future" with random numbers and confirms that no earlier range changes.

That check is there because of a mistake in the first version of this project, which predicted direction and tested itself on days it had already trained on. It showed 71% accuracy on a year of USD/IDR. It also showed about 75% on pure random noise, which nobody can predict. The old code is still in the git history (`026a71e`).

## Run it

Open the notebook in Colab with the badge above, or run it locally:

```
pip install -r requirements.txt notebook
jupyter notebook usd_idr_garch.ipynb
```

## Data

`data/usd_idr_ecb.csv` holds daily USD/IDR rates from April 2005 to December 2026, and `data/usd_others_ecb.csv` holds the other eight currencies. Source: European Central Bank, via [Frankfurter](https://frankfurter.dev). The ECB publishes rates against the euro, so the dollar rates are calculated from two euro rates, such as EUR/IDR and EUR/USD.

These are reference rates, not what a bank or card would charge. This is a learning project, not financial advice.
