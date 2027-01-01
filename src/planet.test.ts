import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { AGES } from './age';
import P from './planet.json';
import { figures, fill, slope, type PlanetFile } from './views/planet';

const years = (from: number, to: number, f: (y: number) => number) => Array.from({ length: to - from + 1 }, (_, i): [number, number] => [from + i, f(from + i)]);
const d = {
  sea_ice: years(1979, 2026, (y) => 7 - 0.05 * (y - 1979)), ice_sheets: years(2003, 2026, (y) => -300 * (y - 2003)), glaciers: years(1956, 2025, (y) => -0.4 * (y - 1956)),
  sea_level: years(1993, 2024, (y) => 3 * (y - 1993)), ocean_heat: years(1955, 2025, (y) => y - 1990), tree_loss: years(2001, 2025, () => 25),
  forest_area: [[1990, 4344], [2000, 4237], [2010, 4201], [2015, 4181], [2020, 4165], [2025, 4140]], hunger: years(2000, 2025, (y) => (y === 2014 ? 546 : y === 2022 ? 688 : 650)),
  red_list: { assessed: 175909, threatened: 49505, groups: Object.fromEntries(Object.keys(P.groups).map((k) => [k, { judged: 5000, percent: 30 }])) },
} as unknown as PlanetFile;
const values = figures(d, { human: years(1850, 2025, (y) => 0.02 * (y - 1950)), co2: years(1850, 2025, (y) => 285 + 0.8 * (y - 1850)) });

/** Every piece of text on the page, with where it came from. */
const texts: [string, string][] = Object.entries(P.topics).flatMap(([k, x]) => [
  ...(['past', 'speed', 'future', 'help'] as const).flatMap((part) => AGES.map((a): [string, string] => [`${k} ${part} ${a}`, x[part][a]])),
  ...x.life.flatMap((l): [string, string][] => [[`${k} ${l.who} child`, l.simple], [`${k} ${l.who} adult`, l.full]])]);

test('every gap in every sentence has a figure', () => {
  for (const [where, s] of texts) expect(() => fill(s, values), where).not.toThrow();
  expect(() => fill('{nothing}', values)).toThrow();
});

test('figures are worked out correctly', () => {
  expect(values.net_loss).toBe('5.0');
  expect(values.net_loss_90s).toBe('10.7');
  expect(values.pitches).toBe('13'); // 5,000,000 / 0.714 / 525,960
  expect(values.sheet_rate).toBe('300');
  expect(values.sea_rate).toBe('3.0');
  expect(values.hunger_low_year).toBe('2014');
  expect(values.warm_rate).toBe('0.2');
  expect(slope([[0, 1], [1, 3], [2, 5]])).toBeCloseTo(2);
});

test('every claim about living things names a source, and every source is used', () => {
  const used = new Set<string>(['warren']);
  for (const x of Object.values(P.topics)) {
    for (const s of [x.future_source, 'past_source' in x ? x.past_source : '', 'speed_source' in x ? x.speed_source : '', ...x.life.flatMap((l) => [l.source, 'source2' in l ? String(l.source2) : ''])].filter(Boolean)) {
      expect(P.sources).toHaveProperty(s);
      used.add(s);
    }
    for (const l of x.life) expect(P.who).toHaveProperty(l.who);
  }
  for (const [, [, url]] of Object.entries(P.sources)) expect(url).toMatch(/^https:\/\//);
  expect(Object.keys(P.sources).filter((k) => !used.has(k))).toEqual([]);
});

test('text for young children is short, and never says they or people will die', () => {
  for (const [where, s] of texts.filter(([w]) => w.endsWith('child'))) {
    const sentences = s.split(/[.!?]\s*/).filter(Boolean);
    expect(Math.max(...sentences.map((x) => x.split(/\s+/).length)), `${where}: ${s}`).toBeLessThanOrEqual(21);
    expect(s, where).not.toMatch(/\b(die|dies|death|deaths|kill|extinct|extinction)\b/i);
  }
});

test('younger readers get plain lines in every built-in language', () => {
  const en = JSON.parse(readFileSync('src/locales/en.json', 'utf8')) as Record<string, string>;
  const keys = Object.keys(en).filter((k) => /^(simple_|age_)/.test(k));
  expect(keys.length).toBeGreaterThan(18);
  for (const l of ['es', 'fr', 'hi', 'ta']) {
    const s = JSON.parse(readFileSync(`src/locales/${l}.json`, 'utf8')) as Record<string, string>;
    for (const k of keys) expect(s[k], `${l} ${k}`).toBeTruthy();
  }
});
