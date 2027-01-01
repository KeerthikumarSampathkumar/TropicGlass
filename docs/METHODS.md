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
5. Test the overall link: a rank correlation between the season and RONI across every year, with the trend removed from both. It uses the strength of each event, and needs at least 25 years.
6. Correct all these p-values together, up to 36 per city and variable (Benjamini–Hochberg).

**When this was chosen.** The overall link was added after the first real data showed the group comparison missing well-known patterns, such as drier El Niño years in Jakarta. It is a standard method and was not tuned to any city. To pay for the extra tests, the cutoff was tightened from 5% to 3%, using random data only.

| Verdict | Meaning |
|---|---|
| Signal | Corrected p ≤ 0.03, the interval excludes zero, and both checks below pass |
| Signal, unchecked | The same, but ERA5 is not available yet |
| Mixed | Passes the first test and fails a check |
| No clear signal | Fails the first test |
| Too few years | Under 8 event years or 8 neutral years |
| Too dry | Neutral-year rainfall under 30 mm |

**Volcano check.** Years with volcanic forcing below −0.5 W/m² in the IGCC data (1983 and 1991–1993) are removed. The difference must keep its direction and at least half its size.

**Second dataset.** ERA5 must show a difference, or an overall link, in the same direction with an interval that excludes zero.

