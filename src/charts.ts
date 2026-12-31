import {
  BarController, BarElement, Chart, Legend, LinearScale, LineController, LineElement, PointElement,
  ScatterController, Tooltip, type ChartConfiguration, type ChartOptions, type TooltipItem,
} from 'chart.js';
import { h } from './dom';
import { lang } from './i18n';
import type { Phase } from './data';

Chart.register(BarController, BarElement, Legend, LinearScale, LineController, LineElement, PointElement, ScatterController, Tooltip);

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
let live: Chart[] = [];

/** Charts hold canvas memory, so clear them when the view changes. */
export function destroyCharts(): void {
  live.forEach((c) => c.destroy());
  live = [];
}

export const phaseColour = (p: Phase | null) =>
  css(p === 'el_nino' ? '--warm' : p === 'la_nina' ? '--cool' : p === 'neutral' ? '--mute' : '--faint');

/** Draw once the canvas is in the page, so Chart.js can measure it. */
function draw(label: string, tall: boolean, config: () => ChartConfiguration<any, any, any>): HTMLElement {
  const canvas = h('canvas', { role: 'img', 'aria-label': label });
  const box = h('div', { class: tall ? 'chart tall' : 'chart' }, canvas);
  requestAnimationFrame(() => {
    if (canvas.isConnected) live.push(new Chart(canvas, config()));
  });
  return box;
}

const formatTick = (digits?: number) => (v: string | number) =>
  new Intl.NumberFormat(lang, digits === undefined ? {} : { minimumFractionDigits: digits }).format(Number(v));

function options(yTitle: string, min: number, max: number, legend: boolean,
  label: (i: TooltipItem<any>) => string | string[], title: (i: TooltipItem<any>) => string): ChartOptions<any> {
  const text = css('--ink-2');
  const font = { family: css('--font'), size: 13 };
  return {
    animation: false, responsive: true, maintainAspectRatio: false,
    interaction: { mode: 'nearest', axis: 'x', intersect: false },
    scales: {
      x: { type: 'linear', offset: false, min, max, grid: { display: false }, border: { color: css('--line') },
        ticks: { color: text, font, maxRotation: 0, autoSkipPadding: 16, precision: 0, callback: (v: string | number) => (Number.isInteger(Number(v)) ? String(v) : '') } },
      y: { title: { display: true, text: yTitle, color: text, font }, grid: { color: css('--line') }, border: { display: false },
        ticks: { color: text, font, maxTicksLimit: 6, callback: formatTick() } },
    },
    plugins: {
      legend: { display: legend, align: 'start', position: 'top', labels: { color: css('--ink'), font, usePointStyle: true, boxHeight: 8 } },
      tooltip: { displayColors: false, bodyFont: font, titleFont: font, callbacks: { label, title: (i: TooltipItem<any>[]) => (i[0] ? title(i[0]) : '') } },
    },
  };
}

export interface Bar { x: number; y: number; phase: Phase; title: string }

export function ribbon(label: string, yTitle: string, bars: Bar[]): HTMLElement {
  return draw(label, false, () => ({
    type: 'bar',
    data: { datasets: [{ data: bars, parsing: false, backgroundColor: bars.map((b) => phaseColour(b.phase)), barPercentage: 1, categoryPercentage: 1, barThickness: 'flex' }] },
    options: options(yTitle, Math.floor(bars[0]!.x), Math.ceil(bars.at(-1)!.x), false,
      (i) => `${(i.raw as Bar).y.toFixed(2)} °C`, (i) => (i.raw as Bar).title),
  }));
}

export interface Line { name: string; points: [number, number][]; colour: string; width?: number; dash?: number[] }

/** Break the line where years are missing, so a gap never looks like data. Exported for tests. */
export function withGaps(points: [number, number][]): { x: number; y: number | null }[] {
  return points.flatMap(([x, y], i) => {
    const before = points[i - 1];
    return before && x - before[0] > 1 ? [{ x: before[0] + 1, y: null }, { x, y }] : [{ x, y }];
  });
}

