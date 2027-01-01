// Finding any place on Earth and fetching its data, straight from the reader's
// browser. Nothing goes through a server of ours, because there is none.
import { load, type StatusFile, type Variable } from './data';
import { daysIn, monthKey, type Series } from './analyse';
import { lang } from './i18n';
import { quantile } from './stats';

export interface Place { name: string; region: string; country: string; country_code: string; lat: number; lon: number }

/** A source refused because the reader's network has used up its free share. */
export class Busy extends Error {}

const pause = (s: number) => new Promise((ok) => setTimeout(ok, s * 1000));

export async function getJson(url: string, retry = true): Promise<unknown> {
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (r.status === 429) {
    const wait = Number(r.headers.get('Retry-After') ?? 61);
    if (!retry || !(wait <= 65)) throw new Busy(url);
    await pause(wait + 1);
    return getJson(url, false);
  }
  if (!r.ok) throw new Error(`${new URL(url).host}: HTTP ${r.status}`);
  return r.json();
}

/** '11.02, 76.96' or '11.02 76.96', latitude first. */
export function coordinates(q: string): { lat: number; lon: number } | null {
  const m = /^\s*([-+−]?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*([-+−]?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?\s*$/i.exec(q);
  if (!m) return null;
  const at = (s: string, side?: string) => Number(s.replace('−', '-')) * (/[SW]/i.test(side ?? '') ? -1 : 1);
  const [lat, lon] = [at(m[1]!, m[2]), at(m[3]!, m[4])];
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/** Look a name up in GeoNames, through Open-Meteo. Countries and seas are left out. */
export async function lookup(q: string): Promise<Place[]> {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams({ name: q.trim(), count: '20', language: lang, format: 'json' }).toString();
  const d = (await getJson(url.href)) as { results?: Record<string, string | number>[] };
  const seen = new Set<string>();
  return (d.results ?? [])
    .filter((r) => typeof r.latitude === 'number' && typeof r.longitude === 'number' && /^(PPL|ADM|ISL|$)/.test(String(r.feature_code ?? '')))
    .map((r): Place => ({
      name: String(r.name), country: String(r.country ?? ''), country_code: String(r.country_code ?? '').toUpperCase(),
      // The district tells two villages of the same name apart.
      region: [r.admin2, r.admin1].filter((x) => x && x !== r.name).join(', '), lat: r.latitude as number, lon: r.longitude as number,
    }))
    .filter((p) => { const k = `${p.name}|${p.region}|${p.country_code}`; return !seen.has(k) && !!seen.add(k); })
    .slice(0, 8);
}

/** The address of a place's page. Two decimals is about 1 km. */
export const placeHref = (p: Place) =>
  `#/place/${p.lat.toFixed(2)},${p.lon.toFixed(2)}/${[p.country_code || '-', p.name, p.region].map(encodeURIComponent).join('/')}`;

export function readHref(path: string): Place | null {
  const [at = '', code = '', name = '', region = ''] = path.split('/').map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  const c = coordinates(at);
  return c && { ...c, name: name || at.replace(',', ', '), region, country: '', country_code: /^[A-Z]{2}$/.test(code) ? code : '' };
}

export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const s = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
}

type Pair = Record<Variable, Series>;
export interface History { data: Pair; through: string; url: string; elevation: number | null }
const through = (d: Pair) => [d.temp, d.rain].map((s) => Object.keys(s).sort().at(-1) ?? '').sort()[0]!;

/** NASA POWER's monthly answer. Fill values become gaps. Matches pipeline/sources/power.py. */
export function parsePower(d: unknown): Omit<History, 'url'> {
  const p = d as { header: { fill_value: number }; geometry: { coordinates: number[] }; parameters: Record<string, { units: string }>; properties: { parameter: Record<string, Series> } };
  if (p.parameters.T2M?.units !== 'C' || p.parameters.PRECTOTCORR?.units !== 'mm/day') throw new Error('NASA POWER: unexpected units');
  const read = (key: string): Series => Object.fromEntries(Object.entries(p.properties.parameter[key]!)
    .filter(([m, v]) => m.slice(4) !== '13' && v !== p.header.fill_value && v > -900)
    .map(([m, v]): [string, number] => [`${m.slice(0, 4)}-${m.slice(4)}`, v]));
  const data = { temp: read('T2M'), rain: read('PRECTOTCORR') };
  const absurd = Object.keys(data.rain).filter((m) => !(data.rain[m]! >= 0 && data.rain[m]! < 200));
  if (!Object.keys(data.temp).length || absurd.length > 6 || Object.values(data.temp).some((v) => Math.abs(v) > 70)) throw new Error('NASA POWER: implausible values');
  for (const m of absurd) delete data.rain[m];
  return { data, through: through(data), elevation: p.geometry.coordinates[2] ?? null };
}

/** ERA5 days to monthly means. A month with a missing day is left out. */
export function parseEra5(d: unknown): Pair {
  const { daily: x, daily_units: u } = d as { daily: { time: string[]; temperature_2m_mean: (number | null)[]; precipitation_sum: (number | null)[] }; daily_units: Record<string, string> };
  if (u.temperature_2m_mean !== '°C' || u.precipitation_sum !== 'mm') throw new Error('ERA5: unexpected units');
  const monthly = (values: (number | null)[]): Series => {
    const by = new Map<string, number[]>();
    x.time.forEach((day, i) => { const v = values[i]; if (v !== null && v !== undefined) by.set(day.slice(0, 7), [...(by.get(day.slice(0, 7)) ?? []), v]); });
    return Object.fromEntries([...by].filter(([m, v]) => v.length === daysIn(m)).map(([m, v]) => [m, Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 1000) / 1000]));
  };
  return { temp: monthly(x.temperature_2m_mean), rain: monthly(x.precipitation_sum) };
}

/**
 * Rain months that are plainly broken at NASA: over five times both ERA5 and NASA's own
 * usual month, and over 300 mm above ERA5. The listed cities use three times, but they
 * have CHIRPS as a second witness. With ERA5 alone the bar is higher, so that real
 * floods ERA5 underplays (Karachi, August 2020) are kept.
 */
export function brokenMonths(rain: Series, era5: Series): string[] {
  const usual = new Map<string, number[]>();
  for (const [m, v] of Object.entries(rain)) usual.set(m.slice(5), [...(usual.get(m.slice(5)) ?? []), v]);
  return Object.keys(rain).filter((m) => {
    const [v, e] = [rain[m]!, era5[m]];
    return e !== undefined && v > 5 * e && (v - e) * daysIn(m) > 300 && v > 5 * quantile(usual.get(m.slice(5))!, 0.5);
  }).sort();
}

/** Keep fetched records for this visit, so going back does not ask again. */
async function remember<T>(key: string, make: () => Promise<T>): Promise<T> {
  try { const old = sessionStorage.getItem(key); if (old) return JSON.parse(old) as T; } catch { /* storage is off */ }
  const made = await make();
  try { sessionStorage.setItem(key, JSON.stringify(made)); } catch { /* full or off */ }
  return made;
}

export const nasa = (p: Place, today = new Date()) => remember(`nasa ${p.lat} ${p.lon}`, async (): Promise<History> => {
  let last: unknown;
  // The last monthly refresh found out which year NASA offers, so ask for that one first.
  const known = Number((await load<StatusFile>('status'))?.sources.power?.data_through?.slice(0, 4)) || today.getUTCFullYear() - 1;
  for (const end of [known, known - 1]) {
    const url = `https://power.larc.nasa.gov/api/temporal/monthly/point?parameters=T2M,PRECTOTCORR&community=AG&format=JSON&latitude=${p.lat}&longitude=${p.lon}&start=1981&end=${end}`;
    try { return { ...parsePower(await getJson(url)), url }; } catch (e) { last = e; }
  }
  throw last;
});

export const era5 = (p: Place, end: string) => remember(`era5 ${p.lat} ${p.lon} ${end}`, async () => parseEra5(await getJson(
  `https://archive-api.open-meteo.com/v1/archive?latitude=${p.lat}&longitude=${p.lon}&start_date=1981-01-01&end_date=${end}-${daysIn(end)}&daily=temperature_2m_mean,precipitation_sum&timezone=GMT&models=era5`)));

// ---- Forecasts ----

export interface Day { date: string; low: number; high: number; rain: number; chance: number | null }
export async function days(p: Place): Promise<Day[]> {
  const { daily: d } = (await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&timezone=auto&forecast_days=10`)) as { daily: Record<string, (number | null)[]> & { time: string[] } };
  return d.time.flatMap((date, i) => {
    const [low, high, rain] = [d.temperature_2m_min![i], d.temperature_2m_max![i], d.precipitation_sum![i]];
    return typeof low === 'number' && typeof high === 'number' && typeof rain === 'number' ? [{ date, low, high, rain, chance: d.precipitation_probability_max?.[i] ?? null }] : [];
  });
}

export interface Week { start: string; temp: { chance: number; shift: number }; rain: { chance: number; shift: number } }
type Block = Record<string, (number | null)[]> & { time: string[] };
const seasonal = (p: Place, rest: string) => getJson(`https://seasonal-api.open-meteo.com/v1/seasonal?latitude=${p.lat}&longitude=${p.lon}&${rest}`);

export function parseWeeks(d: unknown, today: string): Week[] {
  const w = (d as { weekly: Block }).weekly;
  const ok = (v: unknown): v is number => typeof v === 'number';
  return w.time.flatMap((t, i): Week[] => {
    const [a, b, c, e] = ['temperature_2m_anomaly_gt0', 'temperature_2m_anomaly', 'precipitation_anomaly_gt0', 'precipitation_anomaly'].map((k) => w[k]?.[i]);
    const pct = (v: unknown): v is number => ok(v) && v >= 0 && v <= 100;
    return t.slice(0, 10) >= today && pct(a) && ok(b) && pct(c) && ok(e) ? [{ start: t.slice(0, 10), temp: { chance: a, shift: b }, rain: { chance: c, shift: e } }] : [];
  }).slice(0, 6);
}
export const weeks = async (p: Place) => parseWeeks(await seasonal(p, 'weekly=temperature_2m_anomaly,temperature_2m_anomaly_gt0,precipitation_anomaly,precipitation_anomaly_gt0'), new Date().toISOString().slice(0, 10));

export interface Outlook { usual: number; shift: number; low: number; high: number; chance: number; runs: number }
export interface Month { month: string; temp: Outlook; rain: Outlook }

/**
 * Months ahead. The service gives the average run's departure from the model's own
 * usual month. The separate runs, as daily values, show how far they spread around
 * that average. Only months covered in full by at least 20 runs are used.
 */
export function parseMonths(d: unknown): Month[] {
  const { monthly: m, daily } = d as { monthly: Block; daily: Block };
  const at = new Map(m.time.map((t, i) => [t.slice(0, 7), i]));
  const outlook = (month: string, kind: Variable): Outlook | null => {
    const [mean, anomaly, key] = kind === 'temp' ? ['temperature_2m_mean', 'temperature_2m_anomaly', 'temperature_2m_mean'] : ['precipitation_mean', 'precipitation_anomaly', 'precipitation_sum'];
    const [average, shift] = [m[mean!]?.[at.get(month)!], m[anomaly!]?.[at.get(month)!]];
    const which = daily.time.flatMap((t, i) => (t.startsWith(month) ? [i] : []));
    if (typeof average !== 'number' || typeof shift !== 'number' || which.length !== daysIn(month)) return null;
    const runs = Object.keys(daily).filter((k) => new RegExp(`^${key}(_member\\d+)?$`).test(k)).flatMap((k) => {
      const v = which.map((i) => daily[k]![i]);
      if (v.some((x) => typeof x !== 'number')) return [];
      const total = (v as number[]).reduce((a, b) => a + b, 0);
      return [kind === 'rain' ? total : total / v.length];
    });
    if (runs.length < 20) return null;
    const middle = runs.reduce((a, b) => a + b, 0) / runs.length;
    const each = runs.map((r) => r - middle + shift).sort((a, b) => a - b);
    return { usual: Math.max(average - shift, kind === 'rain' ? 0 : -Infinity), shift, low: each[Math.floor(each.length * 0.1)]!, high: each[Math.ceil(each.length * 0.9) - 1]!, chance: (100 * each.filter((x) => x > 0).length) / each.length, runs: each.length };
  };
  return [...at.keys()].sort().flatMap((month) => {
    const [temp, rain] = [outlook(month, 'temp'), outlook(month, 'rain')];
    return temp && rain ? [{ month, temp, rain }] : [];
  }).slice(0, 6);
}
export const months = async (p: Place) => parseMonths(await seasonal(p, 'models=ecmwf_seas5&forecast_days=215&monthly=temperature_2m_mean,temperature_2m_anomaly,precipitation_mean,precipitation_anomaly&daily=temperature_2m_mean,precipitation_sum'));

/**
 * Which way a forecast leans, or null for no clear lean. Rain needs a stricter rule
 * on the dry side: a few very wet runs pull the average up, so in an ordinary period
 * well over half the runs can fall below it.
 */
export function lean(v: Variable, chance: number, shift: number): 'up' | 'down' | null {
  if (chance >= (v === 'rain' ? 60 : 70) && shift > 0) return 'up';
  if (chance <= (v === 'rain' ? 20 : 30) && shift < 0) return 'down';
  return null;
}

// ---- Projections ----

export interface Change { low: number; mid: number; high: number; agree: number; n: number }
export type Scenario = 'ssp126' | 'ssp245' | 'ssp370';
export interface Region { id: string; name: string; sea: boolean; rings: [number, number][][]; temp: Record<Scenario, Change[]>; rain: Record<Scenario, Change[]> }
export interface Projections { url: string; baseline: [number, number]; periods: [number, number][]; models: { tas: number; pr: number }; regions: Region[] }

/** Is the point inside the ring? Counts the edges crossed by a line to the east. */
function inside([x, y]: [number, number], ring: [number, number][]): boolean {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [ring[i]!, ring[j]!];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) yes = !yes;
  }
  return yes;
}
export const regionOf = (regions: Region[], p: { lat: number; lon: number }) => regions.find((r) => r.rings.some((ring) => inside([p.lon, p.lat], ring))) ?? null;

export { monthKey };

// ---- Two-degree cells, shared by the track record and stored water ----

/** The cell a point is in, or the nearest one with figures up to 300 km away, for coasts and small islands. */
export function cellAt(cells: number[], p: { lat: number; lon: number }): number | null {
  const own = cells.indexOf(Math.min(89, Math.floor((90 - p.lat) / 2)) * 180 + Math.floor(((p.lon + 180) % 360) / 2));
  if (own >= 0) return own;
  let best: number | null = null;
  let least = 300;
  cells.forEach((c, i) => {
    const d = km(p, { lat: 89 - 2 * Math.floor(c / 180), lon: -179 + 2 * (c % 180) });
    if (d < least) [best, least] = [i, d];
  });
  return best;
}

/** [times it leaned, % right, % right by always saying the same, verdict: 2 better, 1 unclear, -1 worse, 0 too few] */
type Scores = [number, number, number, number][];
export interface TrackRecord { years: [number, number]; members: number; cells: number[]; temp_near: Scores; temp_far: Scores; rain_near: Scores; rain_far: Scores }