**Third dataset, rainfall only.** [CHIRPS v3](https://www.chc.ucsb.edu/data/chirps3) works at about 5 km instead of 55 km. Once its record is complete, it must pass the same check as ERA5, or the result becomes "mixed". We read the World Food Programme's public copy, because the producer's server often refuses automated downloads, and add its three ten-day maps into each month. It is partly built from rain gauges, so it is not independent of the stations below.

**Broken NASA months.** NASA gives 737 mm for Manila in February 2020, where ERA5 and CHIRPS both show about 3 mm or less. A rainfall month is left out when it is over three times ERA5, CHIRPS and NASA's own median for that calendar month, and over 300 mm above both of the others. Real extremes stay: Guayaquil's 2026 El Niño rain is far above normal in CHIRPS too. The rule only removes values that are too high, and it needs the full CHIRPS record. Each city page lists the months removed.

## Trends

Theil–Sen slope over full years, at least 30 of them. The 95% interval is widened by √((1+r)/(1−r)), where r is the lag-1 autocorrelation when positive. ERA5 must show a clear trend in the same direction, between half and twice the size. Rainfall trends must also keep their direction and half their size from 1988 on, because [MERRA-2 rainfall has a jump in 1987](https://gs6101-gmao.gsfc.nasa.gov/science-snapshots/merra-2-global-precipitation-time-series). Trends are not corrected for the number of cities.

## Weather stations

For each city we search NOAA's GHCN-Monthly version 4 within 40 km and take the nearest station with at least 240 usable months since 1981. Rainfall and temperature can come from different stations. Temperature is NOAA's adjusted set. Rainfall values that failed quality control, or are missing more than one day, are left out.

NASA and the station are compared on departures from each calendar month's own average, so the ordinary seasons do not inflate the match. A correlation of 0.8 or more is called close, 0.5 to 0.8 partial, and less than that poor. These cut-offs are our own rule of thumb.

**Errors in station records.** The first download showed impossible totals, such as 2,250 mm in Nairobi in April 2023, that look like lost decimal points. A rainfall month is left out when it is over five times both NASA and ERA5 and over 300 mm above both. A station with ten or more such months is skipped for the next nearest. This leans slightly towards the models, so the site shows how many months were left out.

**Effect on trends.** A station with 30 full years can turn a clear trend into "mixed", never the reverse. For rainfall it must agree in direction and within a factor of two over the same years. For temperature only the direction counts, because city stations often warm faster than the wider area. This rule was added after the first download, where Chennai's station showed almost none of NASA's rise in rainfall. It does not affect the El Niño tests.

The station is not fully independent, because NASA's rainfall is adjusted with rain gauges in many regions.

**The El Niño test on the station itself.** Where a station has at least 25 years for a season, we run the overall link test on its record alone. The result is shown beside the verdicts and does not change them.

## Matching temperatures to the city

NASA's area can sit well above or below the city: about 760 m lower for Bogotá, 560 m higher for Vancouver. We add one constant to every month so that its average matches the station over their shared months, or ERA5 where no station is suitable. Trends, comparisons and El Niño results do not change.

We first tried the usual height correction, 6.5 °C per km. Across 51 stations it cut the average error only from 1.23 to 1.05 °C, and it made Lima and Santiago much worse. ERA5's average error was 0.71 °C, which is why it is the fallback.

## City emissions

From [Climate TRACE](https://climatetrace.org), for the urban area that contains the city centre and the latest year with all 12 months. They are shown for information. Greenhouse gases mix through the whole atmosphere, so a city's own emissions cannot explain its own trend.

## Other patterns

Spearman partial correlations between each season and the Indian Ocean Dipole, North Atlantic Oscillation and Southern Annular Mode, holding RONI and the year constant. A second set asks whether the RONI link survives holding the Dipole constant. Each set is corrected for multiple testing. At least 25 years are needed.

## False alarms

`scripts/false_alarms.py` feeds random rainfall through the tests. In 400 invented cities, 18 (4.5%) had at least one flagged season. Of the individual tests, 0.2% were flagged. Trends were flagged in 12 of 400 (3%).

## The globe and the disc

Both show each season against the same season's 1991–2020 average, which needs at least 25 of those years. Temperature keeps its long-term trend here, so recent years look warm. Seasons averaging under 30 mm of rain are left blank. The box in the Pacific is the Niño 3.4 region, coloured by RONI. The sea around it is decoration, not data.

## Any town or village

54 cities are prepared monthly. Any other place is worked out in the reader's browser, because there is no server to do it.

- **Lookup:** GeoNames through Open-Meteo, or coordinates, or the browser's location. Locations are rounded to two decimals, about 1 km, before anything is fetched.
- **Records:** NASA POWER (about 50 km) and ERA5 (about 25 km), each in one request. Nearby villages can share the same figures.
- **Tests:** `src/analyse.ts` follows `pipeline/analyse.py`. `src/analyse.test.ts` checks that both agree on invented data. On the 54 real cities every estimate matched, and 11 of about 3,900 verdicts differed. Those were borderline, and the random shuffling fell on the other side. After changing the Python calculations, change the TypeScript too and run `python -m scripts.browser_fixture`.
- **Broken NASA months:** dropped when over five times both ERA5 and NASA's usual month, and over 300 mm above ERA5. In January 2026 NASA gives Singapore 4,226 mm and ERA5 29 mm.
- **Left out:** CHIRPS, weather stations and emissions, which need bulk downloads. So a looked-up place has had fewer checks.
- **Limits:** Open-Meteo's free service allows each network 600 weighted calls a minute and 10,000 a day, for non-commercial use. By its formula one new place costs about 400, so about 25 new places a day. Past that, the page says so.

## Forecasts and projections

- **10 days:** Open-Meteo's choice of national weather models.
- **6 weeks:** ECMWF extended range. The chance is the share of runs above the model's own weekly average.
- **Months:** ECMWF SEAS5. The average run's departure is the published one. Each run's departure is its monthly total minus the mean of all runs, plus the published departure. Months not covered in full, or by fewer than 20 runs, are dropped.
- **Lean:** temperature needs 70% of runs on one side. Rain needs 60% for wetter and 20% or fewer for drier, because rainfall is skewed and ordinary periods fall below the average more often than not. These limits are our choice.
- **To 2100:** IPCC AR6 Atlas averages for 58 regions, 1995–2014 baseline, scenarios SSP1-2.6, SSP2-4.5 and SSP3-7.0. Median and 10th to 90th percentile across 29 models for temperature and 27 for rainfall (26 to 29 by period). A rainfall direction is named only when 80% of models agree. Models are not weighted, so the top of the range may be too high. Ocean regions use averages that are mostly sea.

## Forecast track record

`scripts/track_record.py`, run by hand with the **Forecast track record** workflow, writes `public/track-record.json`.

- **Forecasts:** ECMWF SEAS5 past runs at 1 degree, started each month from 1993 to 2016, 10 of 25 runs, months 2 to 6 of each run. Month 2 is the first full month the site shows.
- **Truth:** ERA5 monthly means. Both are averaged into 2-degree cells with land, 60S to 76N.
- **Rule:** the same lean limits as the site. Each year is compared with the average of the other 23.
- **Guessing:** always giving one answer, and being right as often as that calendar month is above, or below, its average. Rain is skewed, so this is often not 50%.
- **Verdict:** better only if the gain over guessing stays above zero in 95% of 1,000 re-draws of whole years, and there are at least 30 leans. With no real skill, under 7% of test areas passed in `tests/test_land.py`.
- **Limits:** part of the temperature skill is steady warming. Ten runs give rougher chances than today's 51. The archive may hold a slightly different release of SEAS5 from today's.

## Stored water and tree cover

- **Water:** CSR GRACE RL06.3 mascons. Land within 250 km is averaged, weighted by area. The mean for each calendar month is removed. Years need eight months. The trend is the same Theil-Sen method as elsewhere. Places with under 80,000 km2 of land in reach are left out. One record only, so no second check.
- **Tree cover loss:** by country, at 30% canopy. Disputed areas that the source lists separately are left out.
- Neither is compared with rainfall or El Niño, and neither feeds any other result.

## Our planet

`#/planet` shows one topic at a time. World records are fetched by `pipeline/sources/planet.py`. All text is in `src/planet.json`.

- **Numbers in the text** are worked out from the records by `figures()` in `src/views/planet.ts`, so they change with the data. A missing figure stops the page instead of leaving a blank.
- **Claims about living things and the future** are fixed text from published assessments. Each names its source, and a test checks that. Review them when a new IPCC, IPBES, FAO or Living Planet report comes out.
- **Red List shares** leave out species that are extinct or too little known, as IUCN does. Only groups where nearly every known species has been checked are shown.
- **What we don't know is said:** there is no world count of microbes, and evidence on insects is thin.
- **Sea level** comes from a file that ends in 2024 and is no longer updated.

## Reading level

Three levels: ages 7 to 11, 12 to 15, and 16 and over. A link with `?age=child`, `?age=teen` or `?age=adult` opens at that level, which helps teachers.

- It changes wording and how much is shown, never a number or a finding.
- The youngest level hides tables, stations, other climate patterns and small print, and puts a plain line in each section. Tests limit sentence length and keep out words about death.
- The wording has not been tested with children. Ask a teacher to read it.

## Known weaknesses

- Neighbouring years are treated as independent, though La Niña often lasts two or three winters.
- NASA and ERA5 share many of the same observations, so their agreement is not full independence.
- Only the same season is compared. Delayed effects are missed.
- CHIRPS uses a changing number of rain gauges over the years, which can affect its trends.
- The 1.38 °C human-caused warming for 2025 is the annual figure. The paper's abstract quotes 1.37 °C, which uses the IPCC SR1.5 definition.
