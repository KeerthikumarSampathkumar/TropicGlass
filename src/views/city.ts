import { dots, lines, rangeLane } from '../charts';
import {
  isCompared, load, shown, type City, type CityFile, type Comparison, type EventPhase, type Pattern, type Result, type SeasonRow, type Trend, type Variable,
} from '../data';
import { dataTable, h, link } from '../dom';
import { digits, localSeason, monthYear, date, num, range, seasonName, signed, unit } from '../format';
import { t, type Key } from '../i18n';
import { missing } from './shared';

const EVENTS: EventPhase[] = ['el_nino', 'la_nina'];
const clear = (r: Result): boolean => r.status === 'signal' || r.status === 'signal_unchecked';

/** One or two plain sentences on what the season comparison found. */
export function findings(city: string, v: Variable, rows: SeasonRow[]): { head: string; body: string } {
  const all = rows.flatMap((row) => EVENTS.map((phase) => ({ row, phase, r: row[phase] })));
  const good = all.filter((x) => clear(x.r));
  if (!good.length) {
    const kind = all.some((x) => x.r.status === 'mixed') ? 'mixed' : all.some((x) => isCompared(x.r)) ? 'none' : 'unavailable';
    return { head: t(`head_${kind}_${v}` as Key, { city }), body: '' };
  }
  const top = good.reduce((a, b) => (Math.abs(shown(b.r as Comparison).diff) > Math.abs(shown(a.r as Comparison).diff) ? b : a));
  const diff = shown(top.r as Comparison).diff;
  const body = t(`says_${diff > 0 ? 'more' : 'less'}_${v}` as Key, { season: seasonName(top.row.season), phase: t(top.phase), v: num(Math.abs(diff), digits(v)) });
  return {
    head: t(`head_some_${v}` as Key, { city, n: new Set(good.map((x) => x.row.season)).size }),
    body: top.r.status === 'signal_unchecked' ? `${body} ${t('says_unchecked')}` : body,
  };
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
    t(`detail_${r.status}` as Key),
    r.status === 'mixed' && r.volcano_check === 'weakens' && ` ${t('check_volcano_weakens')}`,
    r.status === 'mixed' && r.second_check === 'does_not_confirm' && ` ${t('check_second_fails', { diff: second ?? '' })}`);
}

