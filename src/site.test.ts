import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import type { Comparison, EnsoFile, Result, SeasonRow } from './data';
import { localSeason, seasonName, seasonYear } from './format';
import { translateInBrowser } from './i18n';
import en from './locales/en.json';
import { wrap } from './share';
import { findings, verdict } from './views/city';
import { withGaps } from './charts';
import { departures } from './glass';
import { headline, scene, search } from './views/home';
import { state } from './views/methods';

const cities = [
  { id: 'bogota', name: 'Bogotá', country: 'Colombia' }, { id: 'ny', name: 'New York', country: 'United States' }, { id: 'yaounde', name: 'Yaoundé', country: 'Cameroon' },
].map((c) => ({ ...c, continent: '', lat: 0, lon: 0, ready: true }));

test('seasons that cross the year end show both years', () => {
  expect(seasonName('DJF')).toBe('Dec–Feb');
  expect(seasonYear('DJF', 1998)).toBe('Dec 1997 – Feb 1998');
  expect(seasonYear('NDJ', 1998)).toBe('Nov 1998 – Jan 1999');
  expect(seasonYear('JJA', 1998)).toBe('Jun–Aug 1998');
});

test('local seasons follow the hemisphere and are left out in the tropics', () => {
  expect(['DJF', 'MAM', 'JJA', 'SON', 'NDJ'].map((s) => localSeason(s, 51))).toEqual(['winter', 'spring', 'summer', 'autumn', 'winter']);
  expect(['DJF', 'MAM', 'JJA', 'SON'].map((s) => localSeason(s, -34))).toEqual(['summer', 'autumn', 'winter', 'spring']);
  expect(localSeason('DJF', 1.3)).toBe('');
});

test('search ignores accents and matches the start of words', () => {
  expect(search(cities, 'bogota').map((c) => c.id)).toEqual(['bogota']);
  expect(search(cities, 'york').map((c) => c.id)).toEqual(['ny']);
  expect(search(cities, 'united').map((c) => c.id)).toEqual(['ny']);
  expect(search(cities, 'zzz')).toEqual([]);
  expect(search(cities, '')).toHaveLength(3);
});

const compared = (status: Comparison['status'], pct: number): Comparison => ({
  status, diff: pct, low: pct - 5, high: pct + 5, p: 0.001, q: 0.01, percent: { diff: pct, low: pct - 5, high: pct + 5 },
  volcano_check: 'holds', second_check: 'agrees',
});
const row = (season: string, el: Result, la: Result): SeasonRow => ({ season, years: [], n: { el_nino: 9, la_nina: 9, neutral: 9 }, neutral_mean: 100, el_nino: el, la_nina: la, link: { status: 'too_few' } });

test('wording never claims more than the verdict', () => {
  const none = compared('no_signal', 40);
  expect(findings('X', 'rain', [row('DJF', none, none)]).head).toContain('No clear');
  expect(findings('X', 'rain', [row('DJF', none, compared('mixed', 40))]).head).toContain('mixed evidence');
  const f = findings('X', 'rain', [row('DJF', compared('signal', 20), none), row('OND', none, compared('signal_unchecked', -30))]);
  expect(f.head).toContain('2 of 12');
  expect(f.body).toContain('La Niña years had about 30% less rain');
  expect(f.body).toContain('not been checked');
  expect(verdict(none, 'rain')).toBe('no clear signal');
  expect(verdict(compared('mixed', 40), 'rain')).toBe('mixed evidence');
  expect(verdict(compared('signal', -20), 'rain')).toBe('drier');
});

test('an overall link leads, and says which way', () => {
  const none = compared('no_signal', 40);
  const link = { status: 'signal' as const, r: -0.6, low: -0.8, high: -0.3, n: 45, p: 0, q: 0, volcano_check: 'holds' as const, second_check: 'agrees' as const };
  const f = findings('X', 'rain', [{ ...row('SON', none, none), link }]);
  expect(f.head).toContain('1 of 12');
  expect(f.body).toContain('drier when El Niño is stronger and wetter when La Niña is stronger');
  expect(findings('X', 'rain', [{ ...row('SON', none, none), link: { ...link, status: 'no_signal' } }]).head).toContain('No clear');
});

test('the globe fills only clear results and never invents a value', () => {
  const g = { start: 1981, cities: [{ id: 'ny', temp: [12, null], rain: [null, 5], warming: { slope: 0.2, status: 'mixed' }, link: Array(12).fill({ r: -0.5, status: 'signal' }) }] };
  const at = (l: 'temp' | 'rain' | 'warming' | 'link', i = 0) => scene(l, i, cities, g, 1.2).dots.find((d) => d.city.id === 'ny')!;
  expect(at('temp')).toMatchObject({ value: 12, text: expect.stringContaining('+1.2 °C') });
  expect(at('rain')).toMatchObject({ value: null, text: 'no figure' });
  expect(at('warming').solid).toBe(false);
  expect(at('link')).toMatchObject({ solid: true, text: 'drier when El Niño is stronger' });
  expect(scene('temp', 0, cities, g, 1.2).dots[0]!.value).toBeNull();
});

