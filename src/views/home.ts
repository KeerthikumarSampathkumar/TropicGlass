import { simply } from './shared';
import { ribbon } from '../charts';
import { load, type City, type EnsoFile, type GlobeFile } from '../data';
import { dataTable, h } from '../dom';
import { country, num, SEASONS, seasonName, seasonYear, signed } from '../format';
import { amount, legend } from '../glass';
import { t, type Key } from '../i18n';
import { globe, type Dot, type Scene } from '../map';
import { coordinates, km, lookup, placeHref } from '../place';

/** Lower case, without accents, so 'bogota' finds 'Bogotá'. */
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export function search(cities: City[], query: string): City[] {
  const q = plain(query);
  return cities
    .filter((c) => plain(`${c.name} ${c.country} ${country(c)}`).split(' ').some((_, i, w) => w.slice(i).join(' ').startsWith(q)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function headline(e: EnsoFile): Key {
  const s = e.seasons.at(-1)!;
  if (s.phase === 'el_nino' || s.phase === 'la_nina' || s.phase === 'neutral') return `now_${s.phase}`;
  return s.roni > 0 ? 'now_developing_warm' : 'now_developing_cold';
}

function happening(e: EnsoFile | null): HTMLElement {
  const title = h('h2', {}, t('now_title'));
  if (!e?.seasons.length) return h('section', { class: 'now' }, title, h('p', { class: 'big' }, t('now_missing')), h('p', {}, t('missing_body')));
  const s = e.seasons.at(-1)!;
  const tone = s.roni >= 0.45 ? 'is-warm' : s.roni <= -0.45 ? 'is-cool' : '';
  return h('section', { class: `now ${tone}` }, title,
    h('p', { class: 'big' }, t(headline(e))),
    h('p', {}, t('now_reading', { season: seasonYear(s.season, s.year), roni: signed(s.roni, 1) })),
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

const cityLink = (c: City) => h('li', {}, h('a', { href: `#/city/${c.id}` }, h('span', { class: 'name' }, c.name), ' ', h('span', { class: 'soft' }, country(c))));

/** Cities with the fullest records come first, then any place on Earth, looked up as the reader types. */
function finder(cities: City[]): HTMLElement {
  const out = h('ul', { class: 'hits', 'aria-live': 'polite' });
  const said = h('p', { class: 'soft small', 'aria-live': 'polite' });
  let turn = 0;
  let timer = 0;
  let best = '';
  const item = (href: string, name: string, where: string, extra = '') =>
    h('li', {}, h('a', { href }, h('span', { class: 'name' }, name), ' ', h('span', { class: 'soft' }, where), extra && h('span', { class: 'soft small block' }, extra)));
  const draw = (rows: HTMLElement[]) => { best = rows[0]?.querySelector('a')?.getAttribute('href') ?? ''; out.replaceChildren(...rows); };

  const type = () => {
    const mine = ++turn;
    clearTimeout(timer);
    const q = input.value.trim();
    if (!q) return draw([]);
    const point = coordinates(q);
    if (point) return draw([item(placeHref({ ...point, name: '', region: '', country: '', country_code: '' }), `${num(point.lat, 2)}, ${num(point.lon, 2)}`, t('find_point'))]);
    const ours = search(cities, q).slice(0, 4);
    const mineRows = ours.map((c) => item(`#/city/${c.id}`, c.name, country(c), t('find_full')));
    const more = (x: string) => h('li', { class: 'soft' }, x);
    if ([...q].length < 2) return draw(mineRows);
    draw([...mineRows, more(t('find_looking'))]);
    timer = window.setTimeout(() => void lookup(q).then((found) => {
      if (mine !== turn) return;
      // A listed city has its own, fuller page, so do not offer it twice.
      const rows = found.filter((p) => !ours.some((c) => km(c, p) < 25 && plain(c.name) === plain(p.name)))
        .map((p) => item(placeHref(p), p.name, [p.region, country({ country: p.country, country_code: p.country_code })].filter(Boolean).join(', ')));
      draw(mineRows.length + rows.length ? [...mineRows, ...rows].slice(0, 9) : [more(t('find_none', { q }))]);
    }, () => { if (mine === turn) draw([...mineRows, more(t('find_failed'))]); }), 300);
  };
  const input = h('input', { type: 'search', id: 'find', autocomplete: 'off', placeholder: t('find_hint'), onInput: type });
  const here = h('button', { type: 'button', class: 'plain', onClick: () => {
    said.textContent = t('find_locating');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { location.hash = placeHref({ lat: coords.latitude, lon: coords.longitude, name: t('find_here_name'), region: '', country: '', country_code: '' }); },
      () => { said.textContent = t('find_here_failed'); }, { timeout: 15_000, maximumAge: 600_000 });
  } }, t('find_here'));
  return h('form', { role: 'search', onSubmit: (ev: Event) => { ev.preventDefault(); if (best) location.hash = best; } },
    h('label', { for: 'find' }, t('find_label')), h('div', { class: 'find-box' }, input, out), 'geolocation' in navigator && here, said);
}

type Layer = 'temp' | 'rain' | 'warming' | 'link';

/** What the globe shows for one layer at one season. Exported for tests. */
export function scene(layer: Layer, index: number, cities: City[], g: GlobeFile, roni: number | null): Scene {
  const byId = new Map(g.cities.map((c) => [c.id, c]));
  const dots = cities.map((city): Dot => {
    const c = byId.get(city.id);
    if (!c) return { city, value: null, solid: false, text: t('no_value') };
    if (layer === 'temp' || layer === 'rain') {
      const value = c[layer][index] ?? null;
      return { city, value, solid: true, text: value === null ? t('no_value') : `${amount(layer, value)} ${t('vs_average')}` };
    }
    if (layer === 'warming') {
      const { slope, status } = c.warming;
      const clear = status === 'signal' || status === 'signal_unchecked';
      return { city, value: slope, solid: clear, text: slope === null ? t('no_value') : `${signed(slope, 2)} °C ${t('per_decade')}${clear ? '' : `, ${t(status === 'mixed' ? 'short_mixed' : 'short_no_signal')}`}` };
    }
    const { r, status } = c.link[index % 12]!;
    const clear = status === 'signal' || status === 'signal_unchecked';
    const text = clear ? t(r! > 0 ? 'link_wetter' : 'link_drier') : t(`short_${status}` as Key);
    return { city, value: r, solid: clear, text };
  });
  return { scale: layer, dots, roni: layer === 'warming' || layer === 'link' ? null : roni };
}

function explorer(cities: City[], g: GlobeFile, enso: EnsoFile | null, show: (s: Scene) => void): HTMLElement {
  const n = Math.max(...g.cities.map((c) => c.temp.length));
  const has = (i: number) => g.cities.some((c) => c.temp[i] !== null && c.temp[i] !== undefined);
  let [first, last] = [0, n - 1];
  while (first < last && !has(first)) first++;
  while (last > first && !has(last)) last--;
  const roni = new Map(enso?.seasons.map((s) => [`${s.season}${s.year}`, s.roni]));
  const code = (i: number) => SEASONS[i % 12]!;
  const year = (i: number) => g.start + Math.floor(i / 12);
  let layer: Layer = 'temp';
  let index = last;
  let timer = 0;

  const when = h('output', { for: 'time', class: 'when-now' });
  const slider = h('input', { type: 'range', id: 'time', min: first, max: last, value: last, 'aria-label': t('time_label'), onInput: () => { stop(); index = Number(slider.value); paint(); } });
  const play = h('button', { type: 'button', class: 'play', onClick: () => (timer ? stop() : start()) }, t('play'));
  const pick = h('select', { id: 'season', onChange: () => { index = Number(pick.value); paint(); } }, ...SEASONS.map((s, i) => h('option', { value: i }, seasonName(s))));
  const time = h('div', { class: 'time' }, h('div', { class: 'time-top' }, when, play), slider);
  const season = h('div', { class: 'time' }, h('label', { for: 'season' }, t('season')), pick);
  const note = h('p', { class: 'soft small' });
  const key = h('div');
  const layers = (['temp', 'rain', 'warming', 'link'] as const).map((l) =>
    h('button', { type: 'button', onClick: () => { if (layer !== l) { stop(); if (l === 'link') index = 6; else if (layer === 'link') index = last; layer = l; } paint(); } }, t(`layer_${l}`)));
  function stop() { clearInterval(timer); timer = 0; play.textContent = t('play'); }
  function start() {
    if (index >= last) index = first;
    play.textContent = t('pause');
    timer = window.setInterval(() => {
      if (!play.isConnected || index >= last) return stop();
      index++;
      paint();
    }, 160);
  }
  function paint() {
    const moving = layer === 'temp' || layer === 'rain';
    layers.forEach((b, i) => b.setAttribute('aria-pressed', String((['temp', 'rain', 'warming', 'link'] as const)[i] === layer)));
    time.hidden = !moving;
    season.hidden = layer !== 'link';
    slider.value = String(index);
    pick.value = String(index % 12);
    const label = seasonYear(code(index), year(index));
    when.textContent = label;
    slider.setAttribute('aria-valuetext', label);
    note.textContent = t(`layer_note_${layer}`);
    key.replaceChildren(
      layer === 'temp' ? legend('temp', `−2.5 °C`, `+2.5 °C`)
        : layer === 'rain' ? legend('rain', `−80% ${t('drier')}`, `${t('wetter')} +80%`)
          : layer === 'warming' ? legend('warming', `−0.6 °C`, `+0.6 °C ${t('per_decade')}`)
            : legend('link', t('link_drier'), t('link_wetter')));
    show(scene(layer, index, cities, g, roni.get(`${code(index)}${year(index)}`) ?? null));
  }
  paint();
  return h('div', { class: 'explorer' }, h('div', { class: 'layers', role: 'group', 'aria-label': t('layer_label') }, ...layers), time, season, key, note);
}

export async function home(): Promise<HTMLElement> {
  const [enso, list, g] = await Promise.all([load<EnsoFile>('enso'), load<{ cities: City[] }>('cities'), load<GlobeFile>('globe')]);
  const cities = list?.cities ?? [];
  const world = globe((c) => { location.hash = `#/city/${c.id}`; });
  if (!g) world.show({ scale: 'temp', roni: null, dots: cities.map((city) => ({ city, value: null, solid: false, text: t('no_value') })) });
  return h('div', {},
    h('section', { class: 'hero deep' },
      h('div', { class: 'intro' }, h('h1', {}, t('hero_title')), h('p', { class: 'lede' }, t('hero_lede')), simply('home'), finder(cities)),
      world.el,
      g ? explorer(cities, g, enso, world.show) : h('p', { class: 'explorer note' }, t('find_missing'))),
    happening(enso),
    h('section', {}, h('h2', {}, t('all_cities', { n: cities.length })), h('ul', { class: 'cities' }, ...search(cities, '').map(cityLink))));
}
