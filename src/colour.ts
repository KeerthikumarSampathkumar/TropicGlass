/** Colours for departures. Shared by the globe and the glass, always on the dark band. */
type RGB = [number, number, number];
const MID: RGB = [205, 218, 214];
const SCALES = {
  temp: { low: [64, 146, 245] as RGB, high: [255, 122, 40] as RGB, full: 25 }, // tenths of a degree
  rain: { low: [214, 150, 40] as RGB, high: [22, 190, 176] as RGB, full: 80 }, // percent
  warming: { low: [64, 146, 245] as RGB, high: [255, 122, 40] as RGB, full: 0.6 }, // °C per decade
  link: { low: [214, 150, 40] as RGB, high: [22, 190, 176] as RGB, full: 0.7 }, // correlation
  roni: { low: [64, 146, 245] as RGB, high: [255, 122, 40] as RGB, full: 2 }, // °C
};
export type Scale = keyof typeof SCALES;

/** 0 at average, 1 at the end of the scale. */
export const strength = (scale: Scale, v: number) => Math.min(1, Math.abs(v) / SCALES[scale].full);

export function colour(scale: Scale, v: number, alpha = 1): string {
  const s = SCALES[scale];
  const end = v < 0 ? s.low : s.high;
  const k = strength(scale, v) ** 0.75; // lift small values off the neutral
  return `rgb(${MID.map((m, i) => Math.round(m + (end[i]! - m) * k)).join(' ')} / ${alpha})`;
}

export const gradient = (scale: Scale) => {
  const f = SCALES[scale].full;
  return `linear-gradient(90deg, ${[-1, -0.5, 0, 0.5, 1].map((x) => colour(scale, x * f)).join(', ')})`;
};
export const fullScale = (scale: Scale) => SCALES[scale].full;
