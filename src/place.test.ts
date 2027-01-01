import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { brokenMonths, cellAt, coordinates, getJson, lean, lookup, parseEra5, parseMonths, parsePower, parseWeeks, placeHref, readHref, regionOf, Busy, type Projections } from './place';

afterEach(() => vi.unstubAllGlobals());

test('coordinates are read latitude first, in the usual ways of writing them', () => {
  expect(coordinates('10.66, 77.01')).toEqual({ lat: 10.66, lon: 77.01 });
  expect(coordinates('-33.9 18.4')).toEqual({ lat: -33.9, lon: 18.4 });
  expect(coordinates('33.9 S, 18.4 E')).toEqual({ lat: -33.9, lon: 18.4 });
  for (const q of ['Lagos', '95, 10', '12', '10.5, 200', '60601']) expect(coordinates(q)).toBeNull();
});

test('a place survives the trip through its address, and bad addresses are refused', () => {
  const p = { name: 'Saint-Denis / Réunion', region: 'A, B', country: 'X', country_code: 'RE', lat: -20.8789, lon: 55.4481 };
  expect(readHref(placeHref(p).slice('#/place/'.length))).toEqual({ ...p, country: '', lat: -20.88, lon: 55.45 });
  expect(readHref('nonsense/XX/Name')).toBeNull();
  expect(readHref('10.66,77.01')).toMatchObject({ name: '10.66, 77.01', country_code: '' });
});

test('the lookup keeps villages, names their district and drops countries', async () => {
  const at = { latitude: 1, longitude: 2, country: 'India', country_code: 'IN', admin1: 'Tamil Nadu' };
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ results: [
    { ...at, name: 'Kovilpalayam', feature_code: 'PPL', admin2: 'Coimbatore' }, { ...at, name: 'Kovilpalayam', feature_code: 'PPL', admin2: 'Erode' },
    { ...at, name: 'Kovilpalayam', feature_code: 'PPL', admin2: 'Erode' }, { ...at, name: 'India', feature_code: 'PCLI' }] })));
  expect((await lookup('Kovil')).map((p) => p.region)).toEqual(['Coimbatore, Tamil Nadu', 'Erode, Tamil Nadu']);
  vi.stubGlobal('fetch', async () => new Response('{}'));
  expect(await lookup('zzzz')).toEqual([]);
});

test('a used-up daily limit is reported as such', async () => {
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 429, headers: { 'Retry-After': '40000' } }));
  await expect(getJson('https://example.org/')).rejects.toBeInstanceOf(Busy);
});

test('NASA fill values, yearly means and absurd months become gaps', () => {
  const d = { header: { fill_value: -999 }, geometry: { coordinates: [77, 10.6, 300] }, parameters: { T2M: { units: 'C' }, PRECTOTCORR: { units: 'mm/day' } },
    properties: { parameter: { T2M: { 202001: 25, 202002: 26, 202013: 25.5 }, PRECTOTCORR: { 202001: 1, 202002: 412, 202003: -999, 202013: 2 } } } };
  expect(parsePower(d)).toEqual({ data: { temp: { '2020-01': 25, '2020-02': 26 }, rain: { '2020-01': 1 } }, through: '2020-01', elevation: 300 });
  expect(() => parsePower({ ...d, parameters: { T2M: { units: 'K' } } })).toThrow('units');
});

test('an ERA5 month with a missing day is left out', () => {
  const time = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2021, 0, 1 + i)).toISOString().slice(0, 10));
  const got = parseEra5({ daily: { time, temperature_2m_mean: time.map(() => 20), precipitation_sum: time.map((_, i) => (i === 40 ? null : 3)) }, daily_units: { temperature_2m_mean: '°C', precipitation_sum: 'mm' } });
  expect(got).toEqual({ temp: { '2021-01': 20, '2021-02': 20 }, rain: { '2021-01': 3 } }); // 1 March alone is not a month
});

test('weeks already begun and weeks without figures are dropped', () => {
  const weekly = { time: ['2026-12-28', '2027-01-04', '2027-01-11'], temperature_2m_anomaly_gt0: [50, 80, null], temperature_2m_anomaly: [0, 1, 1], precipitation_anomaly_gt0: [1, 15, 2], precipitation_anomaly: [0, -4, 1] };
  expect(parseWeeks({ weekly }, '2027-01-01')).toEqual([{ start: '2027-01-04', temp: { chance: 80, shift: 1 }, rain: { chance: 15, shift: -4 } }]);
});

