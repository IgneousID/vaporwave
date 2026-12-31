// Builds a map pack for any place on Earth, in the browser.
// Elevation: AWS Terrain Tiles. Water, woods, roads, trails and names: OpenStreetMap through Overpass.
const TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const SEARCH = 'https://nominatim.openstreetmap.org/search';
const Z = 13, N = 1024, FT = 3.28084;
export const MAX_LAT = 80;

export const project = (lat, lon, z = Z) => {
  const w = 256 * 2 ** z, s = Math.sin(lat * Math.PI / 180);
  return [(lon + 180) / 360 * w, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * w];
};
export const unproject = (x, y, z = Z) => {
  const w = 256 * 2 ** z;
  return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / w))) * 180 / Math.PI, x / w * 360 - 180];
};
export const mapId = (lat, lon) => `at:${lat.toFixed(4)},${lon.toFixed(4)}`;
export const coordName = (lat, lon) => `${Math.abs(lat).toFixed(2)}° ${lat < 0 ? 'S' : 'N'} ${Math.abs(lon).toFixed(2)}° ${lon < 0 ? 'W' : 'E'}`;

// Give each request its own time limit as well as the caller's cancel signal.
async function get(url, ms, signal, init) {
  const c = new AbortController(), stop = () => c.abort(), t = setTimeout(stop, ms);
  signal?.throwIfAborted(); signal?.addEventListener('abort', stop);
  try {
    const r = await fetch(url, { ...init, signal: c.signal });
    return { status: r.status, ok: r.ok, body: r.ok ? await r.arrayBuffer() : null };
  } finally { clearTimeout(t); signal?.removeEventListener('abort', stop); }
}
const json = buf => JSON.parse(new TextDecoder().decode(buf));

// ---------- places ----------
export async function findPlace(q, signal) {
  const m = q.trim().match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (m) return Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180 ? [{ name: '', place: '', lat: +m[1], lon: +m[2] }] : [];
  const r = await get(`${SEARCH}?format=jsonv2&limit=5&accept-language=en&q=${encodeURIComponent(q)}`, 15000, signal);
  if (!r.ok) throw new Error(`Search ${r.status}`);
  const seen = new Set();
  return json(r.body).map(p => {
    const parts = p.display_name.split(', ').filter(s => !/^\d[\d-]*$/.test(s));
    return { name: p.name || parts[0], place: [...new Set(parts.slice(1).slice(-2))].join(', '), lat: +p.lat, lon: +p.lon };
  }).filter(p => { const k = p.name + '|' + p.place; return !seen.has(k) && seen.add(k); });
}

