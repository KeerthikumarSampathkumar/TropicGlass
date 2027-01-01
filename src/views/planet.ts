import { age, type Age } from '../age';
import { lines } from '../charts';
import { load, type GlobalFile } from '../data';
import { dataTable, h, link } from '../dom';
import { num } from '../format';
import { lang, t } from '../i18n';
import P from '../planet.json';
import { missing } from './shared';

type Years = [number, number][];
type Topic = keyof typeof P.topics;
type Chart = keyof typeof P.charts;
type Group = keyof typeof P.groups;
type Source = keyof typeof P.sources;
export interface PlanetFile {
  sea_ice: Years; ice_sheets: Years; glaciers: Years; sea_level: Years; ocean_heat: Years; forest_area: Years; tree_loss: Years; hunger: Years;
  red_list: { assessed: number; threatened: number; groups: Record<Group, { judged: number; percent: number }> };
}
interface Life { who: string; simple: string; full: string; source: string; source2?: string }

const CHARTS: Record<Topic, Chart[]> = {
  forests: ['forest_area', 'tree_loss'], heat: ['warming', 'co2'], ice: ['sea_ice', 'ice_sheets', 'glaciers'], oceans: ['sea_level', 'ocean_heat'],
  wildlife: [], people: ['hunger'], better: ['forest_area'],
};
/** One chart is enough for a young reader. */
const chartsFor = (topic: Topic, who: Age) => (who === 'child' ? CHARTS[topic].slice(0, 1) : CHARTS[topic]);

const at = (a: Years, y: number) => a.find(([x]) => x === y)?.[1] ?? NaN;
const last = (a: Years) => a.at(-1)!;
const average = (a: Years) => a.reduce((s, [, v]) => s + v, 0) / a.length;
/** Least-squares change per year. */
export function slope(a: Years): number {
  const [mx, my] = [a.reduce((s, [x]) => s + x, 0) / a.length, average(a)];
  return a.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / a.reduce((s, [x]) => s + (x - mx) ** 2, 0);
}

const PITCH_HA = 0.714; // a 105 by 68 metre football pitch
const POOL_TONNES = 2500; // an Olympic pool
const MINUTES = 365.25 * 24 * 60;

/** Every number used in the text, worked out from the records so that the two can't disagree. */
export function figures(d: PlanetFile, g: Pick<GlobalFile, 'human' | 'co2'>): Record<string, string> {
  const forest = d.forest_area;
  const [f0, f1] = [forest.at(-2)!, last(forest)];
  const net = (f0[1] - f1[1]) / (f1[0] - f0[0]);
  const eighties = average(d.sea_ice.filter(([y]) => y >= 1980 && y <= 1989));
  const lately = average(d.sea_ice.slice(-10));
  const whole = d.ice_sheets;
  const sheets = -slope(whole);
  const human = g.human;
  const co2 = g.co2;
  const recent = d.hunger.filter(([y]) => y >= 2010);
  const [high, low] = [recent.reduce((a, b) => (b[1] > a[1] ? b : a)), recent.reduce((a, b) => (b[1] < a[1] ? b : a))];
  const r = d.red_list;
  const back = (a: Years, n: number) => last(a)[1] - at(a, last(a)[0] - n);
  return {
    forest_start: num(forest[0]![1], 0), forest_end: num(f1[1], 0), forest_year: String(f1[0]), forest_lost: num(Math.round((forest[0]![1] - f1[1]) / 10) * 10, 0),
    net_loss_before: num((at(forest, 2015) - at(forest, 2020)) / 5, 1), net_loss: num(net, 1), net_loss_90s: num((at(forest, 1990) - at(forest, 2000)) / 10, 1), pitches: num((net * 1e6) / PITCH_HA / MINUTES, 0),
    co2_start: num(co2[0]![1], 0), co2_end: num(last(co2)[1], 0), co2_year: String(last(co2)[0]), co2_up: num(100 * (last(co2)[1] / co2[0]![1] - 1), 0), co2_rate: num(back(co2, 10) / 10, 1),
    warming: num(last(human)[1], 1), warm_rate: num(back(human, 10), 1),
    ice_then: num(eighties, 1), ice_now: num(lately, 1), ice_drop: num(100 * (1 - lately / eighties), 0),
    sheet_lost: num(Math.round(-last(whole)[1] / 100) * 100, 0), sheet_rate: num(Math.round(sheets / 10) * 10, 0),
    ice_tonnes: num(Math.round((sheets * 1e9) / MINUTES / 60 / 1000) * 1000, 0), ice_pools: num((sheets * 1e9) / MINUTES / 60 / POOL_TONNES, 0), glacier: num(-last(d.glaciers)[1], 0),
    sea_cm: num(last(d.sea_level)[1] / 10, 0), sea_year: String(last(d.sea_level)[0]), sea_rate: num(slope(d.sea_level.slice(-10)), 1), sea_rate_old: num(slope(d.sea_level.slice(0, 10)), 1),
    hungry: num(last(d.hunger)[1], 0), hunger_year: String(last(d.hunger)[0]), hunger_2002: num(at(d.hunger, 2002), 0), hunger_low: num(low[1], 0), hunger_low_year: String(low[0]),
    hunger_fall: num(high[1] - last(d.hunger)[1], 0), hunger_high_year: String(high[0]),
    assessed: num(Math.round(r.assessed / 1000) * 1000, 0), threatened: num(r.threatened, 0), threatened_pct: num((100 * r.threatened) / r.assessed, 0),
    ...Object.fromEntries(Object.entries(r.groups).map(([k, v]) => [k, String(v.percent)])),
  };
}

