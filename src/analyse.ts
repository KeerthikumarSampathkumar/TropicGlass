// The pipeline's city analysis, for a place the reader looks up. It follows
// pipeline/analyse.py step by step, without the checks that need bulk downloads
// (CHIRPS and weather stations). src/analyse.test.ts compares the two.
import type { CityFile, EnsoSeason, EventPhase, Link, Pattern, Phase, Result, SeasonRow, Trend, Variable, Verdict } from './data';
import { SEASONS } from './format';
import * as S from './stats';

export type Series = Record<string, number>; // 'YYYY-MM' to °C, or mm a day
export interface Inputs {
  power: Record<Variable, Series>; era5: Record<Variable, Series> | null;
  enso: EnsoSeason[]; indices: Record<string, Series>; volcanic: number[];
}
type Kind = Variable | 'index';

const MIN_GROUP = 8;
const MIN_GROUP_NO_VOLCANO = 5;
const MIN_TREND_YEARS = 30;
const MIN_CORR_YEARS = 25;
const DRY_MM = 30;
const ALPHA = 0.05;
const SEASON_ALPHA = 0.03;
const RAIN_JUMP_YEAR = 1988;
const MIN_CALIBRATION = 240;

export const monthKey = (n: number) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
export const daysIn = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
const round2 = (x: number) => Math.round(x * 100) / 100;
const mean = S.mean;

/** Combine months. Null if any is missing: gaps are never filled. */
function aggregate(series: Series, months: string[], kind: Kind): number | null {
  if (months.some((m) => series[m] === undefined)) return null;
  if (kind === 'index') return mean(months.map((m) => series[m]!));
  const total = months.reduce((s, m) => s + series[m]! * daysIn(m), 0);
  return kind === 'rain' ? total : total / months.reduce((s, m) => s + daysIn(m), 0);
}

function byYear(series: Series, months: (y: number) => string[], kind: Kind): S.ByYear {
  const years = Object.keys(series).map((m) => Number(m.slice(0, 4)));
  const out: S.ByYear = new Map();
  if (!years.length) return out;
  for (let y = Math.min(...years); y <= Math.max(...years); y++) {
    const v = aggregate(series, months(y), kind);
    if (v !== null) out.set(y, v);
  }
  return out;
}
const seasonal = (s: Series, i: number, kind: Kind) => byYear(s, (y) => [-1, 0, 1].map((d) => monthKey(y * 12 + i + d)), kind);
const annual = (s: Series, kind: Kind) => byYear(s, (y) => Array.from({ length: 12 }, (_, i) => monthKey(y * 12 + i)), kind);

const excludesZero = (r: { low: number; high: number }) => r.low > 0 || r.high < 0;
type Groups = Record<EventPhase | 'neutral', number[]>;

function group(values: S.ByYear, phase: Map<number, Phase>, skip: number[] = []): Groups {
  const g: Groups = { el_nino: [], la_nina: [], neutral: [] };
  for (const [y, v] of values) {
    const p = phase.get(y);
    if (p && p in g && !skip.includes(y)) g[p as keyof Groups].push(v);
  }
  return g;
}

function compare(g: Groups, p: EventPhase, v: Variable, least: number) {
  if (Math.min(g[p].length, g.neutral.length) < least || (v === 'rain' && mean(g.neutral) < DRY_MM)) return null;
  return S.difference(g[p], g.neutral);
}

function verdict(found: boolean, weakened: boolean, second: string): Verdict {
  if (!found) return 'no_signal';
  if (weakened || second === 'does_not_confirm') return 'mixed';
  return second === 'agrees' ? 'signal' : 'signal_unchecked';
}

