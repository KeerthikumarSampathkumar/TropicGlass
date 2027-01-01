// Small statistical tools for the browser. They match pipeline/stats.py, and
// src/analyse.test.ts checks that both give the same answers.

export type ByYear = Map<number, number>;
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
export const mean = (a: number[]) => sum(a) / a.length;
const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
export function quantile(a: number[], q: number): number {
  const s = sorted(a);
  const i = (s.length - 1) * q;
  const low = Math.floor(i);
  return s[low]! + (i - low) * ((s[low + 1] ?? s[low]!) - s[low]!);
}

function logGamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  return -t + Math.log((2.5066282746310005 * (1.000000000190015 + sum(c.map((v, i) => v / (x + i + 1))))) / x);
}

/** Regularised incomplete beta function, by continued fraction. */
function beta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - beta(1 - x, b, a);
  const safe = (v: number) => (Math.abs(v) < 1e-300 ? 1e-300 : v);
  let c = 1;
  let d = 1 / safe(1 - ((a + b) * x) / (a + 1));
  let f = d;
  for (let m = 1; m < 500; m++) {
    for (const k of [(m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1))]) {
      d = 1 / safe(1 + k * d);
      c = safe(1 + k / c);
      f *= d * c;
    }
    if (Math.abs(d * c - 1) < 1e-14) break;
  }
  return (Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)) * f) / a;
}

/** Two-sided p-value for a t statistic. */
export const tTwoSided = (t: number, df: number) => beta(df / (df + t * t), df / 2, 0.5);

/** The t value that leaves 2.5% in each tail. */
export function t975(df: number): number {
  let [low, high] = [0, 1000];
  for (let i = 0; i < 80; i++) {
    const mid = (low + high) / 2;
    if (tTwoSided(mid, df) > 0.05) low = mid; else high = mid;
  }
  return (low + high) / 2;
}

const variance = (a: number[]) => { const m = mean(a); return sum(a.map((x) => (x - m) ** 2)) / (a.length - 1); };

/** Mean of a minus mean of b, with a 95% range that allows unequal spread (Welch). */
export function difference(a: number[], b: number[]): { diff: number; low: number; high: number } {
  const [va, vb] = [variance(a) / a.length, variance(b) / b.length];
  const diff = mean(a) - mean(b);
  if (va + vb === 0) return { diff, low: diff, high: diff };
  const df = (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1));
  const half = t975(df) * Math.sqrt(va + vb);
  return { diff, low: diff - half, high: diff + half };
}

/** A small repeatable random number generator, so the same data gives the same result. */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Two-sided p: how often does shuffling the year labels give a gap this big? */
export function permutationP(a: number[], b: number[], n = 9999): number {
  const m = mean([...a, ...b]);
  const pool = [...a, ...b].map((x) => x - m);
  const seen = Math.abs(mean(a) - mean(b));
  const next = random(20260101);
  let hits = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < a.length; j++) { // shuffle only as far as the first group needs
      const k = j + Math.floor(next() * (pool.length - j));
      [pool[j], pool[k]] = [pool[k]!, pool[j]!];
      s += pool[j]!;
    }
    if (Math.abs(s / a.length + s / b.length) >= seen - 1e-12) hits++;
  }
  return (hits + 1) / (n + 1);
}

/** Adjusted p-values controlling the false discovery rate. */
export function benjaminiHochberg(ps: number[]): number[] {
  const order = ps.map((_, i) => i).sort((i, j) => ps[i]! - ps[j]!);
  const q = new Array<number>(ps.length);
  let least = 1;
  for (let k = order.length; k > 0; k--) {
    least = Math.min(least, (ps[order[k - 1]!]! * ps.length) / k);
    q[order[k - 1]!] = least;
  }
  return q;
}

/** Remove a straight line, keeping the overall mean. */
export function detrend(v: ByYear): ByYear {
  if (v.size < 3) return new Map(v);
  const mx = mean([...v.keys()]);
  const slope = sum([...v].map(([x, y]) => (x - mx) * y)) / sum([...v.keys()].map((x) => (x - mx) ** 2));
  return new Map([...v].map(([x, y]) => [x, y - slope * (x - mx)]));
}

