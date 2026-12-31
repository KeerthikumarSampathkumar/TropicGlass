import en from './locales/en.json';

// To add a language: copy locales/en.json, translate the values, and add it here.
const locales = { en } as const;
export type Key = keyof typeof en;

const wanted = new URLSearchParams(location.search).get('lang') ?? navigator.language.slice(0, 2);
export const lang: string = wanted in locales ? wanted : 'en';
const strings: Record<string, string> = locales[lang as keyof typeof locales];

export function t(key: Key, values: Record<string, string | number> = {}): string {
  const text = strings[key] ?? en[key];
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? `{${name}}`));
}