// ---------- elevation ----------
// PNGs are unpacked by hand: canvas readback can be colour-managed or blurred by privacy settings, which ruins heights.
async function unpng(buf) {
  const d = new DataView(buf), b = new Uint8Array(buf), idat = [];
  let w = 0, h = 0, ch = 0;
  for (let p = 8; p < b.length;) {
    const len = d.getUint32(p), type = String.fromCharCode(...b.subarray(p + 4, p + 8));
    if (type === 'IHDR') {
      w = d.getUint32(p + 8); h = d.getUint32(p + 12); ch = { 2: 3, 6: 4 }[b[p + 17]];
      if (b[p + 16] !== 8 || !ch || b[p + 20]) throw new Error('Unexpected tile format');
    } else if (type === 'IDAT') idat.push(b.subarray(p + 8, p + 8 + len));
    p += len + 12;
  }
  const raw = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const row = w * ch, out = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)], s = y * (row + 1) + 1, o = y * row;
    for (let x = 0; x < row; x++) {
      const A = x >= ch ? out[o + x - ch] : 0, B = y ? out[o + x - row] : 0, C = y && x >= ch ? out[o + x - row - ch] : 0;
      let v = 0;
      if (f === 1) v = A; else if (f === 2) v = B; else if (f === 3) v = (A + B) >> 1;
      else if (f === 4) { const q = A + B - C, a = Math.abs(q - A), bb = Math.abs(q - B), c = Math.abs(q - C); v = a <= bb && a <= c ? A : bb <= c ? B : C; }
      out[o + x] = raw[s + x] + v;
    }
  }
  const e = new Float32Array(w * h);
  for (let i = 0; i < e.length; i++) e[i] = out[i * ch] * 256 + out[i * ch + 1] + out[i * ch + 2] / 256 - 32768;
  return e;
}
export async function tile(z, x, y, signal) {
  const n = 2 ** z;
  if (y < 0 || y >= n) return new Float32Array(65536);
  const url = `${TILES}/${z}/${((x % n) + n) % n}/${y}.png`;
  for (let go = 0; ; go++) {
    try {
      const r = await get(url, 20000, signal);
      if (r.ok) return await unpng(r.body);
      throw new Error(`Elevation tile ${r.status}`);
    } catch (err) { if (signal?.aborted || go === 2) throw err; }
  }
}
export async function heights(x0, y0, signal, step) {
  const R = 4, S = N + 2 * R, big = new Float32Array(S * S), ax = x0 - R, ay = y0 - R, jobs = [];
  for (let ty = ay >> 8; ty <= (ay + S - 1) >> 8; ty++) for (let tx = ax >> 8; tx <= (ax + S - 1) >> 8; tx++) jobs.push([tx, ty]);
  const total = jobs.length; let done = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let j; (j = jobs.pop());) {
      const [tx, ty] = j, e = await tile(Z, tx, ty, signal), ox = tx * 256 - ax, oy = ty * 256 - ay;
      for (let y = Math.max(0, -oy); y < Math.min(256, S - oy); y++) for (let x = Math.max(0, -ox); x < Math.min(256, S - ox); x++) big[(y + oy) * S + x + ox] = e[y * 256 + x];
      step(`Reading elevation, ${++done} of ${total} tiles`);
    }
  }));
  // Same light blur as the printed sheets, so contours run smooth.
  const k = []; let sum = 0; for (let i = -R; i <= R; i++) sum += k[i + R] = Math.exp(-i * i / 2.42);
  const mid = new Float32Array(S * N), out = new Float32Array(N * N);
  for (let y = 0; y < S; y++) for (let x = 0; x < N; x++) { let v = 0; for (let i = 0; i <= 2 * R; i++) v += k[i] * big[y * S + x + i]; mid[y * N + x] = v / sum; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; for (let i = 0; i <= 2 * R; i++) v += k[i] * mid[(y + i) * N + x]; out[y * N + x] = v / sum; }
  return out;
}

// ---------- vectors ----------
const LAND_FEATURES = `way[natural~"^(water|wood|glacier|coastline)$"];relation[type=multipolygon][natural~"^(water|wood|glacier)$"];
way[landuse~"^(forest|reservoir)$"];relation[type=multipolygon][landuse~"^(forest|reservoir)$"];
way[waterway~"^(river|stream|canal)$"];
way[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|track|path|bridleway)$"];
node[natural~"^(peak|volcano|saddle)$"][name];node[waterway=waterfall][name];node[natural=valley][name];node[place~"^(city|town|village|hamlet)$"][name];`;
export async function overpass(bbox, signal, features = LAND_FEATURES) {
  const q = `[out:json][timeout:50][bbox:${bbox.map(v => v.toFixed(5)).join(',')}];(
${features}
);out tags geom;`;
  let last;
  // Public servers are often busy, so go round twice.
  for (const [i, url] of [...OVERPASS, ...OVERPASS].entries()) {
    try {
      if (i === OVERPASS.length) await new Promise(r => setTimeout(r, 4000));
      const r = await get(url, 60000, signal, { method: 'POST', body: new URLSearchParams({ data: q }) });
      if (!r.ok) throw new Error(`Overpass ${r.status}`);
      const j = json(r.body);
      if (/error/i.test(j.remark || '')) throw new Error(j.remark);     // timeouts come back as 200 with a remark
      return j.elements;
    } catch (err) { if (signal?.aborted) throw err; last = err; }
  }
  throw last;
}
const LO = -4, HI = N + 4;
export function simplify(p, tol) {
  if (p.length < 3) return p;
  const keep = new Uint8Array(p.length), st = [[0, p.length - 1]]; keep[0] = keep[p.length - 1] = 1;
  while (st.length) {
    const [a, b] = st.pop(), [ax, ay] = p[a], dx = p[b][0] - ax, dy = p[b][1] - ay, l = dx * dx + dy * dy; let m = tol * tol, at = 0;
    for (let i = a + 1; i < b; i++) {
      const px = p[i][0] - ax, py = p[i][1] - ay, t = l ? Math.max(0, Math.min(1, (px * dx + py * dy) / l)) : 0, d = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      if (d > m) { m = d; at = i; }
    }
    if (at) { keep[at] = 1; st.push([a, at], [at, b]); }
  }
  return p.filter((_, i) => keep[i]);
}
export function clipRing(p) {
  for (const [ax, lim, s] of [[0, LO, 1], [0, HI, -1], [1, LO, 1], [1, HI, -1]]) {
    const out = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length], ia = (a[ax] - lim) * s >= 0, ib = (b[ax] - lim) * s >= 0;
      if (ia) out.push(a);
      if (ia !== ib) { const t = (lim - a[ax]) / (b[ax] - a[ax]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    p = out; if (!p.length) break;
  }
  return p;
}
export function clipLine(p) {
  const out = []; let cur = [];
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], off = [0, 1].some(k => Math.max(a[k], b[k]) < LO || Math.min(a[k], b[k]) > HI);
    if (off) { if (cur.length > 1) out.push(cur); cur = []; } else { if (!cur.length) cur.push(a); cur.push(b); }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}