/** Fill the gaps in a sentence. An unknown gap is an error, never a blank. */
export function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = values[k];
    if (v === undefined || v === 'NaN') throw new Error(`no figure for ${k}`);
    return v;
  });
}

/** A hundred dots with some filled: a share that a seven-year-old can count. */
function hundred(n: number, label: string): HTMLElement {
  return h('span', { class: 'hundred', role: 'img', 'aria-label': label }, ...Array.from({ length: 100 }, (_, i) => h('i', { class: i < n ? 'on' : '' })));
}

function chart(key: Chart, d: PlanetFile, g: GlobalFile): HTMLElement {
  const c = P.charts[key];
  const points: Years = key === 'warming' ? g.human : key === 'co2' ? g.co2.map(([y, v]): [number, number] => [y, v]) : d[key];
  const digits = { forest_area: 0, tree_loss: 1, warming: 2, co2: 0, sea_ice: 2, ice_sheets: 0, glaciers: 1, sea_level: 0, ocean_heat: 1, hunger: 0 }[key];
  return h('figure', { class: 'record-chart' }, h('figcaption', {}, h('h3', {}, c.title), age === 'child' && h('p', {}, c.child)),
    lines(c.title, c.axis, [{ name: c.title, points, colour: '--ink' }], digits),
    age !== 'child' && dataTable(t('show_table'), [t('year'), c.axis], points.map(([y, v]) => [y, num(v, digits)])));
}

function threat(d: PlanetFile): HTMLElement {
  const rows = (Object.entries(d.red_list.groups) as [Group, { percent: number }][]).sort((a, b) => b[1].percent - a[1].percent);
  return h('div', { class: 'threat' }, h('h3', {}, P.ui.threat_title), h('ul', { class: 'dots' }, ...(age === 'child' ? rows.filter(([k]) => ['amphibians', 'mammals', 'birds'].includes(k)) : rows)
    .map(([k, v]) => h('li', {}, hundred(v.percent, fill(P.ui.threat_line, { n: String(v.percent), group: P.groups[k] })), h('strong', {}, String(v.percent)), ' ', P.groups[k]))));
}

