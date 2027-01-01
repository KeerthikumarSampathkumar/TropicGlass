// Who is reading. It changes the wording and how much is shown, never the numbers.
export const AGES = ['child', 'teen', 'adult'] as const;
export type Age = (typeof AGES)[number];
const KEY = 'tropic-glass-age';
const known = (v: string | null): v is Age => AGES.includes(v as Age);

function first(): Age {
  const asked = new URLSearchParams(location.search).get('age'); // so a teacher can share a link
  if (known(asked)) return asked;
  try { const saved = localStorage.getItem(KEY); return known(saved) ? saved : 'adult'; } catch { return 'adult'; }
}
export let age: Age = first();

export function setAge(next: Age): void {
  age = next;
  try { localStorage.setItem(KEY, next); } catch { /* lasts for this visit */ }
  document.documentElement.dataset.age = next;
  const url = new URL(location.href);
  if (url.searchParams.has('age')) { url.searchParams.set('age', next); history.replaceState(null, '', url); }
  dispatchEvent(new Event('agechange'));
}
document.documentElement.dataset.age = age;
