import { dots, lines, rangeLane } from '../charts';
import {
  isCompared, load, shown, type City, type CityFile, type Comparison, type EventPhase, type Link, type Pattern, type Result, type SeasonRow, type Station, type Trend, type Variable,
} from '../data';
import { dataTable, h, link } from '../dom';
import { glass } from '../glass';
import { country, digits, localSeason, monthYear, date, num, range, seasonName, signed, unit } from '../format';
import { t, type Key } from '../i18n';
import en from '../locales/en.json';
import { picture, shareButtons } from '../share';
import type { Place } from '../place';
import { ahead } from './ahead';
import { land as landAndWater } from './land';
import { missing, simply } from './shared';

const EVENTS: EventPhase[] = ['el_nino', 'la_nina'];
const clear = (r: Result): boolean => r.status === 'signal' || r.status === 'signal_unchecked';

const linked = (l: Link | undefined): l is Extract<Link, { r: number }> => !!l && 'r' in l;
const clearLink = (l: Link | undefined) => linked(l) && (l.status === 'signal' || l.status === 'signal_unchecked');
const seasonClear = (row: SeasonRow) => clearLink(row.link) || EVENTS.some((p) => clear(row[p]));
const toward = (r: number, v: Variable) => t(r > 0 ? (v === 'rain' ? 'wetter' : 'warmer') : v === 'rain' ? 'drier' : 'cooler');

/** One or two plain sentences on what the season comparison found. */
export function findings(city: string, v: Variable, rows: SeasonRow[]): { head: string; body: string } {
  const good = rows.filter(seasonClear);
  if (!good.length) {
    const all = rows.flatMap((row) => [row.link, row.el_nino, row.la_nina]);
    const kind = all.some((x) => x?.status === 'mixed') ? 'mixed' : all.some((x) => x?.status === 'no_signal') ? 'none' : 'unavailable';
    return { head: t(`head_${kind}_${v}` as Key, { city }), body: '' };
  }
  const head = t(`head_some_${v}` as Key, { city, n: good.length });
  const links = good.filter((row) => clearLink(row.link));
  let body: string;
  let unchecked: boolean;
  if (links.length) {
    const top = links.reduce((a, b) => (Math.abs((b.link as { r: number }).r) > Math.abs((a.link as { r: number }).r) ? b : a));
    const r = (top.link as { r: number }).r;
    body = t(`says_link_${v}`, { season: seasonName(top.season), up: toward(r, v), down: toward(-r, v) });
    unchecked = top.link.status === 'signal_unchecked';
  } else {
    const all = good.flatMap((row) => EVENTS.filter((p) => clear(row[p])).map((phase) => ({ row, phase, r: row[phase] as Comparison })));
    const top = all.reduce((a, b) => (Math.abs(shown(b.r).diff) > Math.abs(shown(a.r).diff) ? b : a));
    const diff = shown(top.r).diff;
    body = t(`says_${diff > 0 ? 'more' : 'less'}_${v}` as Key, { season: seasonName(top.row.season), phase: t(top.phase), v: num(Math.abs(diff), digits(v)) });
    unchecked = top.r.status === 'signal_unchecked';
  }
  return { head, body: unchecked ? `${body} ${t('says_unchecked')}` : body };
}

/** The overall verdict for one season. */
export function overall(row: SeasonRow, v: Variable): string {
  if (clearLink(row.link)) return t('overall_link', { word: toward((row.link as { r: number }).r, v) });
  if (seasonClear(row)) return t('overall_part');
  return t(`short_${row.link?.status ?? 'too_few'}` as Key);
}

/** The verdict in a word or two, for the season list. */
export function verdict(r: Result, v: Variable): string {
  if (!isCompared(r) || !clear(r)) return t(`short_${r.status}` as Key);
  return t(r.diff > 0 ? (v === 'rain' ? 'wetter' : 'warmer') : v === 'rain' ? 'drier' : 'cooler');
}