function detail(row: SeasonRow, v: Variable): HTMLElement {
  const name = seasonName(row.season);
  const pick = (test: (p: string | null) => boolean) => row.years.filter((y) => test(y[3])).map((y): [number, number] => [y[0], y[2]]);
  return h('div', { class: 'detail' }, h('h3', {}, t('detail_title', { season: name })),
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
  const limit: [number, number] = [-most, most];
  const holder = h('div', { 'aria-live': 'polite' });
  const buttons = rows.map((row) => {
    const local = localSeason(row.season, file.city.lat);
    const b = h('button', { type: 'button', class: 'row', 'aria-pressed': 'false', onClick: () => choose(row, b) },
      h('span', { class: 'when' }, h('span', { class: 'name' }, seasonName(row.season)), local && h('span', { class: 'soft small' }, t('season_here', { season: local }))),
      rangeLane(EVENTS.map((p) => ({ p, r: row[p] })).filter((x): x is { p: EventPhase; r: Comparison } => isCompared(x.r))
        .map(({ p, r }) => ({ ...shown(r), mid: shown(r).diff, kind: p, faded: !clear(r) })), limit),
      h('span', { class: 'say' }, ...EVENTS.map((p) => h('span', { class: `${p}${clear(row[p]) ? ' clear' : ''}` }, `${t(p)}: ${verdict(row[p], v)}`))));
    return b;
  });
  function choose(row: SeasonRow, b: HTMLElement) {
    buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    holder.replaceChildren(detail(row, v));
  }
  // Open on the season with the strongest result, or the first if there is none.
  const score = (r: SeasonRow) => Math.max(...EVENTS.map((p) => { const x = r[p]; if (!isCompared(x)) return -1; return clear(x) ? 1000 + Math.abs(shown(x).diff) : 1 - x.p; }));
  const start = rows.reduce((best, r, i) => (score(r) > score(rows[best]!) ? i : best), 0);
  choose(rows[start]!, buttons[start]!);
  const edge = (n: number) => signed(n, digits(v)) + unit(v);
  return h('section', {}, h('h2', {}, t('seasons_title')), h('p', {}, t(`seasons_intro_${v}`), ' ', t('seasons_pick')),
    h('div', { class: 'forest' },
      h('div', { class: 'row scale', 'aria-hidden': 'true' }, h('span'),
        h('span', { class: 'ends' }, h('span', {}, `${edge(-most)} ${t(v === 'rain' ? 'drier' : 'cooler')}`), h('span', {}, `${t(v === 'rain' ? 'wetter' : 'warmer')} ${edge(most)}`)), h('span')),
      ...buttons),
    holder, h('p', { class: 'note' }, t('not_cause')));
}

function trend(tr: Trend, v: Variable): HTMLElement {
  const out = h('section', {}, h('h2', {}, t('trend_title')));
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
    if (tr.since_1988) out.append(h('p', { class: 'note' }, t('trend_rain_warning', { v: signed(tr.since_1988.slope, d) + u, range: range(tr.since_1988, d, u) })));
    if (isClear) for (const y of [tr.start, tr.end]) line.push([y, tr.intercept + (tr.slope / 10) * y]);
  }
  const second = tr.second_years ?? [];
  const lookup = new Map(second);
  out.append(
    lines(t(`trend_label_${v}`), t(`trend_${v}_axis`), [
      { name: t('series_nasa'), points: tr.years, colour: '--ink' },
      ...(second.length ? [{ name: t('series_era5'), points: second, colour: '--mute', width: 1.5 }] : []),
      ...(line.length ? [{ name: t('series_trend'), points: line, colour: '--accent', dash: [6, 4] }] : []),
    ], v === 'rain' ? 0 : 1),
    dataTable(t('show_table'), [t('year'), t('series_nasa'), ...(second.length ? [t('series_era5')] : [])],
      tr.years.map(([y, x]) => [y, num(x, v === 'rain' ? 0 : 2), ...(second.length ? [lookup.has(y) ? num(lookup.get(y)!, v === 'rain' ? 0 : 2) : '–'] : [])])),
    h('p', { class: 'note' }, t('trend_no_cause')));
  return out;
}

function patterns(list: Pattern[], v: Variable): HTMLElement {
  const out = h('section', {}, h('h2', {}, t('patterns_title')), h('p', {}, t('patterns_intro')));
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

export async function city(id: string): Promise<HTMLElement> {
  const list = await load<{ cities: City[] }>('cities');
  const place = list?.cities.find((c) => c.id === id);
  if (!place) return h('section', { class: 'empty' }, h('h1', {}, t('city_unknown')), h('p', {}, link('#/', t('back_home'))));
  const file = place.ready ? await load<CityFile>(`cities/${id}`) : null;
  if (!file) return missing(t('city_missing_title', { city: place.name }));

  const body = h('div');
  const tabs = (['rain', 'temp'] as const).map((v) => h('button', { type: 'button', 'aria-pressed': 'false', onClick: () => show(v) }, t(v)));
  const show = (v: Variable) => {
    tabs.forEach((b, i) => b.setAttribute('aria-pressed', String(['rain', 'temp'][i] === v)));
    const f = findings(place.name, v, file[v].seasons);
    body.replaceChildren(h('div', { class: 'finding' }, h('p', { class: 'big' }, f.head), f.body && h('p', { class: 'lede' }, f.body)),
      seasons(file, v), trend(file[v].trend, v), patterns(file[v].patterns, v));
  };
  show('rain');
  const years = file.temp.trend.years;
  const up = file.power.cell_elevation_m;
  return h('div', {}, h('header', { class: 'place' }, h('h1', {}, place.name, ' ', h('span', { class: 'soft' }, place.country)),
    h('p', {}, t('city_context', { start: years[0]?.[0] ?? '–', end: monthYear(file.power.data_through), city: place.name }), ' ', t('gridded_note'),
      up !== null && up !== undefined && ` ${t('elevation_note', { m: num(up, 0) })}`),
    h('p', { class: 'soft small' }, t('fetched_line', { name: t('series_nasa'), date: date(file.power.fetched_at) }), file.era5 && ` ${t('fetched_line', { name: t('series_era5'), date: date(file.era5.fetched_at) })}`),
    h('div', { class: 'tabs', role: 'group', 'aria-label': t('variable_label') }, ...tabs)), body);
}