test('the glass and the globe use the same departures', () => {
  const file = (n: string) => JSON.parse(readFileSync(`public/data/${n}.json`, 'utf8'));
  if (!existsSync('public/data/globe.json')) return;
  const g = file('globe').cities[0];
  const seasons = file(`cities/${g.id}`);
  for (const v of ['rain', 'temp'] as const) {
    const d = departures(seasons[v].seasons, v);
    for (const [i, code] of [[443, 'NDJ'], [438, 'JJA'], [420, 'DJF']] as const) {
      const a = d.get(`${code}${1981 + Math.floor(i / 12)}`);
      if (g[v][i] === null) expect(a).toBeUndefined();
      else expect(Math.abs(a! - g[v][i])).toBeLessThan(1.1);
    }
  }
});

test('translations keep every gap, and only use known keys', () => {
  const gaps = (x: string) => (x.match(/\{\w+\}/g) ?? []).sort().join();
  for (const code of ['es', 'fr', 'hi', 'ta']) {
    const other = JSON.parse(readFileSync(`src/locales/${code}.json`, 'utf8')) as Record<string, string>;
    const wrong = Object.entries(other).filter(([k, v]) => !(k in en) || gaps(v) !== gaps((en as Record<string, string>)[k]!)).map(([k]) => k);
    expect({ code, wrong }).toEqual({ code, wrong: [] });
    const missing = Object.keys(en).filter((k) => !(k in other) && !k.startsWith('m_') && !['site_title', 'series_nasa', 'series_era5', 'machine_note'].includes(k));
    expect({ code, missing }).toEqual({ code, missing: [] });
  }
});

test('browser translation keeps the English where a gap is lost', async () => {
  vi.stubGlobal('localStorage', (() => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; })());
  vi.stubGlobal('Translator', { availability: async () => 'downloadable', create: async () => ({ translate: async (x: string) => (x.includes('{range}') ? 'lost it' : `XX ${x}`) }) });
  expect(await translateInBrowser('de', () => undefined)).toBe(true);
  const saved = JSON.parse(localStorage.getItem('tropic-glass-de')!).strings;
  expect(saved.rain).toBe('XX Rainfall');
  expect(saved.detail_line).toBe(en.detail_line);
  vi.stubGlobal('Translator', { availability: async () => 'unavailable' });
  expect(await translateInBrowser('de', () => undefined)).toBe(false);
  vi.unstubAllGlobals();
});

test('missing years break the line', () => {
  expect(withGaps([[2000, 1], [2001, 2], [2004, 3]])).toEqual([{ x: 2000, y: 1 }, { x: 2001, y: 2 }, { x: 2002, y: null }, { x: 2004, y: 3 }]);
});

test('picture text wraps without losing words', () => {
  const text = 'one two three four five';
  const lines = wrap((x) => x.length, text, 9);
  expect(lines.join(' ')).toBe(text);
  expect(lines.every((l) => l.length <= 9)).toBe(true);
});

test('a short warm spell is not announced as El Niño', () => {
  const e = (phase: string, roni: number) => ({ seasons: [{ season: 'DJF', year: 2000, roni, oni: null, phase }] }) as unknown as EnsoFile;
  expect(headline(e('developing', 0.9))).toBe('now_developing_warm');
  expect(headline(e('developing', -0.9))).toBe('now_developing_cold');
  expect(headline(e('el_nino', 0.9))).toBe('now_el_nino');
});

test('a failed fetch is shown as failed', () => {
  const s = { name: '', terms: '', terms_url: '', source_url: '', ok: false, last_checked: '2026-01-10T00:00:00Z' };
  expect(state({ ...s, fetched_at: '2025-12-10T00:00:00Z' })).toContain('last good data');
  expect(state(s)).toContain('No data yet');
});

test('every fixed text key used in the code exists', () => {
  const code = readdirSync('src', { recursive: true }).map(String).filter((f) => f.endsWith('.ts') && !f.includes('.test.'))
    .map((f) => readFileSync(`src/${f}`, 'utf8')).join('\n');
  const used = [...code.matchAll(/\bt\('([a-z0-9_]+)'/g)].map((m) => m[1]!);
  expect(used.length).toBeGreaterThan(50);
  expect(used.filter((k) => !(k in en))).toEqual([]);
});

test('every emitted substance has a name', () => {
  const g = JSON.parse(readFileSync('public/data/global.json', 'utf8')) as { species: { name: string }[] };
  expect(g.species.filter((s) => !(`sp_${s.name}` in en))).toEqual([]);
});
