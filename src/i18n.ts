import en from './locales/en.json';

export type Key = keyof typeof en;
type Strings = Record<string, string>;

// To add a language: copy locales/en.json, translate the values, and add it here.
// A missing key falls back to English.
const FILES: Record<string, { name: string; load: () => Promise<{ default: Strings }> }> = {
  en: { name: 'English', load: async () => ({ default: en }) },
  es: { name: 'Español', load: () => import('./locales/es.json') },
  fr: { name: 'Français', load: () => import('./locales/fr.json') },
  hi: { name: 'हिन्दी', load: () => import('./locales/hi.json') },
  ta: { name: 'தமிழ்', load: () => import('./locales/ta.json') },
};
export const builtIn = Object.entries(FILES).map(([code, f]) => ({ code, name: f.name }));

/** Languages Chrome and Edge can translate into on the device, besides the built-in ones. */
export const MORE = ['ar', 'bg', 'bn', 'cs', 'da', 'de', 'el', 'fi', 'he', 'hr', 'hu', 'id', 'it', 'ja', 'kn', 'ko', 'lt', 'mr', 'nl', 'no', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'te', 'th', 'tr', 'uk', 'vi', 'zh'];

export let lang = 'en';
/** True when the reader's browser made the translation, so nobody has checked it. */
export let machine = false;
let strings: Strings = en;

const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: the choice lasts for this visit */ } },
};
/** Changes whenever the English text does, so old machine translations are dropped. */
const version = [...JSON.stringify(en)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) | 0, 7).toString(36);
const cacheKey = (code: string) => `tropic-glass-${code}`;

export async function initLanguage(): Promise<void> {
  const asked = [new URLSearchParams(location.search).get('lang'), store.get('tropic-glass-lang'), navigator.language.slice(0, 2)];
  for (const code of asked) {
    if (!code) continue;
    if (code in FILES) {
      try {
        strings = (await FILES[code]!.load()).default;
        lang = code;
        return;
      } catch { continue; }
    }
    const saved = store.get(cacheKey(code));
    if (saved) {
      const c = JSON.parse(saved) as { version: string; strings: Strings };
      if (c.version === version) {
        [strings, lang, machine] = [c.strings, code, true];
        return;
      }
    }
  }
}

/** Remember the choice and reload, so every chart and label is drawn again. */
export function setLanguage(code: string): void {
  store.set('tropic-glass-lang', code);
  const url = new URL(location.href);
  url.searchParams.set('lang', code);
  location.assign(url);
  if (url.hash) location.reload();
}

const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();

interface BrowserTranslator { translate(s: string): Promise<string>; destroy?(): void }
interface TranslatorApi {
  availability(o: object): Promise<string>;
  create(o: object): Promise<BrowserTranslator>;
}
const api = () => (globalThis as { Translator?: TranslatorApi }).Translator;
export const canTranslate = () => !!api();

/** Translate every string on the reader's own device. Must start from a click. */
export async function translateInBrowser(code: string, progress: (done: number) => void): Promise<boolean> {
  const pair = { sourceLanguage: 'en', targetLanguage: code };
  const t = api();
  if (!t || (await t.availability(pair)) === 'unavailable') return false;
  const translator = await t.create(pair);
  const out: Strings = {};
  const all = Object.entries(en);
  for (const [i, [key, text]] of all.entries()) {
    const said = await translator.translate(text);
    // If a {gap} was lost or changed, the sentence would drop its number. Keep the English.
    out[key] = holes(said) === holes(text) ? said : text;
    progress((i + 1) / all.length);
  }
  translator.destroy?.();
  store.set(cacheKey(code), JSON.stringify({ version, strings: out }));
  return store.get(cacheKey(code)) !== null;
}

export const languageName = (code: string) => new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
export const isRtl = (code: string) => ['ar', 'he', 'fa', 'ur'].includes(code);

export function t(key: Key, values: Record<string, string | number> = {}): string {
  const text = strings[key] ?? en[key];
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? `{${name}}`));
}