export const same = (a, b) => a[0] === b[0] && a[1] === b[1];
// Join ways that share an end point. Points are compared before any rounding, so shared nodes match exactly.
export function chain(ways) {
  const ends = new Map(), key = p => p[0] + ',' + p[1], add = (p, w) => (ends.get(key(p)) || ends.set(key(p), new Set()).get(key(p))).add(w);
  for (const w of ways) { add(w[0], w); add(w.at(-1), w); }
  const left = new Set(ways), out = [], take = w => { left.delete(w); ends.get(key(w[0])).delete(w); ends.get(key(w.at(-1))).delete(w); };
  for (const w of ways) {
    if (!left.has(w)) continue;
    take(w); let line = w.slice();
    for (let turn = 0; turn < 2; turn++) {
      for (let n; !same(line[0], line.at(-1)) && (n = ends.get(key(line.at(-1)))?.values().next().value);) { take(n); line = line.concat((same(n[0], line.at(-1)) ? n : n.slice().reverse()).slice(1)); }
      line.reverse();
    }
    out.push(line);
  }
  return out;
}
export const area = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s / 2); };
const length = p => { let s = 0; for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return s; };
export const encode = p => { const o = []; let X = 0, Y = 0; for (const q of p) { const x = Math.round(q[0] * 8), y = Math.round(q[1] * 8); o.push(x - X, y - Y); X = x; Y = y; } return o; };
function inside(rings, x, y) {
  let c = false;
  for (const p of rings) for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > y !== p[j][1] > y && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
// A label point that is really on the shape: the middle of its widest span, over a few scan lines.
export function anchor(rings) {
  let y0 = Infinity, y1 = -Infinity, best = null;
  for (const [, y] of rings[0]) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  for (const f of [.5, .4, .6, .3, .7]) {
    const y = y0 + (y1 - y0) * f + .013, xs = [];
    for (const p of rings) for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > y !== p[j][1] > y) xs.push((p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]);
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) if (!best || xs[i + 1] - xs[i] > best[2]) best = [(xs[i] + xs[i + 1]) / 2, y, xs[i + 1] - xs[i]];
  }
  return best;
}

