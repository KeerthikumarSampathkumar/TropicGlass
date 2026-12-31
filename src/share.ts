import { colour, fullScale } from './colour';
import type { SeasonRow, Variable } from './data';
import { h } from './dom';
import { amount, departures, paint, span } from './glass';
import { isRtl, lang, t } from './i18n';

const W = 1080;
const H = 1350;
const FONT = "'Atkinson Hyperlegible Next Variable', sans-serif";

/** Break text into lines that fit. Exported for tests. */
export function wrap(measure: (s: string) => number, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const joined = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && measure(joined) <= width) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  return lines;
}

/** A portrait picture of one city: its disc, the finding, and where the data came from. */
export async function picture(city: string, country: string, finding: string, rows: SeasonRow[], v: Variable): Promise<Blob> {
  await document.fonts?.ready;
  const canvas = h('canvas', { width: W, height: H });
  const ctx = canvas.getContext('2d')!;
  const rtl = isRtl(lang);
  const x = rtl ? W - 70 : 70;
  ctx.fillStyle = '#06191c';
  ctx.fillRect(0, 0, W, H);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textAlign = rtl ? 'right' : 'left';
  const write = (text: string, y: number, size: number, weight: number, ink: string, gap = 1.2): number => {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = ink;
    for (const line of wrap((s) => ctx.measureText(s).width, text, W - 140)) {
      ctx.fillText(line, x, y);
      y += size * gap;
    }
    return y;
  };
  let y = write(city, 125, 92, 750, '#eef6f4', 1);
  y = write(`${country}. ${t(v)}`, y - 25, 36, 400, '#a9c2be');
  y = write(finding, y + 22, 42, 700, '#eef6f4');
  const [first, last] = span(rows);
  const size = Math.min(870, H - y - 165);
  ctx.save();
  ctx.translate((W - size) / 2, y - 25);
  paint(ctx, size, departures(rows, v), first, last, v);
  ctx.restore();
  ctx.textBaseline = 'alphabetic';
  const full = fullScale(v);
  const ramp = ctx.createLinearGradient(330, 0, 750, 0);
  for (let i = 0; i <= 10; i++) ramp.addColorStop(i / 10, colour(v, (i / 5 - 1) * full));
  const base = y + size + 12;
  ctx.fillStyle = ramp;
  ctx.fillRect(330, base - 14, 420, 14);
  ctx.font = `400 26px ${FONT}`;
  ctx.fillStyle = '#a9c2be';
  ctx.textAlign = 'right';
  ctx.fillText(`${amount(v, -full)} ${t(v === 'temp' ? 'cooler' : 'drier')}`, 312, base);
  ctx.textAlign = 'left';
  ctx.fillText(`${t(v === 'temp' ? 'warmer' : 'wetter')} ${amount(v, full)}`, 768, base);
  ctx.textAlign = rtl ? 'right' : 'left';
  write(`${first}–${last}. ${t('share_credit')}`, H - 76, 25, 400, '#a9c2be');
  write(`${t('site_title')}  ${location.host}${location.pathname.replace(/index\.html$/, '')}`, H - 36, 25, 700, '#eef6f4');
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('no image'))), 'image/png'));
}

export function shareButtons(id: string, make: () => Promise<Blob>): HTMLElement {
  const said = h('span', { 'aria-live': 'polite', class: 'soft small' });
  const guard = (job: () => Promise<void>) => () => { said.textContent = ''; job().catch((e: unknown) => { if ((e as Error)?.name !== 'AbortError') said.textContent = t('share_failed'); }); };
  return h('div', { class: 'share' },
    h('button', { type: 'button', onClick: guard(async () => {
      const file = new File([await make()], `tropic-glass-${id}.png`, { type: 'image/png' });
      // Phones open the share sheet. Elsewhere the picture downloads.
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] });
      const url = URL.createObjectURL(file);
      h('a', { href: url, download: file.name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }) }, t('share_image')),
    h('button', { type: 'button', onClick: guard(async () => {
      await navigator.clipboard.writeText(location.href);
      said.textContent = t('share_copied');
    }) }, t('share_link')), said);
}