/** Round halves to the even number, as Python does. */
const roundEven = (x: number) => (Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x));

/** Theil-Sen slope per decade, with a 95% range widened for year-to-year memory. */
export function trend(v: ByYear): { slope: number; low: number; high: number; intercept: number; n: number; start: number; end: number } {
  const [x, y] = [[...v.keys()], [...v.values()]];
  const n = x.length;
  const slopes: number[] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) slopes.push((y[i]! - y[j]!) / (x[i]! - x[j]!));
  slopes.sort((a, b) => a - b);
  const s = quantile(slopes, 0.5);
  const intercept = quantile(y, 0.5) - s * quantile(x, 0.5);
  const ties = new Map<number, number>();
  for (const k of y) ties.set(k, (ties.get(k) ?? 0) + 1);
  const f = (k: number) => k * (k - 1) * (2 * k + 5);
  const sigma = Math.sqrt((f(n) - sum([...ties.values()].map(f))) / 18);
  const z = 1.959963984540054;
  const lowSlope = slopes[Math.max(roundEven((slopes.length - z * sigma) / 2) - 1, 0)]!;
  const highSlope = slopes[Math.min(roundEven((slopes.length + z * sigma) / 2), slopes.length - 1)]!;
  let left = y.map((k, i) => k - (s * x[i]! + intercept));
  const m = mean(left);
  left = left.map((k) => k - m);
  const denom = sum(left.map((k) => k * k));
  const r1 = denom > 1e-12 ? Math.min(Math.max(sum(left.slice(1).map((k, i) => k * left[i]!)) / denom, 0), 0.95) : 0;
  const widen = Math.sqrt((1 + r1) / (1 - r1));
  return { slope: s * 10, low: (s - (s - lowSlope) * widen) * 10, high: (s + (highSlope - s) * widen) * 10, intercept, n, start: Math.min(...x), end: Math.max(...x) };
}

/** Ranks from 1, with ties sharing their average rank. */
export function ranks(values: number[]): number[] {
  const a = values.map((x) => Math.round(x * 1e9)); // tiny rounding errors must not break ties
  const order = a.map((_, i) => i).sort((i, j) => a[i]! - a[j]!);
  const out = new Array<number>(a.length);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j < order.length && a[order[j]!] === a[order[i]!]) j++;
    for (let k = i; k < j; k++) out[order[k]!] = (i + j + 1) / 2;
    i = j;
  }
  return out;
}

const dot = (a: number[], b: number[]) => sum(a.map((x, i) => x * b[i]!));

/** Spearman correlation of x and y after removing the controls from both. */
export function partialRankCorrelation(x: number[], y: number[], controls: number[][]): { r: number; low: number; high: number; p: number; n: number } {
  const n = x.length;
  const basis: number[][] = [];
  const without = (v: number[]) => basis.reduce((a, b) => { const k = dot(a, b); return a.map((z, i) => z - k * b[i]!); }, v);
  for (const c of [new Array<number>(n).fill(1), ...controls.map(ranks)]) {
    const v = without(without(c)); // twice, for accuracy
    const size = Math.sqrt(dot(v, v));
    if (size > 1e-9) basis.push(v.map((z) => z / size));
  }
  const [a, b] = [without(ranks(x)), without(ranks(y))];
  const denom = Math.sqrt(dot(a, a) * dot(b, b));
  const r = denom > 1e-9 ? Math.min(Math.max(dot(a, b) / denom, -0.999999), 0.999999) : 0;
  const df = n - 2 - controls.length;
  const half = 1.96 / Math.sqrt(n - controls.length - 3);
  const z = Math.atanh(r);
  return { r, low: Math.tanh(z - half), high: Math.tanh(z + half), p: tTwoSided(Math.abs(r) * Math.sqrt(df / (1 - r * r)), df), n };
}