function layers(elements, x0, y0, h) {
  const out = { woods: [], water: [], ice: [], stream: [], dry: [], road: [], lane: [], trail: [] }, labels = [], rivers = new Map(); const coast = [];
  const pt = g => { const [x, y] = project(g.lat, g.lon); return [x - x0, y - y0]; };
  const nameOf = t => t['name:en'] || t.int_name || t.name || '', r1 = v => Math.round(v * 10) / 10;
  const lines = { road: [], lane: [], trail: [], stream: [], dry: [] };
  for (const el of elements) {
    const t = el.tags || {};
    if (el.type === 'node') {
      const [x, y] = pt(el), nm = nameOf(t); if (x < 14 || y < 14 || x > N - 14 || y > N - 14 || !nm) continue;
      const k = t.place ? 'town' : t.waterway ? 'falls' : { peak: 'peak', volcano: 'peak', saddle: 'gap', valley: 'valley' }[t.natural];
      const said = /^-?\d+(\.\d+)?( ?m)?$/.test(t.ele || '') ? parseFloat(t.ele) : NaN;
      labels.push({ t: nm, k, x: r1(x), y: r1(y), z: Math.round((isNaN(said) ? h[(y | 0) * N + (x | 0)] : said) * FT), w: { city: 10, town: 8, village: 6.6, hamlet: 5.8 }[t.place] });
      continue;
    }
    if (t.natural === 'coastline') { if (el.geometry) coast.push(...clipLine(el.geometry.filter(Boolean).map(pt))); continue; }
    const kind = t.natural === 'glacier' ? 'ice' : t.natural === 'water' || t.landuse === 'reservoir' ? 'water' : t.natural === 'wood' || t.landuse === 'forest' ? 'woods' : null;
    const raw = el.type === 'relation' ? (el.members || []).filter(m => m.type === 'way' && m.geometry?.length > 1).map(m => m.geometry.filter(Boolean).map(pt)) : el.geometry ? [el.geometry.filter(Boolean).map(pt)] : [];
    if (kind) {
      const rings = chain(raw.filter(p => p.length > 1)).filter(p => p.length > 3 && same(p[0], p.at(-1))).map(p => simplify(clipRing(p.slice(0, -1)), kind === 'woods' ? .45 : .2))
        .filter(p => p.length > 2 && area(p) > (kind === 'woods' ? 6 : 1.2)).sort((a, b) => area(b) - area(a));
      if (!rings.length) continue;
      out[kind].push(rings.map(encode));
      const nm = nameOf(t), a = area(rings[0]);
      if (nm && kind !== 'woods' && t.water !== 'river' && a > 50) { const c = anchor(rings); if (c && inside(rings, c[0], c[1])) labels.push({ t: nm, k: kind, x: r1(c[0]), y: r1(c[1]), w: Math.round(a) }); }
      continue;
    }
    const k = t.waterway ? (t.intermittent === 'yes' ? 'dry' : 'stream') : /^(motorway|trunk|primary|secondary)$/.test(t.highway) ? 'road' : /^(path|bridleway)$/.test(t.highway) ? 'trail' : t.highway ? 'lane' : null;
    if (!k) continue;
    for (const p of raw) if (p.length > 1) {
      lines[k].push(p);
      if (t.waterway && nameOf(t)) { const n = nameOf(t); (rivers.get(n) || rivers.set(n, []).get(n)).push(p); }
    }
  }
  // Joined first, so dashes run on across way breaks.
  for (const k in lines) for (const c of chain(lines[k])) for (const p of clipLine(c)) if (length(p) > 2) out[k].push(encode(simplify(p, .2)));
  for (const [t, ps] of rivers) {
    const p = chain(ps).flatMap(clipLine).sort((a, b) => length(b) - length(a))[0]; if (!p) continue;
    const s = simplify(p, 3), L = length(s); if (L < 70) continue;
    const pts = [];
    for (let i = 0; i < 40; i++) {
      let d = L * (.05 + .9 * i / 39), j = 1;
      for (; j < s.length - 1; j++) { const g = Math.hypot(s[j][0] - s[j - 1][0], s[j][1] - s[j - 1][1]); if (d <= g) break; d -= g; }
      const a = s[j - 1], b = s[j], f = Math.min(1, d / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1)); pts.push([r1(a[0] + (b[0] - a[0]) * f), r1(a[1] + (b[1] - a[1]) * f)]);
    }
    labels.push({ t, k: 'stream', w: Math.round(L), p: pts });
  }
  return { ...out, labels, coast };
}