function explain(row: SeasonRow, phase: EventPhase, v: Variable): HTMLElement {
  const r = row[phase];
  const counts = { phase: t(phase), n: row.n[phase], m: row.n.neutral };
  if (!isCompared(r)) return h('p', {}, t(`detail_${r.status}` as Key, counts));
  const d = shown(r);
  const u = unit(v);
  const second = r.second && (v === 'rain' ? `${signed(r.second.diff, 0)} mm (${range(r.second, 0, ' mm')})` : `${signed(r.second.diff, 1)} °C (${range(r.second, 1, ' °C')})`);
  return h('p', {}, h('strong', {}, t('detail_line', { ...counts, diff: signed(d.diff, digits(v)) + u, range: range(d, digits(v), u) })), ' ',
    t(r.status === 'no_signal' && clearLink(row.link) ? 'detail_alone' : `detail_${r.status}` as Key),
    r.status === 'mixed' && r.volcano_check === 'weakens' && ` ${t('check_volcano_weakens')}`,
    r.status === 'mixed' && r.second_check === 'does_not_confirm' && ` ${t('check_second_fails', { diff: second ?? '' })}`,
    r.status === 'mixed' && r.third_check === 'does_not_confirm' && ` ${t('check_third_fails')}`);
}

function detail(row: SeasonRow, v: Variable): HTMLElement {
  const name = seasonName(row.season);
  const pick = (test: (p: string | null) => boolean) => row.years.filter((y) => test(y[3])).map((y): [number, number] => [y[0], y[2]]);
  return h('div', { class: 'detail' }, h('h3', {}, t('detail_title', { season: name })),
    linked(row.link) && h('p', {}, h('strong', {}, t('detail_link', { r: signed(row.link.r, 2), range: range(row.link, 2, ''), n: row.link.n })), ' ',
      t(row.link.status === 'no_signal' ? 'detail_no_signal' : `detail_${row.link.status}`),
      row.link.status === 'mixed' && row.link.volcano_check === 'weakens' && ` ${t('check_volcano_weakens')}`,
      row.link.status === 'mixed' && row.link.second_check === 'does_not_confirm' && ` ${t('check_second_link')}`,
      row.link.status === 'mixed' && row.link.third_check === 'does_not_confirm' && ` ${t('check_third_fails')}`),
    ...EVENTS.map((p) => explain(row, p, v)),
    row.years.length > 0 && dots(t('detail_label', { season: name }), t(`${v}_axis`), [
      { name: t('el_nino'), phase: 'el_nino', points: pick((p) => p === 'el_nino') },
      { name: t('la_nina'), phase: 'la_nina', points: pick((p) => p === 'la_nina') },
      { name: t('neutral'), phase: 'neutral', points: pick((p) => p === 'neutral') },
      { name: t('brief'), phase: 'brief', points: pick((p) => p === 'brief' || p === 'developing') },
    ], v === 'rain' ? 0 : 1, null),
    h('p', { class: 'soft small' }, t('dates_note')),
    dataTable(t('show_table'), [t('year'), t(`${v}_axis`), t('kind')],
      row.years.map((y) => [y[0], num(y[2], v === 'rain' ? 0 : 2), y[3] ? t(y[3]) : '–'])));
}

function seasons(file: CityFile, v: Variable): HTMLElement {
  const rows = file[v].seasons;
  const results = rows.flatMap((r) => EVENTS.map((p) => r[p])).filter(isCompared).map(shown);
  const most = Math.max(...results.flatMap((d) => [Math.abs(d.low), Math.abs(d.high)]), v === 'rain' ? 20 : 0.5);
  const limit: [number, number] = [v === 'rain' ? -Math.min(most, 100) : -most, most]; // rain cannot fall by more than 100%
  const holder = h('div', { 'aria-live': 'polite' });
  const buttons = rows.map((row) => {
    const local = localSeason(row.season, file.city.lat);
    const b = h('button', { type: 'button', class: 'row', 'aria-pressed': 'false', onClick: () => choose(row, b) },
      h('span', { class: 'when' }, h('span', { class: 'name' }, seasonName(row.season)), local && h('span', { class: 'soft small' }, t('season_here', { season: local }))),
      rangeLane(EVENTS.map((p) => ({ p, r: row[p] })).filter((x): x is { p: EventPhase; r: Comparison } => isCompared(x.r))
        .map(({ p, r }) => ({ ...shown(r), mid: shown(r).diff, kind: p, faded: !clear(r) })), limit),
      h('span', { class: `say${seasonClear(row) ? ' clear' : ''}` }, overall(row, v)));
    return b;
  });
  function choose(row: SeasonRow, b: HTMLElement) {
    buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    holder.replaceChildren(detail(row, v));
  }
  // Open on the season with the strongest result, or the first if there is none.
  const score = (r: SeasonRow) => (linked(r.link) ? Math.abs(r.link.r) : -1) + (seasonClear(r) ? 10 : 0);
  const start = rows.reduce((best, r, i) => (score(r) > score(rows[best]!) ? i : best), 0);
  choose(rows[start]!, buttons[start]!);
  const edge = (n: number) => signed(n, digits(v)) + unit(v);
  return h('section', {}, h('h2', {}, t('seasons_title')), simply('seasons'), h('p', {}, t(`seasons_intro_${v}`), ' ', t('seasons_pick')),
    h('p', { class: 'keys' }, h('span', { class: 'key warm' }, t('el_nino')), h('span', { class: 'key cool' }, t('la_nina'))),
    h('div', { class: 'forest' },
      h('div', { class: 'row scale', 'aria-hidden': 'true' }, h('span'),
        h('span', { class: 'ends' }, h('span', {}, `${edge(limit[0])} ${t(v === 'rain' ? 'drier' : 'cooler')}`), h('span', {}, `${t(v === 'rain' ? 'wetter' : 'warmer')} ${edge(most)}`)), h('span')),
      ...buttons),
    holder, h('p', { class: 'note' }, t('not_cause')));
}

