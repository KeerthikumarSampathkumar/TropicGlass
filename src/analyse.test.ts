import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { analyse, type Inputs } from './analyse';
import { t975, tTwoSided } from './stats';

/** Shuffling is random, so p and q may differ a little, and rounded yearly values by the last digit. */
export function same(got: unknown, want: unknown, path = ''): void {
  if (typeof want === 'number') {
    const key = path.split('.').at(-1)!;
    const slack = key === 'p' || key === 'q' ? 0.02 : path.includes('years.') ? 0.011 : 1e-6 * Math.max(1, Math.abs(want));
    if (typeof got !== 'number' || Math.abs(got - want) > slack) throw new Error(`${path}: ${String(got)} is not ${want}`);
  } else if (want && typeof want === 'object') {
    for (const k of new Set([...Object.keys(want), ...Object.keys((got ?? {}) as object)])) same((got as Record<string, unknown>)?.[k], (want as Record<string, unknown>)[k], `${path}.${k}`);
  } else if (got !== want) throw new Error(`${path}: ${String(got)} is not ${String(want)}`);
}

const fixture = JSON.parse(readFileSync('tests/fixtures/browser.json', 'utf8')) as { inputs: Inputs; full: unknown; single: unknown };

test('the browser gives the same results as the pipeline', () => {
  const full = analyse(fixture.inputs);
  same(full, fixture.full);
  expect(full.rain.seasons.some((r) => r.link.status === 'signal')).toBe(true);
});

test('without the second dataset, nothing counts as checked', () => {
  const one = analyse({ ...fixture.inputs, era5: null });
  same(one, fixture.single);
  const verdicts = (['rain', 'temp'] as const).flatMap((v) => [one[v].trend.status, ...one[v].seasons.flatMap((r) => [r.link.status, r.el_nino.status, r.la_nina.status])]);
  expect(verdicts).toContain('signal_unchecked');
  expect(verdicts).not.toContain('signal');
});

test('t distribution', () => {
  expect(t975(10)).toBeCloseTo(2.228139, 5);
  expect(tTwoSided(2.0, 30)).toBeCloseTo(0.054625, 5);
});