// OpenStreetMap draws coastlines with the water on the right. The coast cuts the sheet into regions, and
// each region is sea or land by which side of the coast most of its shore lies on. Voting keeps a pier or
// a narrow channel from flooding the land behind it.
export function seaMask(coast, h) {
  const WALL = -1, reg = new Int32Array(N * N), at = (x, y) => x < 0 || y < 0 || x >= N || y >= N ? -1 : Math.floor(y) * N + Math.floor(x);
  const segs = coast.flatMap(p => p.slice(1).map((b, i) => [p[i], b, Math.hypot(b[0] - p[i][0], b[1] - p[i][1])])).filter(s => s[2] > 0);
  for (const [a, b, l] of segs) { const k = Math.ceil(l * 4); for (let i = 0; i <= k; i++) { const c = at(a[0] + (b[0] - a[0]) * i / k, a[1] + (b[1] - a[1]) * i / k); if (c >= 0) reg[c] = WALL; } }
  const near = c => { const x = c % N; return [x ? c - 1 : -1, x < N - 1 ? c + 1 : -1, c - N, c + N].filter(d => d >= 0 && d < N * N); };
  let id = 0;
  for (let i = 0; i < reg.length; i++) if (!reg[i]) {
    const st = [i]; reg[i] = ++id;
    while (st.length) for (const d of near(st.pop())) if (!reg[d]) { reg[d] = id; st.push(d); }
  }
  const vote = new Float64Array(id + 1);
  for (const [a, b, l] of segs) {
    const k = Math.ceil(l), nx = -(b[1] - a[1]) / l * 1.8, ny = (b[0] - a[0]) / l * 1.8;
    for (let i = 0; i < k; i++) for (const side of [1, -1]) {
      const f = (i + .5) / k, c = at(a[0] + (b[0] - a[0]) * f + nx * side, a[1] + (b[1] - a[1]) * f + ny * side);
      if (c >= 0 && reg[c] > 0) vote[reg[c]] += side * l / k;
    }
  }
  const sea = Uint8Array.from(reg, r => r > 0 && vote[r] > 0 ? 1 : 0), shore = [];
  for (let i = 0; i < reg.length; i++) if (reg[i] === WALL && h[i] < 1 && near(i).some(d => sea[d])) shore.push(i);
  for (const i of shore) sea[i] = 1;
  return sea;
}

// ---------- pack ----------
export async function survey({ lat, lon, name, place }, step = () => {}, signal) {
  if (!(Math.abs(lat) <= MAX_LAT) || !(Math.abs(lon) <= 180)) throw new RangeError('Outside the area with elevation data');
  const id = mapId(lat, lon), [cx, cy] = project(+lat.toFixed(4), +lon.toFixed(4)), world = 256 * 2 ** Z;
  // Keep the sheet clear of the 180th meridian, where the tile grid wraps.
  const x0 = Math.max(0, Math.min(world - N, Math.floor(cx) - N / 2)), y0 = Math.floor(cy) - N / 2;
  const [north, west] = unproject(x0, y0), [south, east] = unproject(x0 + N, y0 + N);
  step('Reading elevation');
  const vectors = overpass([south, west, north, east], signal).catch(err => { if (signal?.aborted) throw err; console.warn('Map details unavailable:', err); return null; });
  vectors.catch(() => {});
  const h = await heights(x0, y0, signal, step);
  step('Reading water, roads and names. Busy areas can take a minute.');
  const els = await vectors, v = els ? layers(els, x0, y0, h) : { labels: [], coast: [] };
  signal?.throwIfAborted();
  step('Drawing the map');
  const { coast, ...rest } = v;
  const sea = coast.length ? seaMask(coast, h) : null; let min = Infinity, max = -Infinity;
  for (let i = 0; i < h.length; i++) { if (sea?.[i]) h[i] = -1; if (h[i] < min) min = h[i]; if (h[i] > max) max = h[i]; }     // flatten the sea floor
  const zmin = Math.floor(min), q = new Uint16Array(N * N);
  for (let i = 0; i < q.length; i++) q[i] = Math.round((h[i] - zmin) * 4);
  const interval = [10, 20, 40, 50, 100, 200].find(v => (max - min) * FT / v <= 60) || 500;
  return {
    id, q, sea, meta: {
      ...rest, id, custom: true, partial: !els, title: name || coordName(lat, lon), place: place || '', lat, lon, interval, start: [512, 512, 45], n: N, zmin, zmax: max, q: .25,
      mpu: 40075016.686 * Math.cos(lat * Math.PI / 180) / world, north, south, west, east,
    },
  };
}
