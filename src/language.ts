import { h } from './dom';
import { builtIn, canTranslate, lang, languageName, MORE, setLanguage, t, translateInBrowser } from './i18n';

/** The language menu, with a second step for languages we have no file for. */
export function languagePicker(): HTMLElement[] {
  const known = builtIn.some((b) => b.code === lang);
  const select = h('select', { id: 'lang', 'aria-label': t('language'), onChange: () => {
    if (select.value !== 'more') return setLanguage(select.value);
    select.value = lang;
    dialog.showModal();
  } }, ...builtIn.map((b) => h('option', { value: b.code, lang: b.code, selected: b.code === lang }, b.name)),
  !known && h('option', { value: lang, selected: true }, languageName(lang)),
  h('option', { value: 'more' }, t('language_more')));

  const names = MORE.map((code) => ({ code, name: languageName(code) })).sort((a, b) => a.name.localeCompare(b.name));
  const pick = h('select', { id: 'lang-more' }, ...names.map((n) => h('option', { value: n.code, lang: n.code, selected: n.code === navigator.language.slice(0, 2) }, n.name)));
  const note = h('p', { 'aria-live': 'polite' }, t('language_more_note'));
  const go = h('button', { type: 'button', class: 'solid', onClick: async () => {
    go.disabled = pick.disabled = true;
    note.textContent = t('language_preparing');
    try {
      const ok = await translateInBrowser(pick.value, (d) => { note.textContent = t('language_progress', { v: Math.round(d * 100) }); });
      if (ok) return setLanguage(pick.value);
      note.textContent = t('language_unavailable');
    } catch (e) {
      console.warn(e);
      note.textContent = t('language_unavailable');
    }
    go.disabled = pick.disabled = false;
  } }, t('language_go'));
  const dialog = h('dialog', { 'aria-labelledby': 'lang-title' }, h('h2', { id: 'lang-title' }, t('language_more')),
    ...(canTranslate() ? [h('label', { for: 'lang-more' }, t('language')), pick, note, go] : [h('p', {}, t('language_unsupported'))]),
    h('button', { type: 'button', onClick: () => dialog.close() }, t('close')));
  return [select, dialog];
}
