import { lines } from '../charts';
import { load } from '../data';
import { dataTable, h, link } from '../dom';
import { num, range, signed } from '../format';
import { t } from '../i18n';
import { cellAt, type Place } from '../place';
import * as S from '../stats';
import { simply } from './shared';

interface Water { data_through: string; radius_km: number; years: number[]; cells: number[]; cm: (number | null)[][] }
interface Forest { start: number; countries: Record<string, Record<'loss' | 'fire' | 'primary', (number | null)[]>> }
type Years = [number, number][];

const yearly = (start: number, a: (number | null)[]): Years => a.flatMap((v, i): Years => (v === null ? [] : [[start + i, v]]));
const average = (a: Years, from: number, to: number) => { const v = a.filter(([y]) => y >= from && y <= to).map(([, x]) => x); return v.length ? S.mean(v) : 0; };

function water(w: Water, p: Place): HTMLElement {
  const out = h('section', {}, h('h2', {}, t('water_title')), simply('water'));
  const at = cellAt(w.cells, p);
  if (at === null) return out.append(h('p', {}, t('water_none'))), out;
  const years = yearly(w.years[0]!, w.cm[at]!);
  const r = S.trend(new Map(years));
  const clear = r.low > 0 || r.high < 0;
  const ends = [r.start, r.end].map((y): [number, number] => [y, r.intercept + (r.slope / 10) * y]);
  out.append(
    h('p', { class: 'lede' }, t(!clear ? 'water_flat' : r.slope < 0 ? 'water_down' : 'water_up', { v: num(Math.abs(r.slope), 1), km: w.radius_km, name: p.name })),
    h('p', {}, t('water_range', { v: signed(r.slope, 1), range: range(r, 1, ' cm'), n: r.n, start: r.start, end: r.end })),
    lines(t('water_title'), t('water_axis'), [{ name: t('water_series'), points: years, colour: '--ink' },
      ...(clear ? [{ name: t('series_trend'), points: ends, colour: '--accent', dash: [6, 4] }] : [])], 1),
    dataTable(t('show_table'), [t('year'), t('water_axis')], years.map(([y, x]) => [y, signed(x, 1)])),
    h('p', { class: 'note' }, t('water_note')), h('p', { class: 'soft small' }, t('water_source')));
  return out;
}

/** Hectares in the unit people would use for a number that size. */
const area = (ha: number) => (ha >= 1e6 ? t('forest_million', { v: num(ha / 1e6, 1) }) : t('forest_ha', { v: num(Number(ha.toPrecision(3)), 0) }));

function forest(f: Forest, p: Place): HTMLElement | null {
  const c = f.countries[p.country_code];
  if (!c) return null;
  const [loss, primary] = [yearly(f.start, c.loss), yearly(f.start, c.primary).filter(([y]) => y > f.start)];
  const last = loss.at(-1)![0];
  const country = new Intl.DisplayNames([document.documentElement.lang || 'en'], { type: 'region' }).of(p.country_code) ?? p.country_code;
  const out = h('section', {}, h('h2', {}, t('forest_title', { country })), simply('forest'));
  const source = h('p', { class: 'soft small' }, t('forest_source'), ' ', link('https://github.com/datasets/tree-cover-loss', 'DataHub'), '.');
  if (Math.max(...loss.map(([, x]) => x)) < 100) return out.append(h('p', {}, t('forest_tiny')), source), out;
  const old = primary.some(([, x]) => x >= 50);
  const scale = Math.max(...loss.map(([, x]) => x)) >= 1e6 ? 1e6 : 1e3;
  const show = (a: Years): Years => a.map(([y, x]) => [y, x / scale]);
  out.append(
    h('p', { class: 'lede' }, t('forest_line', { year: last, v: area(loss.at(-1)![1]) })),
    h('p', {}, t('forest_compare', { a: area(average(loss, last - 4, last)), from: last - 4, to: last, b: area(average(loss, 2011, 2015)) }), ' ',
      old && t('forest_primary', { v: area(average(primary, last - 4, last)) })),
    lines(t('forest_title', { country }), t(scale === 1e6 ? 'forest_axis_m' : 'forest_axis_k'), [{ name: t('forest_all'), points: show(loss), colour: '--ink' },
      ...(old ? [{ name: t('forest_old'), points: show(primary), colour: '--third' }] : [])], scale === 1e6 ? 2 : 1),
    dataTable(t('show_table'), [t('year'), t('forest_all'), t('forest_fire'), t('forest_old')],
      loss.map(([y, x], i) => [y, ...[x, c.fire[i], y > f.start ? c.primary[i] : null].map((k) => (typeof k === 'number' ? num(k, 0) : '–'))])),
    h('p', { class: 'note' }, t('forest_note')), source);
  return out;
}

/** Slow changes to land and water. Shown on their own, never beside rainfall as if one explained the other. */
export function land(p: Place): HTMLElement {
  const box = h('div');
  void Promise.all([load<Water>('water'), load<Forest>('forest')]).then(([w, f]) => box.append(...[w && water(w, p), f && forest(f, p)].filter((x): x is HTMLElement => !!x)));
  return box;
}
