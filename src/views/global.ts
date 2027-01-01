import { lines, rangeLane } from '../charts';
import { load, type Estimate, type GlobalFile } from '../data';
import { dataTable, h, link } from '../dom';
import { num, range, signed } from '../format';
import { t, type Key } from '../i18n';
import { missing, simply } from './shared';

function bars(items: { name: string; e: Estimate }[], digits: number): HTMLElement {
  const limit: [number, number] = [Math.min(0, ...items.map((i) => i.e.low)), Math.max(...items.map((i) => i.e.high))];
  return h('ul', { class: 'ranges' }, ...items.map(({ name, e }) => h('li', {},
    h('span', { class: 'name' }, name),
    rangeLane([{ low: e.low, mid: e.best, high: e.high, kind: e.best >= 0 ? 'el_nino' : 'la_nina' }], limit),
    h('span', { class: 'fig' }, h('strong', {}, `${signed(e.best, 2)} °C`), ' ', h('span', { class: 'soft small' }, range(e, digits, ''))))));
}

const ABOUT = [
  ['drill', 'https://doi.org/10.5194/se-1-5-2010', 'Davies & Davies (2010)'],
  ['mine', 'https://ember-energy.org/latest-insights/global-coal-mine-methane-review-2026/', 'Ember (2026)'],
  ['data', 'https://www.iea.org/topics/artificial-intelligence', 'IEA'],
  ['sea', 'https://dialogue.earth/en/business/concerns-raised-as-data-centres-go-underwater-in-china/', 'Dialogue Earth'],
  ['city', '', ''],
] as const;

export async function global(): Promise<HTMLElement> {
  const g = await load<GlobalFile>('global');
  if (!g) return missing(t('global_missing'));
  const { year, parts } = g.headline;
  const a = parts.anthropogenic;
  const people = new Map(g.human);
  const [year0, v0] = g.co2[0]!;
  const [year1, v1] = g.co2.at(-1)!;
  const m = g.marine_heatwave_days.at(-1);
  return h('div', {},
    h('section', { class: 'now' }, h('h1', {}, t('global_title')),
      h('p', { class: 'lede' }, t('global_lede', { year, best: num(a.best, 2), low: num(a.low, 1), high: num(a.high, 1) })), h('p', {}, t('global_source'))),
    h('section', {}, h('h2', {}, t('global_chart')), simply('global'),
      lines(t('global_chart_label'), t('global_axis'), [
        { name: t('observed'), points: g.observed, colour: '--mute', width: 1.5 },
        { name: t('human'), points: g.human, colour: '--warm', width: 3 }], 2),
      dataTable(t('show_table'), [t('year'), t('observed'), t('human')],
        [...g.observed].reverse().map(([y, v]) => [y, signed(v, 2), people.has(y) ? signed(people.get(y)!, 2) : '–'])),
      h('p', { class: 'note' }, t('global_chart_note'))),
    h('section', {}, h('h2', {}, t('parts_title')), h('p', {}, t('parts_note', { year })),
      bars((['ghg', 'other_human_forcing', 'natural'] as const).map((p) => ({ name: t(`part_${p}`), e: parts[p] })), 1)),
    h('section', {}, h('h2', {}, t('species_title')), h('p', {}, t('species_note')),
      bars([...g.species].sort((x, y) => y.best - x.best).map((s) => ({ name: t(`sp_${s.name}` as Key), e: s })), 2)),
    h('section', { class: 'prose', id: 'what-about' }, h('h2', {}, t('wa_title')), h('p', {}, t('wa_intro')),
      ...ABOUT.map(([k, url, name]) => h('div', {}, h('h3', {}, t(`wa_${k}_q`)), h('p', {}, t(`wa_${k}_a`), url && ' ', url && link(url, name))))),
    h('div', { class: 'pair' },
      h('section', {}, h('h2', {}, t('co2_title')), h('p', {}, t('co2_line', { v: num(v1, 0), year: year1, v0: num(v0, 0), year0 })),
        lines(t('co2_title'), t('co2_axis'), [{ name: t('co2_title'), points: g.co2, colour: '--ink' }], 1),
        dataTable(t('show_table'), [t('year'), t('co2_axis')], [...g.co2].reverse().map(([y, v]) => [y, num(v, 1)]))),
      m && h('section', {}, h('h2', {}, t('mhw_title')), h('p', {}, t('mhw_line', { v: num(m[1], 0), year: m[0], low: num(m[2], 0), high: num(m[3], 0) }), ' ', t('mhw_note')),
        lines(t('mhw_title'), t('mhw_axis'), [{ name: t('mhw_title'), points: g.marine_heatwave_days.map((r) => [r[0], r[1]]), colour: '--ink' }], 0),
        dataTable(t('show_table'), [t('year'), t('mhw_axis')], [...g.marine_heatwave_days].reverse().map((r) => [r[0], `${num(r[1], 0)} (${range({ low: r[2], high: r[3] }, 0, '')})`])))));
}
