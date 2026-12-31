// Builds a nautical chart pack for any coast: heights and depths, coastline, names, buoys and lights.
// The printed charts in data/ come from the same code, fed with NOAA sea-floor grids by tools/build_charts.mjs.
import { project, unproject, mapId, coordName, heights, tile, overpass, simplify, clipRing, clipLine, same, chain, area, encode, anchor, seaMask, MAX_LAT } from '../../topo/js/survey.js';

const Z = 13, N = 1024, FT = 3.28084;
export const FEATURES = `way[natural~"^(coastline|water)$"];relation[type=multipolygon][natural=water];
way[highway~"^(motorway|trunk|primary|secondary)$"];
nwr[natural~"^(bay|strait|cape|reef|peak)$"][name];nwr[place~"^(city|town|village|hamlet|island|islet)$"][name];
nwr[man_made=lighthouse];node["seamark:type"~"^(buoy_lateral|buoy_safe_water|buoy_isolated_danger|buoy_special_purpose|beacon_lateral|light_major|light_minor)$"];`;
const fail = advice => Object.assign(new Error(advice), { advice });
const r1 = v => Math.round(v * 10) / 10;

export function frame(lat, lon) {
  const [cx, cy] = project(+lat.toFixed(4), +lon.toFixed(4)), x0 = Math.max(0, Math.min(256 * 2 ** Z - N, Math.floor(cx) - N / 2)), y0 = Math.floor(cy) - N / 2;
  const [north, west] = unproject(x0, y0), [south, east] = unproject(x0 + N, y0 + N);
  return { x0, y0, north, south, west, east };
}

// Detailed tiles are flat at sea in most countries. Zoom 10 carries the sea floor (roughly 100 m a pixel), so
// take depths from there: a median drops stray spikes, and a wide blur rounds the pixels into contours.
async function seaFloor(x0, y0, signal) {
  const S = 2 ** (Z - 10), P = 6, w = N / S + 2 * P, ax = Math.floor(x0 / S) - P, ay = Math.floor(y0 / S) - P, c = new Float32Array(w * w), jobs = [];
  for (let ty = ay >> 8; ty <= (ay + w - 1) >> 8; ty++) for (let tx = ax >> 8; tx <= (ax + w - 1) >> 8; tx++) jobs.push([tx, ty]);
  await Promise.all(jobs.map(async ([tx, ty]) => {
    const e = await tile(10, tx, ty, signal), ox = tx * 256 - ax, oy = ty * 256 - ay;
    for (let y = Math.max(0, -oy); y < Math.min(256, w - oy); y++) for (let x = Math.max(0, -ox); x < Math.min(256, w - ox); x++) c[(y + oy) * w + x + ox] = e[y * 256 + x];
  }));
  const at = (g, x, y) => g[Math.max(0, Math.min(w - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];
  const over = (g, fn) => Float32Array.from(g, (_, i) => fn(i % w, i / w | 0)), near = (g, x, y) => [-1, 0, 1].flatMap(j => [-1, 0, 1].map(i => at(g, x + i, y + j)));
  let m = over(c, (x, y) => near(c, x, y).sort((a, b) => a - b)[4]);
  m = over(m, (x, y) => near(m, x, y).reduce((s, v, i) => s + v * [1, 2, 1, 2, 4, 2, 1, 2, 1][i], 0) / 16);
  // Cubic B-spline upsampling keeps the contours round.
  const B = f => [(1 - f) ** 3 / 6, (4 - 6 * f * f + 3 * f ** 3) / 6, (1 + 3 * f + 3 * f * f - 3 * f ** 3) / 6, f ** 3 / 6], out = new Float32Array(N * N), axis = o => Array.from({ length: N }, (_, i) => { const v = (o + i + .5) / S - .5, k = Math.floor(v); return [k, B(v - k)]; });
  const X = axis(x0 - ax * S), Y = axis(y0 - ay * S);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const [i, u] = X[x], [j, v] = Y[y]; let s = 0; for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) s += u[a] * v[b] * m[(j + b - 1) * w + i + a - 1]; out[y * N + x] = s; }
  return out;
}

