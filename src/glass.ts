import { colour, fullScale, gradient } from './colour';
import type { SeasonRow, Variable } from './data';
import { h } from './dom';
import { SEASONS, monthShort, seasonYear, signed } from './format';
import { t } from './i18n';

const FROM = 1991;
const TO = 2020;

/** Each season against its own 1991-2020 average. Matches departures() in pipeline/analyse.py. */
export function departures(rows: SeasonRow[], v: Variable): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of rows) {
    const ref = row.years.filter((y) => y[0] >= FROM && y[0] <= TO).map((y) => y[1]);
    if (ref.length < 25) continue;
    const mean = ref.reduce((a, b) => a + b, 0) / ref.length;
    if (v === 'rain' && mean < 30) continue; // too dry for a percentage
    for (const y of row.years) out.set(`${row.season}${y[0]}`, v === 'temp' ? 10 * (y[1] - mean) : 100 * (y[1] / mean - 1));
  }
  return out;
}

export const amount = (v: Variable, d: number) => (v === 'temp' ? `${signed(d / 10, 1)} °C` : `${signed(d, 0)}%`);

export function legend(scale: 'temp' | 'rain' | 'warming' | 'link', low: string, high: string): HTMLElement {
  return h('div', { class: 'legend' }, h('span', {}, low), h('span', { class: 'ramp', style: `background:${gradient(scale)}` }), h('span', {}, high));
}

const STEP = Math.PI / 6;
/** Month names run longer in some languages, so leave them room. */
const margin = (size: number) => {
  const longest = Math.max(...SEASONS.map((_, i) => monthShort(i).length));
  return Math.max(22, size * 0.045) * (longest > 3 ? 1.6 : 1);
};
function geometry(size: number, first: number, last: number) {
  const outer = size / 2 - margin(size);
  const inner = outer * 0.2;
  return { mid: size / 2, outer, inner, ring: (outer - inner) / Math.max(1, last - first + 1) };
}

export function span(rows: SeasonRow[]): [number, number] {
  const years = rows.flatMap((r) => r.years.map((y) => y[0]));
  return years.length ? [Math.min(...years), Math.max(...years)] : [0, 0];
}

/** Draw the disc into any canvas. The saved image uses this too. */
export function paint(ctx: CanvasRenderingContext2D, size: number, values: Map<string, number>, first: number, last: number, v: Variable, mark?: { s: number; y: number }): void {
  const { mid, outer, inner, ring } = geometry(size, first, last);
  const wedge = (s: number, y: number) => {
    const a = s * STEP - Math.PI / 2 - STEP / 2;
    const r = inner + (y - first) * ring;
    ctx.beginPath();
    ctx.arc(mid, mid, r + ring + 0.3, a, a + STEP);
    ctx.arc(mid, mid, r, a + STEP, a, true);
    ctx.closePath();
  };
  SEASONS.forEach((code, s) => {
    for (let y = first; y <= last; y++) {
      const d = values.get(`${code}${y}`);
      wedge(s, y);
      ctx.fillStyle = d === undefined ? 'rgb(160 200 195 / .08)' : colour(v, d);
      ctx.fill();
    }
    ctx.fillStyle = '#a9c2be';
    ctx.font = `500 ${Math.max(13, size * 0.024)}px 'Atkinson Hyperlegible Next Variable', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const at = s * STEP - Math.PI / 2;
    const reach = outer + margin(size) * 0.52;
    ctx.fillText(monthShort(s), mid + Math.cos(at) * reach, mid + Math.sin(at) * reach);
  });
  ctx.strokeStyle = 'rgb(6 25 28 / .55)';
  ctx.lineWidth = Math.max(1, size / 480);
  for (let s = 0; s < 12; s++) {
    const a = s * STEP - Math.PI / 2 - STEP / 2;
    ctx.beginPath();
    ctx.moveTo(mid + Math.cos(a) * inner, mid + Math.sin(a) * inner);
    ctx.lineTo(mid + Math.cos(a) * outer, mid + Math.sin(a) * outer);
    ctx.stroke();
  }
  if (mark) {
    wedge(mark.s, mark.y);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

/** The city's record as a disc: one ring a year, the oldest inside, seasons around the clock. */
export function glass(rows: SeasonRow[], v: Variable, city: string): HTMLElement {
  const values = departures(rows, v);
  const [first, last] = span(rows);
  const canvas = h('canvas', { role: 'img', 'aria-label': t(`glass_label_${v}`, { city, start: first, end: last }) });
  const read = h('p', { class: 'read' }, t('glass_hint'));
  const ctx = canvas.getContext('2d')!;
  let size = 0;

  const draw = (mark?: { s: number; y: number }) => { if (size) { ctx.clearRect(0, 0, size, size); paint(ctx, size, values, first, last, v, mark); } };
  const look = (e: PointerEvent) => {
    const b = canvas.getBoundingClientRect();
    const { mid, inner, ring } = geometry(size, first, last);
    const [x, y] = [e.clientX - b.left - mid, e.clientY - b.top - mid];
    const year = first + Math.floor((Math.hypot(x, y) - inner) / ring);
    const s = ((Math.round((Math.atan2(y, x) + Math.PI / 2) / STEP) % 12) + 12) % 12;
    if (year < first || year > last) return;
    const d = values.get(`${SEASONS[s]}${year}`);
    read.textContent = `${seasonYear(SEASONS[s]!, year)}: ${d === undefined ? t('no_value') : `${amount(v, d)} ${t('vs_average')}`}`;
    draw({ s, y: year });
  };
  canvas.addEventListener('pointermove', look);
  canvas.addEventListener('pointerdown', look);
  canvas.addEventListener('pointerleave', () => draw());
  new ResizeObserver(() => {
    const w = Math.round(canvas.clientWidth);
    if (!w) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    size = w;
    canvas.width = canvas.height = w * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }).observe(canvas);
  void document.fonts?.ready.then(() => draw());
  const full = fullScale(v);
  return h('figure', { class: 'glass' }, canvas, read,
    legend(v, `${amount(v, -full)} ${t(v === 'temp' ? 'cooler' : 'drier')}`, `${t(v === 'temp' ? 'warmer' : 'wetter')} ${amount(v, full)}`),
    h('figcaption', { class: 'soft small' }, t('glass_caption', { start: first, end: last })));
}
