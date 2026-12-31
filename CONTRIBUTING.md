# Contributing

## Add a city

1. Open `config/cities.json` and add a line:

   ```json
   {"id": "accra", "name": "Accra", "country": "Ghana", "continent": "Africa", "lat": 5.56, "lon": -0.20}
   ```

   - `id`: lowercase letters, digits and hyphens. It becomes the page address, so don't change it later.
   - `name`: as people there write it in Latin script, accents included.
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

1. Copy `src/locales/en.json` to, say, `src/locales/sw.json`.
2. Translate the values. Keep the keys and the `{words in braces}`.
3. Add the language to `locales` in `src/i18n.ts`.
4. Open the site with `?lang=sw`. Month names and number formats follow by themselves.

City and country names are not translated yet.

## Change a calculation

- Add a test that fails without your change.
- Update `docs/METHODS.md` and the matching text in `src/locales/en.json`.
- Run `python scripts/false_alarms.py`. It feeds random data through the city tests. About 5% of cities or fewer should get any flag.

## Rules for wording and data

- Don't write that El Niño, La Niña or warming *caused* a local change. Say what differed, by how much, how uncertain it is, and over how many years.
- Say "no clear signal" when a result fails the tests, even if it looks interesting.
- Never fill a gap, extend a series or type in a number by hand.
- Before adding a source, check its address and terms, and add both to `config/sources.json` and `DATA_CREDITS.md`.
