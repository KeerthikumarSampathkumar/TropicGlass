import { ribbon } from '../charts';
import { load, type City, type EnsoFile } from '../data';
import { dataTable, h } from '../dom';
import { SEASONS, seasonYear, signed } from '../format';
import { t, type Key } from '../i18n';
import { worldMap } from '../map';

/** Lower case, without accents, so 'bogota' finds 'Bogotá'. */
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export function search(cities: City[], query: string): City[] {
  const q = plain(query);
  return cities
    .filter((c) => plain(`${c.name} ${c.country}`).split(' ').some((_, i, w) => w.slice(i).join(' ').startsWith(q)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function headline(e: EnsoFile): Key {
  const s = e.seasons.at(-1)!;
  if (s.phase === 'el_nino' || s.phase === 'la_nina' || s.phase === 'neutral') return `now_${s.phase}`;
  return s.roni > 0 ? 'now_developing_warm' : 'now_developing_cold';
}

function status(e: EnsoFile | null): HTMLElement {
  if (!e?.seasons.length) {
    return h('section', { class: 'now' }, h('h1', {}, t('now_missing')), h('p', { class: 'lede' }, t('missing_body')), h('p', {}, t('now_explain')));
  }
  const s = e.seasons.at(-1)!;
  const tone = s.roni >= 0.45 ? 'is-warm' : s.roni <= -0.45 ? 'is-cool' : '';
  return h('section', { class: `now ${tone}` },
    h('h1', {}, t(headline(e))),
    h('p', { class: 'lede' }, t('now_reading', { season: seasonYear(s.season, s.year), roni: signed(s.roni, 1) })),
    h('p', {}, s.oni !== null && `${t('now_reading_oni', { oni: signed(s.oni, 1) })} `, t('now_provisional')),
    h('figure', {},
      h('figcaption', {}, h('strong', {}, t('ribbon_title')),
        h('span', { class: 'keys' }, h('span', { class: 'key warm' }, t('el_nino')), h('span', { class: 'key cool' }, t('la_nina')), h('span', { class: 'key mute' }, t('neutral')))),
      ribbon(t('ribbon_label'), t('roni_axis'), e.seasons.map((r) => ({
        x: r.year + (SEASONS.indexOf(r.season as never) + 0.5) / 12, y: r.roni, phase: r.phase, title: `${seasonYear(r.season, r.year)}, ${t(r.phase)}`,
      }))),
      dataTable(t('show_table'), [t('season'), 'RONI', 'ONI', t('kind')],
        [...e.seasons].reverse().map((r) => [seasonYear(r.season, r.year), signed(r.roni, 2), r.oni === null ? '–' : signed(r.oni, 2), t(r.phase)]))),
    h('p', {}, t('now_explain')));
}

function finder(cities: City[]): HTMLElement {
  const list = h('ul', { class: 'cities', 'aria-live': 'polite' });
  const show = (q: string) => {
    const found = search(cities, q);
    list.replaceChildren(...(found.length
      ? found.map((c) => h('li', {}, h('a', { href: `#/city/${c.id}` }, h('span', { class: 'name' }, c.name), ' ', h('span', { class: 'soft' }, c.country))))
      : [h('li', { class: 'none' }, t('find_none', { q }))]));
  };
  const input = h('input', { type: 'search', id: 'find', autocomplete: 'off', onInput: () => show(input.value) });
  const form = h('form', { role: 'search', onSubmit: (ev: Event) => {
    ev.preventDefault();
    const first = search(cities, input.value)[0];
    if (first && input.value.trim()) location.hash = `#/city/${first.id}`;
  } }, h('label', { for: 'find' }, t('find_label')), input);
  show('');
  return h('section', { class: 'finder' }, h('h2', {}, t('find_title')),
    !cities.some((c) => c.ready) && h('p', { class: 'note' }, t('find_missing')),
    form, worldMap(cities, t('map_label')), h('p', { class: 'soft small' }, t('map_note')), list);
}

export async function home(): Promise<HTMLElement> {
  const [enso, cities] = await Promise.all([load<EnsoFile>('enso'), load<{ cities: City[] }>('cities')]);
  return h('div', {}, status(enso), finder(cities?.cities ?? []));
}
