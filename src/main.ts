import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import './style.css';
import { age, AGES, setAge, type Age } from './age';
import { destroyCharts } from './charts';
import { load, type StatusFile } from './data';
import { h, link } from './dom';
import { initLanguage, isRtl, lang, machine, setLanguage, t } from './i18n';
import { languagePicker } from './language';
import { city } from './views/city';
import { global } from './views/global';
import { home } from './views/home';
import { methods } from './views/methods';
import { place } from './views/place';
import { planet } from './views/planet';

await initLanguage(); // everything below is written in the reader's language

const main = h('main', { id: 'main', tabindex: -1 });
const links: [string, 'nav_now' | 'nav_planet' | 'nav_global' | 'nav_methods'][] = [['#/', 'nav_now'], ['#/planet', 'nav_planet'], ['#/global', 'nav_global'], ['#/methods', 'nav_methods']];
const nav = links.map(([href, key]) => h('a', { href }, t(key)));
const banner = h('div', { class: 'demo', role: 'note', hidden: true }, t('demo_banner'));
let turn = 0;

async function route(first = false): Promise<void> {
  const mine = ++turn;
  const path = location.hash.replace(/^#\/?/, '');
  nav.forEach((a) => {
    if (a.getAttribute('href') === `#/${path.startsWith('planet') ? 'planet' : path}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  let view: HTMLElement;
  try {
    if (path === '') view = await home();
    else if (path.startsWith('city/')) view = await city(path.slice(5));
    else if (path.startsWith('place/')) view = await place(path.slice(6));
    else if (path === 'planet' || path.startsWith('planet/')) view = await planet(path.slice(7));
    else if (path === 'global') view = await global();
    else if (path === 'methods') view = await methods();
    else view = h('section', { class: 'empty' }, h('h1', {}, t('not_found')), h('p', {}, link('#/', t('back_home'))));
  } catch (e) {
    console.error(e);
    view = h('section', { class: 'empty' }, h('h1', {}, t('load_error')));
  }
  if (mine !== turn) return; // the reader has already moved on
  destroyCharts();
  main.replaceChildren(view);
  document.title = `${view.querySelector('h1')?.textContent ?? ''} | ${t('site_title')}`;
  if (!first) {
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
}

const agePicker = h('select', { id: 'age', 'aria-label': t('age_label'), onChange: () => setAge(agePicker.value as Age) },
  ...AGES.map((a) => h('option', { value: a, selected: a === age }, t(`age_${a}`))));
addEventListener('agechange', () => void route(true));

document.documentElement.lang = lang;
document.documentElement.dir = isRtl(lang) ? 'rtl' : 'ltr';
main.append(h('p', {}, t('loading')));
document.body.append(...[
  h('a', { class: 'skip', href: '#main', onClick: (e: Event) => { e.preventDefault(); main.focus(); } }, t('skip')),
  banner,
  h('header', { class: 'top' }, h('a', { href: '#/', class: 'brand' }, t('site_title')), h('nav', {}, ...nav), h('div', { class: 'lang' }, agePicker, ...languagePicker())),
  machine && h('p', { class: 'machine', role: 'note' }, `${t('machine_note')} `, h('button', { type: 'button', lang: 'en', onClick: () => setLanguage('en') }, 'English')),
  main, h('footer', {}, h('p', {}, t('footer')), t('translation_note') && h('p', {}, t('translation_note')))].filter((x) => x !== false));
window.addEventListener('hashchange', () => void route());
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => void route(true));
void route(true);
void load<StatusFile>('status').then((s) => { banner.hidden = !s?.demo; }).catch(() => undefined);