export function lines(label: string, yTitle: string, series: Line[], digits: number): HTMLElement {
  const xs = series.flatMap((s) => s.points.map((p) => p[0]));
  const nf = new Intl.NumberFormat(lang, { maximumFractionDigits: digits, minimumFractionDigits: digits });
  return draw(label, false, () => ({
    type: 'line',
    data: {
      datasets: series.map((s) => ({
        label: s.name, data: s.dash ? s.points.map(([x, y]) => ({ x, y })) : withGaps(s.points), borderColor: css(s.colour), backgroundColor: css(s.colour),
        // A year with gaps on both sides has no line, so mark every year of a broken series.
        borderWidth: s.width ?? 2, borderDash: s.dash ?? [], pointRadius: !s.dash && withGaps(s.points).length > s.points.length ? 2.5 : 0, pointHoverRadius: 5, pointStyle: 'circle',
      })),
    },
    options: options(yTitle, Math.min(...xs), Math.max(...xs), series.length > 1,
      (i) => `${i.dataset.label}: ${nf.format((i.raw as { y: number }).y)}`, (i) => String((i.raw as { x: number }).x)),
  }));
}

export interface DotGroup { name: string; phase: Phase; points: [number, number][] }

/** Shape as well as colour tells the groups apart. */
export function dots(label: string, yTitle: string, groups: DotGroup[], digits: number, mean: { name: string; value: number } | null): HTMLElement {
  const xs = groups.flatMap((g) => g.points.map((p) => p[0]));
  const [min, max] = [Math.min(...xs) - 1, Math.max(...xs) + 1];
  const nf = new Intl.NumberFormat(lang, { maximumFractionDigits: digits, minimumFractionDigits: digits });
  return draw(label, true, () => ({
    type: 'scatter',
    data: {
      datasets: [
        ...groups.filter((g) => g.points.length).map((g) => ({
          label: g.name, data: g.points.map(([x, y]) => ({ x, y })),
          pointStyle: g.phase === 'neutral' ? 'circle' : g.phase === 'brief' ? 'crossRot' : 'triangle',
          rotation: g.phase === 'la_nina' ? 180 : 0,
          radius: g.phase === 'el_nino' || g.phase === 'la_nina' ? 7 : 4, hoverRadius: 9,
          backgroundColor: phaseColour(g.phase), borderColor: g.phase === 'brief' ? css('--mute') : css('--paper'), borderWidth: 1.5,
        })),
        ...(mean ? [{ type: 'line' as const, label: mean.name, data: [{ x: min, y: mean.value }, { x: max, y: mean.value }],
          borderColor: css('--mute'), borderWidth: 1.5, borderDash: [5, 4], pointRadius: 0, pointHoverRadius: 0, pointStyle: 'line' }] : []),
      ],
    },
    options: options(yTitle, min, max, true,
      (i) => `${i.dataset.label}: ${nf.format((i.raw as { y: number }).y)}`,
      (i) => String(Math.round((i.raw as { x: number }).x))),
  }));
}

/** A range bar with a mark at the best estimate, on a lane shared by its neighbours. */
export function rangeLane(items: { low: number; mid: number; high: number; kind: string; faded?: boolean }[], limit: [number, number]): HTMLElement {
  const [a, b] = limit;
  const at = (v: number) => ((Math.min(Math.max(v, a), b) - a) / (b - a)) * 100;
  return h('span', { class: 'lane', 'aria-hidden': 'true' },
    h('span', { class: 'zero', style: `left:${at(0)}%` }),
    ...items.map((i) => h('span', { class: `track ${i.kind}${i.faded ? ' faded' : ''}` },
      h('span', { class: 'bar', style: `left:${at(i.low)}%;width:${at(i.high) - at(i.low)}%` }),
      h('span', { class: 'mark', style: `left:${at(i.mid)}%` }))));
}
