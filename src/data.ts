export type Variable = 'rain' | 'temp';
export type Phase = 'el_nino' | 'la_nina' | 'neutral' | 'brief' | 'developing';
export type EventPhase = 'el_nino' | 'la_nina';
export type Verdict = 'signal' | 'signal_unchecked' | 'mixed' | 'no_signal';

export interface Range { low: number; high: number }
export interface Meta { url: string; fetched_at: string; data_through: string }
export interface City { id: string; name: string; country: string; continent: string; country_code?: string; lat: number; lon: number; ready: boolean }
export interface EnsoSeason { season: string; year: number; roni: number; oni: number | null; phase: Phase }
export interface EnsoFile { demo?: boolean; roni: Meta; oni: Meta | null; provisional: number; seasons: EnsoSeason[] }

export type Diff = Range & { diff: number };
export interface Checks {
  volcano_check: 'holds' | 'weakens' | 'not_possible';
  second_check: 'agrees' | 'does_not_confirm' | 'not_available';
  third_check?: 'agrees' | 'does_not_confirm';
}
export interface Comparison extends Diff, Checks {
  status: Verdict; p: number; q: number; percent?: Diff; second?: Diff; third?: Diff;
}
export type Result = Comparison | { status: 'too_few' | 'too_dry' };
export type Link = (Range & Checks & { status: Verdict; r: number; n: number; p: number; q: number }) | { status: 'too_few' | 'too_dry' };
export interface SeasonRow {
  season: string; years: [number, number, number, Phase | null][];
  n: Record<EventPhase | 'neutral', number>; neutral_mean: number | null;
  el_nino: Result; la_nina: Result; link: Link;
}
export interface Slope extends Range { slope: number; intercept: number; n: number; start: number; end: number }
export type Trend = { years: [number, number][]; second_years?: [number, number][]; third_years?: [number, number][]; n: number } & (
  | { status: 'too_few' }
  | ({ status: Verdict; since_1988?: Slope; second?: Slope; second_check: Comparison['second_check']; station_check?: 'agrees' | 'does_not_confirm'; third?: Slope; third_check?: 'agrees' | 'does_not_confirm' } & Slope));
export interface Pattern extends Range { season: string; index: string; r: number; n: number; p: number; q: number; status: 'signal' | 'no_signal' }
export interface Station {
  name: string; km: number; elevation_m: number | null; r: number; n: number; start: string; end: string;
  match: 'close' | 'partly' | 'poor'; bias: number; bias_unit?: 'degrees' | 'percent' | 'mm'; removed?: number; third_r?: number; links?: { season: string; r: number; status: 'signal' | 'no_signal' }[]; years: [number, number][]; trend?: { station: Slope; nasa: Slope };
}
export interface CityFile {
  demo?: boolean; /** Worked out in the reader's browser, for a place they looked up. */ live?: boolean; city: City; power: Meta & { cell_elevation_m: number | null }; era5: Meta | null; ghcn?: Meta | null; chirps?: Meta | null;
  emissions?: (Meta & { area: { id: string; name: string }; year: number; total: number; sectors: Record<string, number> }) | null; volcanic_years: number[];
  rain: { removed?: string[]; trend: Trend; seasons: SeasonRow[]; patterns: Pattern[]; station?: Station | null };
  temp: { calibration?: { to: 'station' | 'era5'; shift: number; n: number }; trend: Trend; seasons: SeasonRow[]; patterns: Pattern[]; station?: Station | null };
}
export interface GlobeFile {
  demo?: boolean; start: number;
  cities: { id: string; temp: (number | null)[]; rain: (number | null)[]; warming: { slope: number | null; status: string }; link: { r: number | null; status: string }[] }[];
}
export type Estimate = Range & { best: number };
export interface GlobalFile {
  igcc: Meta; observed: [number, number][]; human: [number, number][]; co2: [number, number][];
  headline: { year: number; baseline: string; parts: Record<'anthropogenic' | 'ghg' | 'other_human_forcing' | 'natural', Estimate> };
  species: (Estimate & { name: string })[]; marine_heatwave_days: [number, number, number, number][];
}
export interface SourceStatus {
  name: string; terms: string; terms_url: string; source_url: string; ok?: boolean; error?: string;
  last_checked?: string; fetched_at?: string; data_through?: string; cities?: number; cities_total?: number;
}
export interface StatusFile { demo?: boolean; sources: Record<string, SourceStatus> }

const cache = new Map<string, Promise<unknown>>();

/** Load a data file. Null means it has not been fetched yet, which is not an error. */
export function load<T>(name: string): Promise<T | null> {
  let p = cache.get(name);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}data/${name}.json`).then((r) => {
      // A dev server answers unknown paths with index.html and status 200.
      if (r.status === 404 || !r.headers.get('content-type')?.includes('json')) return null;
      if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
      return r.json();
    });
    p.catch(() => cache.delete(name));
    cache.set(name, p);
  }
  return p as Promise<T | null>;
}

export const isCompared = (r: Result): r is Comparison => 'diff' in r;
/** The figures shown to readers: percent for rainfall, °C for temperature. */
export const shown = (r: Comparison): Diff => r.percent ?? r;