test('months ahead show the spread of runs around the published average', () => {
  const time = Array.from({ length: 45 }, (_, i) => new Date(Date.UTC(2027, 1, 1 + i)).toISOString().slice(0, 10));
  const daily: Record<string, unknown> = { time };
  for (let k = 0; k < 51; k++) {
    const tag = k ? `_member${String(k).padStart(2, '0')}` : '';
    daily[`temperature_2m_mean${tag}`] = time.map(() => 20 + k / 50);
    daily[`precipitation_sum${tag}`] = time.map(() => k / 50);
  }
  const monthly = { time: ['2027-02-01', '2027-03-01'], temperature_2m_mean: [27, 27], temperature_2m_anomaly: [0.6, 1], precipitation_mean: [14, 1], precipitation_anomaly: [4, 1] };
  const got = parseMonths({ monthly, daily });
  expect(got.map((m) => m.month)).toEqual(['2027-02']); // March is not covered to its end
  const { temp, rain } = got[0]!;
  expect(temp).toMatchObject({ runs: 51, chance: 100, shift: 0.6 });
  expect([temp.usual, temp.low, temp.high].map((x) => Number(x.toFixed(2)))).toEqual([26.4, 0.2, 1]);
  expect(rain.usual).toBe(10);
  expect(lean('rain', rain.chance, rain.shift)).toBe('up');
});

test('rain needs stronger evidence to be called drier', () => {
  expect(lean('rain', 30, -5)).toBeNull();
  expect(lean('rain', 15, -5)).toBe('down');
  expect(lean('temp', 30, -0.4)).toBe('down');
  expect(lean('temp', 75, -0.1)).toBeNull(); // the chance and the average must agree
});

const ipcc = JSON.parse(readFileSync('public/projections.json', 'utf8')) as Projections;
test('every listed city and every point on Earth falls in the right IPCC region', () => {
  const at = (lat: number, lon: number) => regionOf(ipcc.regions, { lat, lon })?.id;
  expect([at(10.66, 77.01), at(6.5, 3.4), at(51.5, -0.1), at(-12, -77), at(35.7, 139.7), at(-18.1, 178.4), at(1.35, 103.8)]).toEqual(['SAS', 'WAF', 'NEU', 'NWS', 'EAS', 'SPO', 'SEA']);
  for (let lat = -88; lat <= 88; lat += 4) for (let lon = -179; lon <= 179; lon += 7) expect(at(lat + 0.013, lon + 0.017), `${lat}, ${lon}`).toBeTruthy();
});

test('projections are complete and the ranges are in order', () => {
  for (const r of ipcc.regions) for (const v of ['temp', 'rain'] as const) for (const s of ['ssp126', 'ssp245', 'ssp370'] as const) {
    expect(r[v][s]).toHaveLength(3);
    for (const x of r[v][s]) expect(x.low <= x.mid && x.mid <= x.high && x.n >= 20, `${r.id} ${v} ${s}`).toBe(true);
  }
});

test('broken NASA months are caught, and a real flood is kept', () => {
  const months = Array.from({ length: 30 }, (_, i) => `${1991 + i}-08`);
  const rain = Object.fromEntries(months.map((m) => [m, 2]));
  const era5 = { ...rain, '2020-08': 3.4, '2019-08': 1 };
  expect(brokenMonths({ ...rain, '2020-08': 15, '2019-08': 130 }, era5)).toEqual(['2019-08']);
  expect(brokenMonths({ ...rain, '2019-08': 130 }, {})).toEqual([]); // nothing to check against
});

test('cells match the ones the pipeline numbers, and islands borrow the nearest', () => {
  const id = (lat: number, lon: number) => Math.floor((90 - lat) / 2) * 180 + Math.floor((lon + 180) / 2);
  const cells = [id(10.66, 77.01), id(-18.1, 178.4), id(40.7, -74)];
  expect(cellAt(cells, { lat: 10.1, lon: 76.2 })).toBe(0);
  expect(cellAt(cells, { lat: -17.5, lon: 177.4 })).toBe(1); // next cell along
  expect(cellAt(cells, { lat: -17, lon: -179.9 })).toBe(1); // across the date line
  expect(cellAt(cells, { lat: 0, lon: 0 })).toBeNull();
});