function features(elements, f) {
  const pt = g => { const [x, y] = project(g.lat, g.lon); return [x - f.x0, y - f.y0]; }, within = ([x, y], m = 12) => x > m && y > m && x < N - m && y < N - m;
  const out = { water: [], road: [] }, labels = [], marks = [], coast = [], roads = [];
  for (const el of elements) {
    const t = el.tags || {}, name = t['name:en'] || t.name || '';
    if (el.type === 'way' && t.natural === 'coastline') { if (el.geometry) coast.push(...clipLine(el.geometry.filter(Boolean).map(pt))); continue; }
    const lines = el.type === 'relation' ? (el.members || []).filter(m => m.type === 'way' && m.geometry?.length > 1).map(m => m.geometry.filter(Boolean).map(pt)) : el.type === 'way' ? [(el.geometry || []).filter(Boolean).map(pt)] : [];
    if (t.highway) { roads.push(...lines); continue; }
    const rings = () => chain(lines.filter(p => p.length > 1)).filter(p => p.length > 3 && same(p[0], p.at(-1))).map(p => clipRing(p.slice(0, -1))).filter(p => p.length > 2).sort((a, b) => area(b) - area(a));
    if (t.natural === 'water') { const rs = rings().map(p => simplify(p, .25)).filter(p => p.length > 2 && area(p) > 1.5); if (rs.length) out.water.push(rs.map(encode)); continue; }
    // Everything else is a point: its own, or a spot inside its outline.
    let at = null, size = 0;
    if (el.type === 'node') at = pt(el);
    else { const rs = rings(); if (rs.length) { at = anchor([rs[0]]); size = Math.sqrt(area(rs[0])); } else if (el.bounds) { const b = el.bounds; at = pt({ lat: (b.minlat + b.maxlat) / 2, lon: (b.minlon + b.maxlon) / 2 }); } }
    if (!at || !within(at)) continue;
    const [x, y] = [r1(at[0]), r1(at[1])], s = t['seamark:type'] || '';
    if (t.man_made === 'lighthouse' || s === 'light_major') { if (!marks.some(m => m.k === 'light' && Math.hypot(m.x - x, m.y - y) < 6)) marks.push({ k: 'light', x, y, t: name || t['seamark:name'] || 'Light' }); continue; }
    if (s && !/^(landmark|rock)/.test(s) && !t.natural && !t.place) {
      const col = `${t[`seamark:${s}:colour`] || ''} ${t[`seamark:${s}:category`] || ''}`;
      const c = /green/.test(col) && !/red/.test(col) ? 'green' : /red/.test(col) ? 'red' : /port/.test(col) ? 'green' : /starboard/.test(col) ? 'red' : /yellow/.test(col) || s.includes('special') ? 'yellow' : 'white';
      marks.push({ k: 'buoy', x, y, c, t: t['seamark:name'] || name || (t.ref ? `Buoy ${t.ref}` : `${c[0].toUpperCase()}${c.slice(1)} buoy`) }); continue;
    }
    if (!name) continue;
    const k = /^(bay|strait|reef)$/.test(t.natural) ? 'sea' : t.natural === 'cape' ? 'cape' : t.natural === 'peak' ? 'peak' : /^(island|islet)$/.test(t.place) ? 'island' : 'town';
    labels.push({ t: name, k, x, y, w: Math.round(size) || { city: 60, town: 40, village: 25 }[t.place] || 0 });
  }
  for (const c of chain(roads.filter(p => p.length > 1))) for (const p of clipLine(c)) out.road.push(encode(simplify(p, .3)));
  return { ...out, labels, marks, coast };
}

// h: metres, N x N. deep: coarse sea floor for charts whose detailed heights stop at the shore. elements: Overpass elements, or null if they did not load.
export function compile({ lat, lon, name, place, ...extra }, h, elements, deep) {
  const f = frame(lat, lon), { coast, ...rest } = elements ? features(elements, f) : { labels: [], marks: [], coast: [] };
  let sea = coast.length ? seaMask(coast, h) : Uint8Array.from(h, v => v < (deep ? .05 : 0) ? 1 : 0), wet = 0; for (const s of sea) wet += s;
  if (wet < N * N * .06) throw fail('There is too little water in this frame. Move it over a coast.');
  // Big lakes are mapped as coast too. Measure their depths from the lake surface, which the lowest shore shows.
  const shore = []; for (let i = N; i < N * N - N; i += 3) if (!sea[i] && (sea[i - 1] || sea[i + 1] || sea[i - N] || sea[i + N])) shore.push(h[i]);
  shore.sort((a, b) => a - b); let level = shore[shore.length >> 2] || 0; if (level < 20) level = 0;
  // Use one source for the whole sea, so there is no seam: the detailed grid only where it really covers the water.
  let known = 0; for (let i = 0; i < h.length; i++) if (sea[i] && h[i] - level < -1) known++;
  const floor = deep && !level && known < wet * .7 ? deep : h;
  let min = 0, max = 0;
  const d = Float32Array.from(h, (v, i) => { const z = sea[i] ? Math.min(floor[i] - level, -.5) : Math.max(v - level, .5); if (z < min) min = z; if (z > max) max = z; return z; });
  const zmin = Math.floor(min), q = max - zmin < 6000 ? .1 : .25, data = Uint16Array.from(d, v => Math.round((v - zmin) / q));
  const pick = (range, most) => [2, 5, 10, 20, 50, 100, 200, 500, 1000].find(v => range * FT / v <= most) || 2000;
  return {
    id: mapId(lat, lon), q: data, meta: {
      id: mapId(lat, lon), custom: true, partial: !elements, title: name || coordName(lat, lon), place: place || '', lat, lon, n: N, zmin, zmax: max, q, interval: 1,
      depthStep: pick(-min, 42), landStep: pick(max, 34), wind: 235, mpu: 40075016.686 * Math.cos(lat * Math.PI / 180) / (256 * 2 ** Z),
      north: f.north, south: f.south, west: f.west, east: f.east, ...rest, ...extra,
    },
  };
}

export async function buildChart(spec, step = () => {}, signal) {
  const { lat, lon } = spec;
  if (!(Math.abs(lat) <= MAX_LAT) || !(Math.abs(lon) <= 180)) throw fail('Choose a place between 80° south and 80° north.');
  const f = frame(lat, lon); step('Sounding the sea floor');
  const vec = overpass([f.south, f.west, f.north, f.east], signal, FEATURES).catch(err => { if (signal?.aborted) throw err; console.warn('Chart details unavailable:', err); return null; });
  vec.catch(() => {});
  const [h, deep] = await Promise.all([heights(f.x0, f.y0, signal, step), seaFloor(f.x0, f.y0, signal)]);
  step('Reading the coastline, buoys and names. Busy areas can take a minute.');
  const els = await vec; signal?.throwIfAborted(); step('Drawing the chart');
  return compile(spec, h, els, deep);
}
