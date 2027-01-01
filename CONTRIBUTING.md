# Contributing

## Add a city

Anyone can already look up any place. Adding a city to the list gives it the fuller record: weather stations, CHIRPS rainfall, emissions and a dot on the globe.

1. Open `config/cities.json` and add a line:

   ```json
   {"id": "accra", "name": "Accra", "country": "Ghana", "country_code": "GH", "continent": "Africa", "lat": 5.56, "lon": -0.20}
   ```

   - `id`: lowercase letters, digits and hyphens. It becomes the page address, so don't change it later.
   - `name`: as people there write it in Latin script, accents included.
   - `country_code`: the two-letter ISO code. The site uses it to show the country's name in the reader's language.
   - `continent`: Africa, Asia, Europe, North America, South America or Oceania.
   - `lat`, `lon`: decimal degrees. South and west are negative. Two decimals are enough.

2. Check it: `python -m pytest tests/test_cities.py`
3. Open a pull request with only that change. You don't need to fetch data: the next refresh does it.

**Coasts:** the data covers an area about 55 km across, so a coastal point can be partly sea. If a city's figures look too mild, move the point slightly inland and say so in the pull request.

To see your city with real data first:

```sh
python -m pipeline.refresh --only roni,oni,igcc,power
npm run dev
```

## Add a language

The Spanish, French, Hindi and Tamil files were drafted with AI, and native speakers' corrections are very welcome. Take most care with "no clear signal", "mixed evidence" and "a link is not proof of cause". The methods text is still in English, so those keys (`m_...`) are missing from the files.

To add one:

1. Copy `src/locales/en.json` to, say, `src/locales/sw.json`.
2. Translate the values. Keep the keys and the `{words in braces}`.
3. Add the language to `FILES` in `src/i18n.ts`, and to the translation test in `src/site.test.ts`.
4. Open the site with `?lang=sw`. Month names and number formats follow by themselves.

City names are not translated. Country names are, by the browser.

## Change a calculation

- Add a test that fails without your change.
- Update `docs/METHODS.md` and the matching text in `src/locales/en.json`.
- Run `python scripts/false_alarms.py`. It feeds random data through the city tests. About 5% of cities or fewer should get any flag.

## Rules for wording and data

- Don't write that El Niño, La Niña or warming *caused* a local change. Say what differed, by how much, how uncertain it is, and over how many years.
- Say "no clear signal" when a result fails the tests, even if it looks interesting.
- Never fill a gap, extend a series or type in a number by hand.
- Before adding a source, check its address and terms, and add both to `config/sources.json` and `DATA_CREDITS.md`.