function emissions(e: NonNullable<CityFile['emissions']>): HTMLElement {
  const rows = Object.entries(e.sectors).filter(([, v]) => v > 0);
  const top = Math.max(...rows.map(([, v]) => v));
  const name = (k: string) => { const key = `em_${k}`; return key in en ? t(key as Key) : k; };
  return h('section', {}, h('h2', {}, t('em_title')), simply('emissions'),
    h('p', { class: 'lede' }, t('em_line', { v: num(e.total / 1e6, 1), year: e.year, area: e.area.name.replace(/ Urban Area$/, '') })),
    h('ul', { class: 'ranges amounts' }, ...rows.map(([k, v]) => h('li', {}, h('span', { class: 'name' }, name(k)),
      h('span', { class: 'amount', 'aria-hidden': 'true' }, h('span', { style: `width:${(100 * v) / top}%` })),
      h('span', { class: 'fig' }, h('strong', {}, `${num(v / 1e6, v < 1e5 ? 2 : 1)} Mt`), ' ', h('span', { class: 'soft small' }, `${num((100 * v) / e.total, 0)}%`))))),
    h('p', { class: 'note' }, t('em_note'), ' ', link('#/global', t('wa_title'))),
    h('p', { class: 'soft small' }, t('em_source')));
}

function trend(tr: Trend, v: Variable): HTMLElement {
  const out = h('section', {}, h('h2', {}, t('trend_title')), simply('trend'));
  const u = v === 'rain' ? ' mm' : ' °C';
  const d = v === 'rain' ? 0 : 2;
  const line: [number, number][] = [];
  if (tr.status === 'too_few') out.append(h('p', {}, t('trend_too_few', { n: tr.n })));
  else {
    const isClear = tr.status === 'signal' || tr.status === 'signal_unchecked';
    out.append(
      h('p', { class: 'lede' }, isClear ? t(`trend_${tr.slope > 0 ? 'up' : 'down'}_${v}` as Key, { v: num(Math.abs(tr.slope), d) }) : t(tr.status === 'mixed' ? 'trend_mixed' : 'trend_none')),
      h('p', {}, t('trend_range', { v: signed(tr.slope, d) + u, range: range(tr, d, u), n: tr.n, start: tr.start, end: tr.end }), ' ',
        t(tr.second && tr.status === 'no_signal' ? 'trend_second_plain' : `trend_second_${tr.second_check}`, { v: tr.second ? signed(tr.second.slope, d) + u : '' })));
    if (tr.third) out.append(h('p', {}, t(tr.status === 'no_signal' ? 'trend_third_plain' : `trend_third_${tr.third_check!}`, { v: signed(tr.third.slope, d) + u, range: range(tr.third, d, u) })));
    if (tr.station_check === 'does_not_confirm' && tr.status === 'mixed') out.append(h('p', {}, t('trend_station_fails')));
    if (tr.since_1988) out.append(h('p', { class: 'note' }, t('trend_rain_warning', { v: signed(tr.since_1988.slope, d) + u, range: range(tr.since_1988, d, u) })));
    if (isClear) for (const y of [tr.start, tr.end]) line.push([y, tr.intercept + (tr.slope / 10) * y]);
  }
  const second = tr.second_years ?? [];
  const lookup = new Map(second);
  const third = tr.third_years ?? [];
  const lookup3 = new Map(third);
  out.append(
    lines(t(`trend_label_${v}`), t(`trend_${v}_axis`), [
      { name: t('series_nasa'), points: tr.years, colour: '--ink' },
      ...(second.length ? [{ name: t('series_era5'), points: second, colour: '--mute', width: 1.5 }] : []),
      ...(third.length ? [{ name: 'CHIRPS', points: third, colour: '--third', width: 1.5 }] : []),
      ...(line.length ? [{ name: t('series_trend'), points: line, colour: '--accent', dash: [6, 4] }] : []),
    ], v === 'rain' ? 0 : 1),
    dataTable(t('show_table'), [t('year'), t('series_nasa'), ...(second.length ? [t('series_era5')] : []), ...(third.length ? ['CHIRPS'] : [])],
      tr.years.map(([y, x]) => [y, num(x, v === 'rain' ? 0 : 2), ...(second.length ? [lookup.has(y) ? num(lookup.get(y)!, v === 'rain' ? 0 : 2) : '–'] : []), ...(third.length ? [lookup3.has(y) ? num(lookup3.get(y)!, 0) : '–'] : [])])),
    h('p', { class: 'note' }, t('trend_no_cause')));
  return out;
}

