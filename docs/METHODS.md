# Methods

## Labelling years

We use NOAA's RONI, official since February 2026. It measures how warm the Niño 3.4 region is compared with the tropics as a whole, so general ocean warming doesn't look like El Niño.

- Values are rounded to one decimal, as in NOAA's tables.
- Five or more overlapping seasons in a row at +0.5 °C or above are El Niño, and at −0.5 °C or below La Niña. NOAA's pages use both "above" and "at or above" for the threshold. We use "at or above", as in its operational definition.
- A shorter spell is left out of comparisons. If it is still running, it is "not yet a full event".
- A season is dated by its middle month: DJF 1998 is December 1997 to February 1998.

## Comparing years

For each city, variable and 3-month season:

1. Add up rainfall, or average temperature weighted by days. Drop the season if a month is missing.
2. For temperature, remove a straight-line trend. Otherwise a run of recent El Niño years would look warm only because the world is warmer.
3. Take the mean difference from neutral years, with a Welch 95% interval. Rainfall is also shown as a percentage of the neutral mean. That interval treats the neutral mean as exact.
4. Shuffle the labels 9,999 times to get a p-value.
5. Correct the p-values across the city's seasons and both event types (Benjamini–Hochberg).

| Verdict | Meaning |
|---|---|
| Signal | Corrected p ≤ 0.05, the interval excludes zero, and both checks below pass |
| Signal, unchecked | The same, but ERA5 is not available yet |
| Mixed | Passes the first test and fails a check |
| No clear signal | Fails the first test |
| Too few years | Under 8 event years or 8 neutral years |
| Too dry | Neutral-year rainfall under 30 mm |

**Volcano check.** Years with volcanic forcing below −0.5 W/m² in the IGCC data (1983 and 1991–1993) are removed. The difference must keep its direction and at least half its size.

**Second dataset.** ERA5 must show a difference in the same direction, with an interval that excludes zero.

## Trends

Theil–Sen slope over full years, at least 30 of them. The 95% interval is widened by √((1+r)/(1−r)), where r is the lag-1 autocorrelation when positive. The same ERA5 check applies. Rainfall trends must also keep their direction and half their size from 1988 on, because [MERRA-2 rainfall has a jump in 1987](https://gs6101-gmao.gsfc.nasa.gov/science-snapshots/merra-2-global-precipitation-time-series). Trends are not corrected for the number of cities.

## Other patterns

Spearman partial correlations between each season and the Indian Ocean Dipole, North Atlantic Oscillation and Southern Annular Mode, holding RONI and the year constant. A second set asks whether the RONI link survives holding the Dipole constant. Each set is corrected for multiple testing. At least 25 years are needed.

## False alarms

`scripts/false_alarms.py` feeds random rainfall through the tests. In 400 invented cities, 25 (6%) had at least one flagged season, against a 5% target. Of the individual comparisons, 0.5% were flagged. Trends were flagged in 12 of 400 (3%).

## Known weaknesses

- Neighbouring years are treated as independent, though La Niña often lasts two or three winters.
- NASA and ERA5 share many of the same observations, so their agreement is not full independence.
- Only the same season is compared. Delayed effects are missed.
- The 1.38 °C human-caused warming for 2025 is the annual figure. The paper's abstract quotes 1.37 °C, which uses the IPCC SR1.5 definition.
