import { load, type SourceStatus, type StatusFile } from '../data';
import { h, link } from '../dom';
import { date, monthYear } from '../format';
import { t } from '../i18n';

export function state(s: SourceStatus): string {
  if (!s.last_checked) return s.fetched_at ? '–' : t('state_never');
  const when = { date: date(s.last_checked) };
  return s.ok ? t('state_ok', when) : t(s.fetched_at ? 'state_failed' : 'state_failed_none', when);
}

const SECTIONS = ['enso', 'season', 'compare', 'checks', 'trend', 'station', 'patterns', 'emissions', 'places', 'days', 'seasonal', 'record', 'long', 'water', 'forest', 'planet', 'limits'] as const;

export async function methods(): Promise<HTMLElement> {
  const status = await load<StatusFile>('status');
  const heads = [t('col_source'), t('col_through'), t('col_fetched'), t('col_state'), t('col_terms')];
  return h('div', {}, h('section', { class: 'now' }, h('h1', {}, t('methods_title'))),
    status && h('section', {}, h('h2', {}, t('methods_status')),
      h('div', { class: 'scroll', tabindex: 0 }, h('table', { class: 'status' },
        h('thead', {}, h('tr', {}, ...heads.map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, ...Object.values(status.sources).map((s) => h('tr', { class: s.ok === false ? 'failed' : '' },
          h('th', { scope: 'row' }, link(s.source_url.includes('ClimateIndicator') ? 'https://github.com/ClimateIndicator/data' : s.source_url.includes('githubusercontent') || s.source_url.endsWith('.nc') ? s.terms_url : s.source_url.startsWith('https://api.') || s.source_url.includes('data.source.coop') ? s.terms_url : s.source_url, s.name),
            s.cities !== undefined && h('span', { class: 'soft small block' }, t('cities_count', { n: s.cities, total: s.cities_total ?? 0 }))),
          h('td', {}, s.data_through ? monthYear(s.data_through) : '–'), h('td', {}, s.fetched_at ? date(s.fetched_at) : '–'),
          h('td', {}, state(s)), h('td', {}, link(s.terms_url, s.terms)))))))),
    ...SECTIONS.map((k) => h('section', { class: 'prose' }, h('h2', {}, t(`m_${k}_h`)), h('p', {}, t(`m_${k}`)))),
    h('section', { class: 'prose' }, h('h2', {}, t('m_credit_h')), h('ul', { class: 'plain' },
      ...(['power', 'era5', 'chirps', 'ghcn', 'trace', 'igcc', 'water', 'forest', 'planet', 'seas5', 'meteo', 'ipcc', 'geonames', 'map', 'none'] as const).map((k) => h('li', {}, t(`m_credit_${k}`))))));
}