function stationLinks(links: NonNullable<Station['links']>): string {
  const found = links.filter((l) => l.status === 'signal').map((l) => seasonName(l.season));
  return found.length ? t('station_links', { n: found.length, m: links.length, seasons: found.join(', ') }) : t('station_links_none', { m: links.length });
}

function station(s: Station | null | undefined, fetched: boolean, nasa: [number, number][], v: Variable): HTMLElement {
  const out = h('section', { class: 'adv' }, h('h2', {}, t('station_title')));
  if (!s) return out.append(h('p', {}, t(fetched ? 'station_none' : 'station_missing'))), out;
  const d = v === 'rain' ? 0 : 1;
  const [u, fine] = v === 'rain' ? [' mm', 0] : [' °C', 2];
  const mine = new Map(nasa);
  out.append(...[
    h('p', { class: 'lede' }, t(`station_${s.match}_${v}`)),
    h('p', {}, t('station_where', { name: s.name, km: num(s.km, 0) }), ' ',
      t('station_detail', { r: num(s.r, 2), n: s.n, start: monthYear(s.start), end: monthYear(s.end) }), ' ',
      t(`station_${s.bias >= 0 ? 'more' : 'less'}_${s.bias_unit === 'mm' ? 'mm' : v}`, { v: num(Math.abs(s.bias), d) }), ' ',
      s.trend && t('station_trend', { n: s.trend.station.n, a: signed(s.trend.station.slope, fine) + u, b: signed(s.trend.nasa.slope, fine) + u }),
      !!s.removed && ` ${t('station_removed', { n: s.removed })}`,
      s.third_r !== undefined && ` ${t('station_third', { r: num(s.third_r, 2) })}`),
    s.links && s.links.length > 0 && h('p', {}, stationLinks(s.links)),
    ...(s.years.length > 1 ? [
      lines(t('station_label'), t(`trend_${v}_axis`), [
        { name: t('series_station'), points: s.years, colour: '--accent', width: 2.5 },
        { name: t('series_nasa'), points: nasa, colour: '--ink' }], d),
      dataTable(t('show_table'), [t('year'), t('series_station'), t('series_nasa')], s.years.map(([y, x]) => [y, num(x, fine), mine.has(y) ? num(mine.get(y)!, fine) : '–']))] : []),
    h('p', { class: 'note' }, t('station_note'))].filter((x): x is HTMLElement => !!x));
  return out;
}

function patterns(list: Pattern[], v: Variable): HTMLElement {
  const out = h('section', { class: 'adv' }, h('h2', {}, t('patterns_title')), h('p', {}, t('patterns_intro')));
  if (!list.length) return out.append(h('p', {}, t('patterns_missing'))), out;
  const others = list.filter((p) => p.index !== 'roni_given_dmi' && p.status === 'signal');
  out.append(others.length
    ? h('ul', { class: 'plain' }, ...others.map((p) => h('li', {}, t('patterns_line', {
      season: seasonName(p.season), index: t(`index_${p.index}` as Key), r: signed(p.r, 2), range: range(p, 2, ''), n: p.n,
      direction: t(p.r > 0 ? (v === 'rain' ? 'wetter' : 'warmer') : v === 'rain' ? 'drier' : 'cooler'),
    }))))
    : h('p', {}, t('patterns_none')));
  const iod = list.filter((p) => p.index === 'roni_given_dmi');
  if (iod.length) {
    const kept = iod.filter((p) => p.status === 'signal').map((p) => seasonName(p.season));
    out.append(h('p', {}, kept.length ? t('patterns_iod_kept', { seasons: kept.join(', ') }) : t('patterns_iod_none')));
  }
  return out;
}

