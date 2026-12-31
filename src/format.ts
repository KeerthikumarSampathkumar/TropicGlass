import { lang, t } from './i18n';
import type { Range, Variable } from './data';

export const SEASONS = ['DJF', 'JFM', 'FMA', 'MAM', 'AMJ', 'MJJ', 'JJA', 'JAS', 'ASO', 'SON', 'OND', 'NDJ'] as const;

const month = (i: number, style: 'short' | 'long' = 'short') =>
  new Intl.DateTimeFormat(lang, { month: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2001, (i + 12) % 12, 1)));

export const monthShort = (i: number) => month(i);

/** 'DJF' to 'Dec–Feb', in the reader's language. */
export function seasonName(code: string): string {
  const i = SEASONS.indexOf(code as (typeof SEASONS)[number]);
  return `${month(i - 1)}–${month(i + 1)}`;
}

/** Adds the years, spelling out both when the season crosses the year end. */
export function seasonYear(code: string, year: number): string {
  if (code === 'DJF') return `${month(-1)} ${year - 1} – ${month(1)} ${year}`;
  if (code === 'NDJ') return `${month(10)} ${year} – ${month(0)} ${year + 1}`;
  return `${seasonName(code)} ${year}`;
}

/** Local season by middle month. Nothing in the tropics, where it would mislead. */
export function localSeason(code: string, lat: number): string {
  if (Math.abs(lat) < 23.5) return '';
  const middle = SEASONS.indexOf(code as (typeof SEASONS)[number]);
  const quarter = Math.floor(((middle + 1) % 12) / 3);
  const names = [t('winter'), t('spring'), t('summer'), t('autumn')];
  return names[(quarter + (lat < 0 ? 2 : 0)) % 4]!;
}

/** The country in the reader's language, where the browser knows it. */
export function country(c: { country: string; country_code?: string }): string {
  if (lang === 'en' || !c.country_code) return c.country;
  try { return new Intl.DisplayNames([lang], { type: 'region' }).of(c.country_code) ?? c.country; } catch { return c.country; }
}

export const num = (v: number, digits = 1) =>
  new Intl.NumberFormat(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);

export const signed = (v: number, digits = 1) => {
  const s = new Intl.NumberFormat(lang, {
    minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay: 'exceptZero',
  }).format(v);
  return s.replace('-', '−');
};

export const unit = (v: Variable) => (v === 'rain' ? '%' : ' °C');
export const digits = (v: Variable) => (v === 'rain' ? 0 : 1);

export const range = (r: Range, d: number, u: string) =>
  t('range', { low: signed(r.low, d) + u, high: signed(r.high, d) + u });

export const date = (iso: string) =>
  new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));

/** '2026-10' to 'October 2026'; a bare year stays as it is. */
export const monthYear = (s: string) =>
  s.length === 4 ? s : `${month(Number(s.slice(5, 7)) - 1, 'long')} ${s.slice(0, 4)}`;
