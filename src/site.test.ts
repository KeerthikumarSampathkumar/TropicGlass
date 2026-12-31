import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Comparison, EnsoFile, Result, SeasonRow } from './data';
import { localSeason, seasonName, seasonYear } from './format';
import en from './locales/en.json';
import { findings, verdict } from './views/city';
import { headline, search } from './views/home';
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
const row = (season: string, el: Result, la: Result): SeasonRow => ({ season, years: [], n: { el_nino: 9, la_nina: 9, neutral: 9 }, neutral_mean: 100, el_nino: el, la_nina: la });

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