const englishCountry = (code?: string) => { try { return (code && new Intl.DisplayNames(['en'], { type: 'region' }).of(code)) || ''; } catch { return ''; } };

export async function city(id: string): Promise<HTMLElement> {
  const list = await load<{ cities: City[] }>('cities');
  const place = list?.cities.find((c) => c.id === id);
  if (!place) return h('section', { class: 'empty' }, h('h1', {}, t('city_unknown')), h('p', {}, link('#/', t('back_home'))));
  const file = place.ready ? await load<CityFile>(`cities/${id}`) : null;
  if (!file) return missing(t('city_missing_title', { city: place.name }));
  return render(file, { name: place.name, region: '', country: place.country, country_code: place.country_code ?? '', lat: place.lat, lon: place.lon });
}

/** One place's page, for the listed cities and for any place the reader looks up. */
export function render(file: CityFile, where: Place, notice: HTMLElement | null = null): HTMLElement {
  const place = file.city;
  const land = [where.region, country({ ...place, country: place.country || englishCountry(place.country_code) })].filter(Boolean).join(', ');

  const body = h('div');
  const found = h('div', { class: 'finding' });
  const disc = h('div');
  const tabs = (['rain', 'temp'] as const).map((v) => h('button', { type: 'button', 'aria-pressed': 'false', onClick: () => show(v) }, t(v)));
  let now: Variable = 'rain';
  const show = (v: Variable) => {
    now = v;
    tabs.forEach((b, i) => b.setAttribute('aria-pressed', String(['rain', 'temp'][i] === v)));
    const f = findings(place.name, v, file[v].seasons);
    found.replaceChildren(h('p', { class: 'big' }, f.head), ...(f.body ? [h('p', {}, f.body)] : []));
    disc.replaceChildren(glass(file[v].seasons, v, place.name));
    body.replaceChildren(ahead(where, v), seasons(file, v), trend(file[v].trend, v), ...(file.live ? [] : [station(file[v].station, !!file.ghcn, file[v].trend.years, v)]), patterns(file[v].patterns, v), ...(file.emissions ? [emissions(file.emissions)] : []));
  };
  // A desert city has no usable rainfall comparison, so open on temperature.
  show(file.rain.seasons.some((r) => 'r' in r.link) ? 'rain' : 'temp');
  const years = file.temp.trend.years;
  const up = file.power.cell_elevation_m;
  return h('div', {}, h('section', { class: 'place deep' },
    h('div', { class: 'intro' }, h('h1', {}, place.name, ' ', h('span', { class: 'soft' }, land)),
      h('div', { class: 'tabs', role: 'group', 'aria-label': t('variable_label') }, ...tabs), found, h('p', { class: 'soft small' }, t('gridded_short')),
      notice,
      shareButtons(file.live ? place.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-') : place.id, () => picture(place.name, land, findings(place.name, now, file[now].seasons).head, file[now].seasons, now))), disc),
  body, landAndWater(where),
  h('section', { class: 'adv' }, h('h2', {}, t('about_data')),
    h('p', {}, t('city_context', { start: years[0]?.[0] ?? '–', end: monthYear(file.power.data_through), city: place.name }), ' ', t('gridded_note'),
      up !== null && up !== undefined && ` ${t('elevation_note', { m: num(up, 0) })}`),
    !!file.rain.removed?.length && h('p', {}, t(file.live ? 'nasa_removed_live' : 'nasa_removed', { n: file.rain.removed.length, months: file.rain.removed.map(monthYear).join(', ') })),
    file.temp.calibration && h('p', {}, t(`calibrated_${file.temp.calibration.to}`, { v: signed(file.temp.calibration.shift, 1) })),
    h('p', { class: 'soft small' }, t('fetched_line', { name: t('series_nasa'), date: date(file.power.fetched_at) }), file.era5 && ` ${t('fetched_line', { name: t('series_era5'), date: date(file.era5.fetched_at) })}`)));
}
