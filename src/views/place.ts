import { analyse, type Inputs } from '../analyse';
import { load, type City, type CityFile, type EnsoFile } from '../data';
import { h, link } from '../dom';
import { num } from '../format';
import { t } from '../i18n';
import { brokenMonths, Busy, era5, km, nasa, readHref, type Place } from '../place';
import { ahead } from './ahead';
import { render } from './city';

/** Fetch a place's records and run the same tests the cities get. */
export async function study(p: Place): Promise<{ file: CityFile; checked: boolean }> {
  const [enso, world, indices, n] = await Promise.all([
    load<EnsoFile>('enso'), load<{ volcanic_years: number[] }>('global'), load<{ data: Inputs['indices'] }>('indices'), nasa(p)]);
  if (!enso || !world) throw new Error('no El Niño record');
  const second = await era5(p, n.through).catch((e: unknown) => { console.error(e); return null; });
  const removed = second ? brokenMonths(n.data.rain, second.rain) : [];
  const rain = Object.fromEntries(Object.entries(n.data.rain).filter(([m]) => !removed.includes(m)));
  const now = new Date().toISOString();
  const results = analyse({ power: { temp: n.data.temp, rain }, era5: second, enso: enso.seasons, indices: indices?.data ?? {}, volcanic: world.volcanic_years });
  results.rain.removed = removed;
  const city: City = { id: 'place', name: p.name, country: p.country, continent: '', country_code: p.country_code, lat: p.lat, lon: p.lon, ready: true };
  return { checked: !!second, file: {
    live: true, city, volcanic_years: world.volcanic_years, ...results,
    power: { url: n.url, fetched_at: now, data_through: n.through, cell_elevation_m: n.elevation },
    era5: second && { url: '', fetched_at: now, data_through: n.through },
  } };
}

export async function place(path: string): Promise<HTMLElement> {
  const p = readHref(path);
  if (!p) return h('section', { class: 'empty' }, h('h1', {}, t('place_bad')), h('p', {}, link('#/', t('back_home'))));
  const cities = (await load<{ cities: City[] }>('cities'))?.cities ?? [];
  const near = cities.filter((c) => c.ready).map((c) => ({ c, d: km(p, c) })).sort((a, b) => a.d - b.d)[0];
  const hint = near && near.d <= 40 ? h('p', { class: 'note' }, t('place_near', { city: near.c.name, km: num(near.d, 0) }), ' ', link(`#/city/${near.c.id}`, t('place_near_go', { city: near.c.name }))) : null;

  const box = h('div');
  const title = () => h('h1', {}, p.name, ' ', h('span', { class: 'soft' }, [p.region, p.country_code && new Intl.DisplayNames(['en'], { type: 'region' }).of(p.country_code)].filter(Boolean).join(', ')));
  const start = () => {
    // Forecasts do not depend on the history, so they show while it loads.
    box.replaceChildren(h('section', { class: 'deep solo' }, title(), h('p', { role: 'status' }, t('place_working'))), ahead(p, 'temp'));
    void study(p).then(({ file, checked }) => {
      const view = render(file, p, !checked ? h('p', { class: 'note' }, t('place_unchecked'), ' ', h('button', { type: 'button', class: 'plain', onClick: start }, t('try_again'))) : null);
      box.replaceChildren(view);
    }).catch((e: unknown) => {
      console.error(e);
      box.replaceChildren(h('section', { class: 'deep solo' }, title(), h('p', { role: 'alert' }, t(e instanceof Busy ? 'place_busy' : 'place_failed')), h('button', { type: 'button', class: 'plain', onClick: start }, t('try_again'))), ahead(p, 'temp'));
    });
  };
  start();
  return h('div', {}, hint, box);
}
