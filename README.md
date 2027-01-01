# Tropic Glass

Type any city, town or village and see, in plain language, how El Niño, La Niña and long-term warming relate to its rainfall and temperature. Spin a globe of 54 cities, play back every season since 1981, and open a city to see its whole record as one disc. Each city is checked against a nearby weather station, and its disc can be saved as an image.

The site comes in English, Spanish, French, Hindi and Tamil. In recent versions of Chrome and Edge, readers can pick from about 30 more, translated on their own device.

It is a static site with no backend, no database and no paid services. Python scripts fetch public data into JSON, GitHub Actions refreshes it monthly, and GitHub Pages hosts it.

## Put it online

1. Push this repository to GitHub, with `main` as the default branch.
2. Open **Settings > Pages** and set the source to **GitHub Actions**.
3. Open **Actions > Refresh data > Run workflow**. The first run fetches NOAA and NASA data for every city, then publishes the site.
4. Run it twice more, a few hours apart. ERA5, the second dataset, comes 20 cities at a time to stay inside Open-Meteo's free limits.

If the push step fails, check that **Settings > Actions > General** gives workflows read and write permission.

Until step 3 finishes, the site says the data has not been fetched. It never shows made-up numbers.

CHIRPS, the finer rainfall dataset, is spread over 1,600 maps. The first runs read as many as they can in 25 minutes and carry on next time. It joins the results once it is complete.

## Work on it

You need Python 3.11 or later and Node 22 or later.

```sh
pip install -r requirements-dev.txt
npm install

npm run demo                          # the site with invented data and a warning banner
python -m pipeline.refresh            # fetch real data
python -m pipeline.refresh --offline  # recalculate from saved data
npm run dev                           # the site with real data

python -m pytest
npm test
npm run build
```

## Where things are

| Path | What it holds |
|---|---|
| `config/cities.json` | The cities. [Add yours](CONTRIBUTING.md). |
| `src/place.ts`, `src/analyse.ts` | Any place on Earth: lookup, records and forecasts fetched in the reader's browser, with the same tests as the pipeline |
| `src/planet.json`, `src/age.ts` | The Our planet page's text and sources, and the three reading levels |
| `public/projections.json` | IPCC regional projections, made once by `scripts/build_projections.py` |
| `config/sources.json` | Data addresses and terms |
| `pipeline/` | Fetching and calculations |
| `data/raw/` | Data as fetched, one file per source or city |
| `public/data/` | Results the site reads |
| `src/` | The site. All text is in `src/locales/`. |
| `public/share.png` | The picture shown when someone shares the site's link. Its address is in `index.html`. |
| `docs/METHODS.md` | How each number is worked out |
| `docs/OPEN_QUESTIONS.md` | What this and similar tools can miss |
| `docs/V2_RESEARCH.md` | Notes on groundwater and forests |

## If a fetch fails

The last good file stays in place. The Methods page shows the failure and the date of the data in use, and the workflow run shows a warning. A new file that ends earlier than the old one also counts as a failure.

## Limits

- Links between El Niño and local weather are not proof of cause, and describe the past. Only the part called “What's ahead” is a forecast.
- City data are estimates for an area about 55 km across. They differ from local station records.
- "No clear signal" means the data does not show one. It does not mean there is no effect.

## Licence

The code is under the [MIT licence](LICENSE). Data keeps its providers' terms, listed in [DATA_CREDITS.md](DATA_CREDITS.md). ERA5 comes through Open-Meteo's free service, which is for non-commercial use. If your copy carries ads or subscriptions, remove `era5` from the `only` list in `refresh.yml`, or get a paid plan.
