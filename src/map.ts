import { geoNaturalEarth1, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import land from 'world-atlas/land-110m.json';
import type { City } from './data';

const NS = 'http://www.w3.org/2000/svg';
const W = 960;
const H = 440;

function svg(tag: string, attrs: Record<string, string | number>): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** Land outlines only: no borders, so no position on disputed ones. */
export function worldMap(cities: City[], label: string): SVGElement {
  const topo = land as unknown as Topology<{ land: GeometryCollection }>;
  const shape = feature(topo, topo.objects.land);
  shape.features = shape.features.filter((f) => f.geometry); // keep valid shapes only
  const projection = geoNaturalEarth1().fitExtent([[4, 4], [W - 4, H + 50]], { type: 'Sphere' });
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'map', role: 'group', 'aria-label': label });
  root.append(svg('path', { d: geoPath(projection)(shape) ?? '', class: 'land' }));
  for (const c of cities) {
    const p = projection([c.lon, c.lat]);
    if (!p) continue;
    // Links are out of the tab order: the search list below covers keyboards.
    const a = svg('a', { href: `#/city/${c.id}`, tabindex: -1, 'aria-label': c.name, class: c.ready ? 'dot' : 'dot empty' });
    const title = svg('title', {});
    title.textContent = `${c.name}, ${c.country}`;
    a.append(title, svg('circle', { cx: p[0], cy: p[1], r: 16, class: 'hit' }), svg('circle', { cx: p[0], cy: p[1], r: 5.5, class: 'pin' }));
    root.append(a);
  }
  return root;
}
