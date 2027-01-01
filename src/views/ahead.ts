import { rangeLane } from '../charts';
import type { Variable } from '../data';
import { dataTable, h, link } from '../dom';
import { monthYear, num, range, signed, unit } from '../format';
import { lang, t, type Key } from '../i18n';
import { age } from '../age';
import { simply } from './shared';
import { Busy, cellAt, days, lean, months, regionOf, weeks, type Day, type Month, type Place, type Projections, type Scenario, type TrackRecord, type Week } from '../place';

const day = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang, { timeZone: 'UTC', ...o }).format(new Date(`${iso}T00:00Z`));
const word = (v: Variable, up: boolean) => t(up ? (v === 'rain' ? 'wetter' : 'warmer') : v === 'rain' ? 'drier' : 'cooler');
const leaning = (v: Variable, chance: number, shift: number) => { const l = lean(v, chance, shift); return l ? t('ahead_lean', { word: word(v, l === 'up') }) : t('ahead_no_lean'); };
const list = (a: string[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(a);

function daily(d: Day[]): HTMLElement {
  return h('div', { class: 'scroll', tabindex: 0 }, h('table', { class: 'days' },
    h('thead', {}, h('tr', {}, ...[t('ahead_day'), t('ahead_temps'), t('rain'), t('ahead_chance')].map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', {}, ...d.map((x) => h('tr', {}, h('th', { scope: 'row' }, day(x.date, { weekday: 'short', day: 'numeric', month: 'short' })),
      h('td', {}, `${num(x.low, 0)}–${num(x.high, 0)} °C`), h('td', {}, `${num(x.rain, x.rain > 0 && x.rain < 10 ? 1 : 0)} mm`), h('td', {}, x.chance === null ? '–' : `${num(x.chance, 0)}%`))))));
}

function weekly(w: Week[], v: Variable): HTMLElement {
  return h('ul', { class: 'ranges' }, ...w.map((x) => {
    const { chance, shift } = x[v];
    const clear = lean(v, chance, shift) !== null;
    return h('li', {}, h('span', { class: 'name' }, t('ahead_week', { date: day(x.start, { day: 'numeric', month: 'long' }) })),
      h('span', { class: clear ? 'name' : 'soft' }, leaning(v, chance, shift)),
      h('span', { class: 'soft small wide' }, t(`ahead_week_${v}`, { p: num(chance, 0), v: v === 'rain' ? `${signed(shift, 0)} mm` : `${signed(shift, 1)} °C` })));
  }));
}

function monthly(m: Month[], v: Variable): HTMLElement[] {
  const u = v === 'rain' ? ' mm' : ' °C';
  const d = v === 'rain' ? 0 : 1;
  const most = Math.max(...m.flatMap((x) => [Math.abs(x[v].low), Math.abs(x[v].high)]), v === 'rain' ? 20 : 1);
  const groups = (['up', 'down'] as const).map((way) => [way, m.filter((x) => lean(v, x[v].chance, x[v].shift) === way).map((x) => monthYear(x.month))] as const).filter(([, x]) => x.length);
  return [
    h('p', { class: 'lede' }, groups.length ? groups.map(([way, x]) => t('ahead_months_lean', { months: list(x), word: word(v, way === 'up') })).join(' ') : t('ahead_months_none')),
    h('ul', { class: 'ranges' }, ...m.map((x) => {
      const o = x[v];
      const clear = lean(v, o.chance, o.shift) !== null;
      return h('li', {}, h('span', { class: 'name' }, monthYear(x.month)), h('span', { class: clear ? 'name' : 'soft' }, leaning(v, o.chance, o.shift)),
        rangeLane([{ low: o.low, mid: o.shift, high: o.high, kind: v === 'rain' ? (o.shift > 0 ? 'wet' : 'dry') : o.shift > 0 ? 'el_nino' : 'la_nina', faded: !clear }], [-most, most]),
        h('span', { class: 'soft small wide' }, t('ahead_month_line', { v: signed(o.shift, d) + u, range: range(o, d, u), usual: num(o.usual, d) + u, p: num(o.chance, 0), n: o.runs, word: word(v, true) })));
    })),
  ];
}

/** How often past runs of the same model were right here. Shows nothing if the scores are not there yet. */
function trackRecord(p: Place, v: Variable): HTMLElement {
  const box = h('div', { class: 'record adv' });
  void once('record', () => fetch(`${import.meta.env.BASE_URL}track-record.json`).then((r) => (r.ok ? (r.json() as Promise<TrackRecord>) : null)).catch(() => null)).then((d) => {
    const at = d && cellAt(d.cells, p);
    if (!d || at === null) return;
    box.append(h('h4', {}, t('record_title')), h('ul', { class: 'ranges' }, ...(['near', 'far'] as const).map((k) => {
      const [n, right, guess, verdict] = d[`${v}_${k}`][at]!;
      const say = ({ 2: 'record_better', 1: 'record_unclear', [-1]: 'record_worse', 0: 'record_few' } as Record<number, Key>)[verdict]!;
      return h('li', {}, h('span', {}, t(`record_${k}`)), h('span', { class: verdict === 2 ? 'name' : 'soft' }, t(say)),
        h('span', { class: 'soft small wide' }, t(verdict === 0 ? 'record_few_line' : 'record_line', { right, guess, n })));
    })), h('p', { class: 'soft small' }, t(`record_note_${v}`, { start: d.years[0], end: d.years[1] })));
  });
  return box;
}

const SCENARIOS: Scenario[] = ['ssp126', 'ssp245', 'ssp370'];
function longTerm(data: Projections, p: Place, v: Variable): HTMLElement[] {
  const r = regionOf(data.regions, p);
  if (!r) return [h('p', {}, t('ahead_failed'))];
  const u = unit(v);
  const d = v === 'rain' ? 0 : 1;
  const span = (i: number) => data.periods[i]!.join('–');
  const agreed = (x: { agree: number; mid: number }) => x.agree >= 0.8 && x.mid !== 0;
  const mid = r[v].ssp245[1]!;
  const most = Math.max(...SCENARIOS.flatMap((s) => r[v][s].flatMap((x) => [Math.abs(x.low), Math.abs(x.high)])));
  const figure = { region: r.name, period: span(1), base: data.baseline.join('–'), v: signed(mid.mid, d) + u, range: range(mid, d, u) };
  return [
    h('p', { class: 'lede' }, v === 'rain' && !agreed(mid) ? t('ahead_long_split', figure) : t(`ahead_long_${v}`, figure)),
    ...data.periods.map((_, i) => h('div', {}, h('h4', {}, span(i)), h('ul', { class: 'ranges' }, ...SCENARIOS.map((s) => {
      const x = r[v][s][i]!;
      const ok = agreed(x);
      return h('li', {}, h('span', {}, t(`ahead_${s}`)), h('span', { class: ok ? 'name' : 'soft' }, ok ? signed(x.mid, d) + u : t('ahead_split')),
        rangeLane([{ ...x, kind: v === 'rain' ? (x.mid > 0 ? 'wet' : 'dry') : 'el_nino', faded: !ok }], [-most, most]),
        h('span', { class: 'soft small wide' }, t('ahead_models', { range: range(x, d, u), n: x.n })));
    })))),
    h('p', { class: 'note' }, t('ahead_long_note', { region: r.name }), r.sea && ` ${t('ahead_sea')}`, ' ', link(data.url, t('ahead_source_ipcc')), '.'),
  ];
}

const cache = new Map<string, Promise<unknown>>();
function once<T>(key: string, make: () => Promise<T>): Promise<T> {
  let p = cache.get(key) as Promise<T> | undefined;
  if (!p) { p = make(); p.catch(() => cache.delete(key)); cache.set(key, p); }
  return p;
}
const projections = () => once('ipcc', () => fetch(`${import.meta.env.BASE_URL}projections.json`).then((r) => { if (!r.ok) throw new Error(`projections: HTTP ${r.status}`); return r.json() as Promise<Projections>; }));

/** Everything that looks forward. Each part loads, and can fail, by itself. */
export function ahead(p: Place, v: Variable): HTMLElement {
  const at = `${p.lat},${p.lon}`;
  const part = <T>(key: string, title: Key, make: () => Promise<T>, draw: (x: T) => HTMLElement[], open = true): HTMLElement => {
    const box = h('div', { 'aria-live': 'polite' }, h('p', { class: 'soft' }, t('loading')));
    const run = () => void once(key, make).then((x) => box.replaceChildren(...draw(x)), (e: unknown) => {
      console.error(e);
      box.replaceChildren(h('p', {}, t(e instanceof Busy ? 'place_busy' : 'ahead_failed'), ' ', h('button', { type: 'button', class: 'plain', onClick: () => { box.replaceChildren(h('p', { class: 'soft' }, t('loading'))); run(); } }, t('try_again'))));
    });
    run();
    return h('details', { class: 'part', open: open && (age !== 'child' || title === 'ahead_days_title') }, h('summary', {}, t(title)), box);
  };
  const empty = <T>(x: T[], draw: () => HTMLElement[]) => (x.length ? draw() : [h('p', {}, t('ahead_failed'))]);
  return h('section', { class: 'ahead' }, h('h2', {}, t('ahead_title')), simply('ahead'), h('p', {}, t('ahead_intro')),
    part(`days ${at}`, 'ahead_days_title', () => days(p), (x) => empty(x, () => [daily(x), h('p', { class: 'note' }, t('ahead_days_note'))])),
    part(`weeks ${at}`, 'ahead_weeks_title', () => weeks(p), (x) => empty(x, () => [weekly(x, v), h('p', { class: 'note' }, t(`ahead_weeks_note_${v}`))]), false),
    part(`months ${at}`, 'ahead_months_title', () => months(p), (x) => empty(x, () => [...monthly(x, v), trackRecord(p, v), h('p', { class: 'note' }, t('ahead_months_note')),
      dataTable(t('show_table'), [t('ahead_month'), t('ahead_usual'), t('ahead_shift'), t('ahead_low'), t('ahead_high')], x.map((m) => [monthYear(m.month), ...[m[v].usual].map((k) => num(k, v === 'rain' ? 0 : 1)), ...[m[v].shift, m[v].low, m[v].high].map((k) => signed(k, v === 'rain' ? 0 : 1))]))])),
    part('ipcc', 'ahead_long_title', projections, (x) => longTerm(x, p, v)));
}
