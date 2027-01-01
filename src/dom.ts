type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Create an element. Strings become text nodes, so data can never inject HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    } else {
      el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return el;
}

export const link = (href: string, text: string) => h('a', { href }, text);

/** Every chart has its numbers available as a table. */
export function dataTable(summary: string, head: string[], rows: (string | number)[][]): HTMLElement {
  return h('details', { class: 'table adv' }, h('summary', {}, summary),
    h('div', { class: 'scroll', tabindex: 0 },
      h('table', {},
        h('thead', {}, h('tr', {}, ...head.map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c, i) =>
          i === 0 ? h('th', { scope: 'row' }, String(c)) : h('td', {}, String(c)))))))));
}