function link(values: S.ByYear, roni: S.ByYear, volcanic: number[], second: S.ByYear | null) {
  const corr = (v: S.ByYear, skip: number[] = []) => {
    const years = [...v.keys()].filter((y) => roni.has(y) && !skip.includes(y));
    return years.length < MIN_CORR_YEARS ? null : S.partialRankCorrelation(years.map((y) => roni.get(y)!), years.map((y) => v.get(y)!), [years]);
  };
  const res = corr(values);
  if (!res) return null;
  const quiet = corr(values, volcanic);
  const other = second && corr(second);
  return {
    ...res, q: 1, status: 'no_signal' as Verdict,
    volcano_check: !quiet ? 'not_possible' as const : quiet.r * res.r > 0 && Math.abs(quiet.r) >= Math.abs(res.r) / 2 ? 'holds' as const : 'weakens' as const,
    second_check: !other ? 'not_available' as const : other.r * res.r > 0 && excludesZero(other) ? 'agrees' as const : 'does_not_confirm' as const,
  };
}

function seasons(series: Series, second: Series | null, v: Variable, enso: EnsoSeason[], volcanic: number[]): SeasonRow[] {
  const tests: Exclude<Link | Result, { status: 'too_few' | 'too_dry' }>[] = [];
  const used = (x: S.ByYear) => (v === 'temp' ? S.detrend(x) : x);
  const rows = SEASONS.map((season, i): SeasonRow => {
    const mine = enso.filter((e) => e.season === season);
    const phase = new Map(mine.map((e) => [e.year, e.phase]));
    const values = seasonal(series, i, v);
    const now = used(values);
    const g = group(now, phase);
    const sv = second && seasonal(second, i, v);
    const sg = sv && group(used(sv), phase);
    const neutral = g.neutral.length ? mean(g.neutral) : null;
    const dry = v === 'rain' && (neutral ?? 0) < DRY_MM;
    const l = dry ? null : link(values, new Map(mine.map((e) => [e.year, e.roni])), volcanic, sv);
    if (l) tests.push(l);
    const quietGroups = group(now, phase, volcanic);
    const result = (p: EventPhase): Result => {
      if (Math.min(g[p].length, g.neutral.length) < MIN_GROUP) return { status: 'too_few' };
      if (dry) return { status: 'too_dry' };
      const d = S.difference(g[p], g.neutral);
      const quiet = compare(quietGroups, p, v, MIN_GROUP_NO_VOLCANO);
      const other = sg && compare(sg, p, v, MIN_GROUP);
      const pct = (x: number) => (100 * x) / neutral!;
      const res = {
        ...d, p: S.permutationP(g[p], g.neutral), q: 1, status: 'no_signal' as Verdict,
        ...(v === 'rain' ? { percent: { diff: pct(d.diff), low: pct(d.low), high: pct(d.high) } } : {}),
        volcano_check: !quiet ? 'not_possible' as const : quiet.diff * d.diff > 0 && Math.abs(quiet.diff) >= Math.abs(d.diff) / 2 ? 'holds' as const : 'weakens' as const,
        second_check: !other ? 'not_available' as const : other.diff * d.diff > 0 && excludesZero(other) ? 'agrees' as const : 'does_not_confirm' as const,
        ...(other ? { second: other } : {}),
      };
      tests.push(res);
      return res;
    };
    return {
      season, neutral_mean: neutral, link: l ?? { status: dry ? 'too_dry' : 'too_few' },
      years: [...values].map(([y, x]) => [y, round2(x), round2(now.get(y)!), phase.get(y) ?? null]),
      n: { el_nino: g.el_nino.length, la_nina: g.la_nina.length, neutral: g.neutral.length },
      el_nino: result('el_nino'), la_nina: result('la_nina'),
    };
  });
  S.benjaminiHochberg(tests.map((x) => x.p)).forEach((q, i) => {
    const r = tests[i]!;
    r.q = q;
    r.status = verdict(q <= SEASON_ALPHA && excludesZero(r), r.volcano_check === 'weakens', r.second_check);
  });
  return rows;
}