function levels(values: Record<string, string>): HTMLElement {
  const box = h('ul', { class: 'dots', 'aria-live': 'polite' });
  const keys = ['1.5', '2', '3.2'] as const;
  const buttons = keys.map((k) => h('button', { type: 'button', 'aria-pressed': 'false', onClick: () => choose(k) }, fill(P.ui.levels_button, { v: num(Number(k), k === '2' ? 0 : 1) })));
  const choose = (k: (typeof keys)[number]) => {
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(keys[i] === k)));
    box.replaceChildren(...(Object.entries(P.levels[k]) as [keyof typeof P.ui.levels_kinds, number][]).map(([kind, n]) =>
      h('li', {}, hundred(n, `${n} in 100 ${P.ui.levels_kinds[kind]}`), h('strong', {}, String(n)), ' ', P.ui.levels_kinds[kind])));
  };
  choose('1.5');
  return h('section', {}, h('h2', {}, P.ui.levels_title), h('p', {}, P.ui.levels_intro[age], ' ', fill(P.ui.levels_now, values)),
    h('div', { class: 'tabs', role: 'group', 'aria-label': P.ui.levels_title }, ...buttons), box,
    h('p', { class: 'soft small' }, link(...flip('warren'))));
}
const flip = (k: string): [string, string] => { const [name, url] = P.sources[k as Source]!; return [url!, name!]; };

export async function planet(path: string): Promise<HTMLElement> {
  const [d, g] = await Promise.all([load<PlanetFile>('planet'), load<GlobalFile>('global')]);
  if (!d || !g) return missing(P.ui.missing);
  const topic: Topic = path in P.topics ? (path as Topic) : 'forests';
  const T = P.topics[topic];
  const values = figures(d, g);
  const say = (s: Record<Age, string>) => fill(s[age], values);
  const used = new Set<string>();
  const cite = (...keys: (string | undefined)[]) => { keys.forEach((k) => k && used.add(k)); };
  cite('past_source' in T ? T.past_source : undefined, T.future_source, 'speed_source' in T ? T.speed_source : undefined);
  const life = (T.life as Life[]).map((x) => {
    cite(x.source, x.source2);
    return h('li', { class: x.who }, h('span', { class: 'who' }, P.who[x.who as keyof typeof P.who]), h('span', {}, fill(age === 'child' ? x.simple : x.full, values),
      age === 'adult' && h('span', { class: 'soft small block' }, link(...flip(x.source)), ...(x.source2 ? ['; ', link(...flip(x.source2))] : []))));
  });
  const worry = age === 'adult' ? null : P.ui.worry[age];
  return h('div', { lang: 'en', dir: 'ltr', class: 'planet' },
    h('section', { class: 'deep solo' }, h('h1', {}, P.ui.title), h('p', { class: 'lede' }, P.ui.intro[age]), lang !== 'en' && h('p', { class: 'soft' }, P.ui.english),
      h('div', { class: 'topics', role: 'navigation', 'aria-label': P.ui.title }, ...(Object.keys(P.topics) as Topic[]).map((k) =>
        h('a', { href: `#/planet/${k}`, ...(k === topic ? { 'aria-current': 'page' } : {}) }, P.topics[k].name)))),
    h('section', {}, h('h2', {}, `${T.name}: ${P.ui.past.toLowerCase()}`), h('p', { class: 'lede' }, say(T.past)),
      topic === 'wildlife' ? threat(d) : h('div', { class: 'charts' }, ...chartsFor(topic, age).map((k) => chart(k, d, g)))),
    h('section', {}, h('h2', {}, P.ui.speed), h('p', { class: 'lede' }, say(T.speed))),
    h('section', {}, h('h2', {}, P.ui.life), h('ol', { class: 'life' }, ...life)),
    h('section', {}, h('h2', {}, P.ui.future), h('p', { class: 'lede' }, say(T.future))),
    ['heat', 'wildlife', 'forests'].includes(topic) && levels(values),
    h('section', {}, h('h2', {}, P.ui.help), h('p', { class: 'lede' }, say(T.help)), worry && h('p', { class: 'note' }, worry)),
    h('section', {}, h('h2', {}, P.ui.sources), h('ul', { class: 'plain' }, ...[...used].map((k) => h('li', {}, link(...flip(k))))), h('p', { class: 'soft small' }, P.ui.records, ' ', link('#/methods', t('nav_methods')))));
}
