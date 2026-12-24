# How far could USD/IDR move?

[![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/bavarianprayoga/currencyforecast/blob/master/usd_idr_garch.ipynb)

Nobody can reliably say whether the rupiah will be stronger or weaker in two weeks. But it is possible to say **how far the rate is likely to move**, and to check how often that turns out right.

This project builds ranges that should contain the future USD/IDR rate 80% of the time, using a GARCH volatility model, and tests them on every trading day from 2010 to 2026.

![USD/IDR with the 80% range for the next 10 trading days](images/forecast.png)

## Results

![How often the 80% range held in calm, normal and volatile periods](images/how_often_ranges_held.png)

- **Ranges that adapt to recent volatility hold up.** GARCH's 80% range held between 78% and 85% of the time, in calm and volatile periods alike. A fixed-width range swung between 73% and 94%.
- **GARCH only ties a much simpler method.** It beats the fixed range by 6-10% on a score that rewards narrow ranges and punishes misses. Against a weighted average of recent moves, there is no clear difference.
- **Predicting direction didn't work.** Tested on days it had never seen, LightGBM got the direction right 51.8% of the time. Always guessing "up" got 52.3%.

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

`data/usd_idr_ecb.csv` holds daily USD/IDR rates from April 2005 to December 2026. Source: European Central Bank, via [Frankfurter](https://frankfurter.dev). The ECB publishes rates against the euro, so USD/IDR is calculated from EUR/IDR and EUR/USD.

These are reference rates, not what a bank or card would charge. This is a learning project, not financial advice.