function trend(series: Series, second: Series | null, v: Variable): Trend {
  const values = annual(series, v);
  const other = second && annual(second, v);
  const list = (x: S.ByYear): [number, number][] => [...x].map(([y, k]) => [y, round2(k)]);
  const out = { years: list(values), ...(other ? { second_years: list(other) } : {}) };
  if (values.size < MIN_TREND_YEARS) return { ...out, status: 'too_few', n: values.size };
  const t = S.trend(values);
  const since = v === 'rain' ? S.trend(new Map([...values].filter(([y]) => y >= RAIN_JUMP_YEAR))) : undefined;
  const weakened = !!since && (since.slope * t.slope <= 0 || Math.abs(since.slope) < Math.abs(t.slope) / 2);
  const s = other && other.size >= MIN_TREND_YEARS ? S.trend(other) : undefined;
  const check = !s ? 'not_available' : s.slope * t.slope > 0 && s.slope / t.slope >= 0.5 && s.slope / t.slope <= 2 && excludesZero(s) ? 'agrees' : 'does_not_confirm';
  return { ...out, ...t, ...(since ? { since_1988: since } : {}), ...(s ? { second: s } : {}), second_check: check, status: verdict(excludesZero(t), weakened, check) };
}

function patterns(series: Series, v: Variable, enso: EnsoSeason[], indices: Record<string, Series>): Pattern[] {
  const out: Pattern[] = [];
  const families: Pattern[][] = [[], []];
  SEASONS.forEach((season, i) => {
    const values = seasonal(series, i, v);
    if (v === 'rain' && values.size && mean([...values.values()]) < DRY_MM) return;
    const from: Record<string, S.ByYear> = Object.fromEntries(Object.entries(indices).map(([k, x]) => [k, seasonal(x, i, 'index')]));
    from.roni = new Map(enso.filter((e) => e.season === season).map((e) => [e.year, e.roni]));
    const jobs: [string, number, string, string][] = ['dmi', 'nao', 'sam'].filter((k) => from[k]).map((k) => [k, 0, k, 'roni']);
    if (from.dmi) jobs.push(['roni_given_dmi', 1, 'roni', 'dmi']);
    for (const [index, family, target, control] of jobs) {
      const [a, b] = [from[target]!, from[control]!];
      const years = [...values.keys()].filter((y) => a.has(y) && b.has(y));
      if (years.length < MIN_CORR_YEARS) continue;
      const r = S.partialRankCorrelation(years.map((y) => a.get(y)!), years.map((y) => values.get(y)!), [years.map((y) => b.get(y)!), years]);
      const row: Pattern = { ...r, season, index, q: 1, status: 'no_signal' };
      families[family]!.push(row);
      out.push(row);
    }
  });
  for (const f of families) S.benjaminiHochberg(f.map((r) => r.p)).forEach((q, i) => { f[i]!.q = q; f[i]!.status = q <= ALPHA ? 'signal' : 'no_signal'; });
  return out;
}

/** Shift NASA's temperatures so their average matches ERA5's. Trends and differences do not change. */
function calibrate(temp: Series, era5: Series | null): [Series, CityFile['temp']['calibration']] {
  const both = era5 ? Object.keys(era5).filter((m) => temp[m] !== undefined) : [];
  if (both.length < MIN_CALIBRATION) return [temp, undefined];
  const shift = mean(both.map((m) => era5![m]! - temp[m]!));
  return [Object.fromEntries(Object.entries(temp).map(([m, x]) => [m, x + shift])), { to: 'era5', shift, n: both.length }];
}

export function analyse({ power, era5, enso, indices, volcanic }: Inputs): Pick<CityFile, Variable> {
  const [temp, calibration] = calibrate(power.temp, era5?.temp ?? null);
  const one = (series: Series, v: Variable) => {
    const second = era5?.[v] ?? null;
    return { trend: trend(series, second, v), seasons: seasons(series, second, v, enso, volcanic), patterns: patterns(series, v, enso, indices) };
  };
  return { rain: one(power.rain, 'rain'), temp: { ...one(temp, 'temp'), ...(calibration ? { calibration } : {}) } };
}
