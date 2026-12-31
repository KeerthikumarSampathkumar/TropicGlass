import { geoDistance, geoGraticule10, geoOrthographic, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import land from 'world-atlas/land-110m.json';
import { colour, strength, type Scale } from './colour';
import type { City } from './data';
import { h } from './dom';
import { country } from './format';
import { t } from './i18n';

export interface Dot { city: City; value: number | null; solid: boolean; text: string }
export interface Scene { scale: Scale; dots: Dot[]; roni: number | null }

const topo = land as unknown as Topology<{ land: GeometryCollection }>;
/** Land outlines only: no borders, so no position on disputed ones. */
const LAND = feature(topo, topo.objects.land) as GeoPermissibleObjects;
const GRID = geoGraticule10();

/** The Niño 3.4 box, 5°N-5°S and 170°W-120°W: where the index is measured. */
const BOX: GeoPermissibleObjects = (() => {
  const top: [number, number][] = [];
  const bottom: [number, number][] = [];
  for (let lon = -170; lon <= -120; lon += 5) {
    top.push([lon, 5]);
    bottom.unshift([lon, -5]);
  }
  return { type: 'Polygon', coordinates: [[...top, ...bottom, top[0]!]] };
})();

/** A globe to turn by hand. Drawn in 2D, so it needs no graphics card or map service. */
export function globe(onPick: (c: City) => void): { el: HTMLElement; show: (s: Scene) => void } {
  const canvas = h('canvas', { role: 'img', 'aria-label': t('globe_label') });
  const tip = h('div', { class: 'tip', hidden: true });
  const zoomBy = (k: number) => () => { zoom = Math.min(4, Math.max(1, zoom * k)); still(); };
  const el = h('div', { class: 'globe' }, canvas, tip, h('div', { class: 'zoom' },
    h('button', { type: 'button', 'aria-label': t('zoom_in'), onClick: zoomBy(1.4) }, '+'),
    h('button', { type: 'button', 'aria-label': t('zoom_out'), onClick: zoomBy(1 / 1.4) }, '−')));
  const ctx = canvas.getContext('2d')!;
  const projection = geoOrthographic().clipAngle(90).precision(0.6);
  const path = geoPath(projection, ctx);
  let scene: Scene = { scale: 'temp', dots: [], roni: null };
  let [lon, lat, zoom, size] = [-118, 8, 1, 0];
  let hover: Dot | null = null;
  let drag: { x: number; y: number; lon: number; lat: number; moved: boolean } | null = null;
  let spinning = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let visible = true;
  let queued = false;

  function still() { spinning = false; redraw(); }
  function redraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; draw(); });
  }
  const inFront = (c: City) => geoDistance([c.lon, c.lat], [lon, lat]) < 1.5;
  const radius = (d: Dot) => (d.value === null ? 2.5 : 4 + 7 * strength(scene.scale, d.value)) * Math.sqrt(zoom) * (size < 420 ? 0.85 : 1);

  function draw() {
    if (!size) return;
    const mid = size / 2;
    const R = mid * 0.93 * zoom;
    projection.translate([mid, mid]).scale(R).rotate([-lon, -lat]);
    ctx.clearRect(0, 0, size, size);
    const air = ctx.createRadialGradient(mid, mid, R * 0.97, mid, mid, R * 1.08);
    air.addColorStop(0, 'rgb(120 205 200 / .38)');
    air.addColorStop(1, 'rgb(120 205 200 / 0)');
    ctx.fillStyle = air;
    ctx.fillRect(0, 0, size, size);
    const sea = ctx.createRadialGradient(mid - R * 0.35, mid - R * 0.4, R * 0.1, mid, mid, R);
    sea.addColorStop(0, '#1d5a60');
    sea.addColorStop(0.65, '#103d43');
    sea.addColorStop(1, '#092629');
    const fill = (o: GeoPermissibleObjects, style: string | CanvasGradient) => { ctx.beginPath(); path(o); ctx.fillStyle = style; ctx.fill(); };
    const line = (o: GeoPermissibleObjects, style: string, w: number) => { ctx.beginPath(); path(o); ctx.strokeStyle = style; ctx.lineWidth = w; ctx.stroke(); };
    fill({ type: 'Sphere' }, sea);
    line(GRID, 'rgb(190 230 225 / .09)', 1);
    if (scene.roni !== null) {
      // A soft halo, then the box itself. Only the box is measured.
      const glow = 0.25 + 0.5 * strength('roni', scene.roni);
      line(BOX, colour('roni', scene.roni, glow * 0.35), 14);
      fill(BOX, colour('roni', scene.roni, glow));
      line(BOX, colour('roni', scene.roni, 0.95), 1.5);
    }
    fill(LAND, '#3b6c68');
    line(LAND, 'rgb(190 230 225 / .35)', 0.7);
    if (scene.roni !== null && geoDistance([-145, 0], [lon, lat]) < 1.05) {
      const p = projection([-145, -9]);
      if (p) label(`${t('box_name')} ${scene.roni > 0 ? '+' : ''}${scene.roni.toFixed(1).replace('-', '−')} °C`, p[0], p[1], 'center', false);
    }
    // Small first, so strong departures sit on top.
    const front = scene.dots.filter((d) => inFront(d.city)).sort((a, b) => radius(a) - radius(b));
    for (const d of front) {
      const p = projection([d.city.lon, d.city.lat]);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p[0], p[1], radius(d), 0, 2 * Math.PI);
      const c = d.value === null ? 'rgb(160 185 181 / .7)' : colour(scene.scale, d.value);
      ctx.lineWidth = 1.5;
      if (d.solid || d.value === null) {
        ctx.fillStyle = c;
        ctx.fill();
        ctx.strokeStyle = '#06191c';
      } else {
        ctx.fillStyle = 'rgb(6 25 28 / .55)';
        ctx.fill();
        ctx.strokeStyle = c;
      }
      ctx.stroke();
    }
    // Name the strongest three in view, where names do not collide.
    const taken: [number, number][] = [];
    for (const d of [...front].reverse()) {
      if (taken.length >= 3 || d.value === null) break;
      const p = projection([d.city.lon, d.city.lat])!;
      if (geoDistance([d.city.lon, d.city.lat], [lon, lat]) > 1.15 || taken.some((q) => Math.abs(q[0] - p[0]) < 110 && Math.abs(q[1] - p[1]) < 24)) continue;
      taken.push(p);
      const right = p[0] < size * 0.72;
      label(d.city.name, p[0] + (right ? 1 : -1) * (radius(d) + 5), p[1] + 5, right ? 'left' : 'right', true);
    }
    if (hover && inFront(hover.city)) {
      const p = projection([hover.city.lon, hover.city.lat])!;
      ctx.beginPath();
      ctx.arc(p[0], p[1], radius(hover) + 4, 0, 2 * Math.PI);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  function label(text: string, x: number, y: number, align: CanvasTextAlign, strong: boolean) {
    ctx.font = `${strong ? 700 : 500} ${size < 420 ? 13 : 15}px 'Atkinson Hyperlegible Next Variable', sans-serif`;
    ctx.textAlign = align;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgb(6 25 28 / .75)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = '#f0f7f5';
    ctx.fillText(text, x, y);
  }

  const where = (e: PointerEvent): [number, number] => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  function nearest([x, y]: [number, number], reach: number): Dot | null {
    let best: Dot | null = null;
    let least = reach;
    for (const d of scene.dots) {
      const p = inFront(d.city) ? projection([d.city.lon, d.city.lat]) : null;
      const gap = p ? Math.hypot(p[0] - x, p[1] - y) - radius(d) : Infinity;
      if (gap < least) [best, least] = [d, gap];
    }
    return best;
  }
  function point(d: Dot | null) {
    hover = d;
    tip.hidden = !d;
    canvas.style.cursor = d ? 'pointer' : 'grab';
    if (d) {
      const p = projection([d.city.lon, d.city.lat])!;
      tip.replaceChildren(h('strong', {}, `${d.city.name}, ${country(d.city)}`), h('span', {}, d.text));
      tip.style.left = `${Math.min(Math.max(p[0], 95), size - 95)}px`;
      tip.style.top = `${p[1] - radius(d) - 12}px`;
    }
    redraw();
  }
  canvas.addEventListener('pointerdown', (e) => {
    spinning = false;
    drag = { x: e.clientX, y: e.clientY, lon, lat, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return point(nearest(where(e), 10));
    const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
    if (Math.hypot(dx, dy) > 5) drag.moved = true;
    if (!drag.moved) return;
    const k = 75 / (size / 2) / zoom;
    lon = ((drag.lon - dx * k + 540) % 360) - 180;
    lat = Math.max(-75, Math.min(75, drag.lat + dy * k));
    if (hover) point(null);
    redraw();
  });
  canvas.addEventListener('pointerup', (e) => {
    const tap = drag && !drag.moved;
    drag = null;
    if (!tap) return;
    const d = nearest(where(e), e.pointerType === 'touch' ? 22 : 10);
    // Touch has no hover, so the first tap shows the figures and the second opens the city.
    if (d && (e.pointerType !== 'touch' || hover === d)) onPick(d.city);
    else point(d);
  });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('pointerleave', (e) => { if (!drag && e.pointerType !== 'touch') point(null); });

  new ResizeObserver(() => {
    const w = Math.round(canvas.clientWidth);
    if (!w) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    size = w;
    canvas.width = canvas.height = w * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }).observe(canvas);
  new IntersectionObserver(([i]) => { visible = !!i?.isIntersecting; }).observe(canvas);
  void document.fonts?.ready.then(redraw);
  let last = 0;
  const spin = (now: number) => {
    if (!spinning || (last && !canvas.isConnected)) return;
    if (visible && canvas.isConnected && !hover && now - last > 33) {
      if (last) lon = ((lon + Math.min(now - last, 100) * 0.0035 + 540) % 360) - 180;
      last = now;
      draw();
    }
    requestAnimationFrame(spin);
  };
  requestAnimationFrame(spin);

  return { el, show: (s) => {
    const id = hover?.city.id;
    scene = s;
    if (id) point(s.dots.find((d) => d.city.id === id) ?? null);
    redraw();
  } };
}
