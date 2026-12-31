// Loads a map pack and turns it into the arrays and rasters the renderer needs.

export const FT = 3.28084;

export async function loadMap(id) {
  const [meta, buf] = await Promise.all([
    fetch(`data/${id}.json`).then(ok).then(r => r.json()),
    fetch(`data/${id}.bin`).then(ok).then(r =>
      new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()),
  ]);
  const n = meta.n, b = new Uint8Array(buf), half = n * n;
  const q = new Uint16Array(n * n);
  for (let y = 0; y < n; y++) {
    let v = 0;
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      v += ((b[i] | (b[half + i] << 8)) << 16) >> 16;
      q[i] = v;
    }
  }
  return unpack({ meta, q });
}
// q: heights in steps of meta.q metres above meta.zmin.
export function unpack({ meta, q, sea }) {
  const n = meta.n, interval = meta.interval || 100;      // feet between contours; every 5th line is an index line
  // Heights in contour levels. Whole numbers are contour lines.
  const e = new Float32Array(n * n);
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < e.length; i++) {
    const l = e[i] = (meta.zmin + q[i] * meta.q) * FT / interval;
    if (l < min) min = l;
    if (l > max) max = l;
  }
  // The grade the car cuts to: half a level under the lowest line, so flat ground carries no contour.
  const base = Math.floor(min) - 0.5;
  return { meta, n, e, sea, base, max, interval, utm: utmAffine(meta) };
}
const ok = r => { if (!r.ok) throw new Error(`${r.status} ${r.url}`); return r; };

// ---------- coordinates ----------
const mercY = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
export function toLatLon(meta, x, y) {
  const a = mercY(meta.north), b = mercY(meta.south), m = a + (b - a) * y / meta.n;
  return [(2 * Math.atan(Math.exp(m)) - Math.PI / 2) * 180 / Math.PI, meta.west + (meta.east - meta.west) * x / meta.n];
}
function utm(lat, lon) {
  const zone = Math.floor((lon + 180) / 6) + 1, a = 6378.137, e2 = 0.00669438, k0 = 0.9996, ep = e2 / (1 - e2);
  const p = lat * Math.PI / 180, dl = (lon - (zone * 6 - 183)) * Math.PI / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2), T = Math.tan(p) ** 2, C = ep * Math.cos(p) ** 2, A = dl * Math.cos(p);
  const M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32) * Math.sin(2 * p) + 15 * e2 ** 2 / 256 * Math.sin(4 * p));
  return [500 + k0 * N * (A + (1 - T + C) * A ** 3 / 6), k0 * (M + N * Math.tan(p) * (A * A / 2 + (5 - T + 9 * C) * A ** 4 / 24)) + (lat < 0 ? 10000 : 0), zone];
}
// World units -> UTM kilometres. Over 15 km a linear fit is good to a few metres.
function utmAffine(meta) {
  const n = meta.n, at = (x, y) => utm(...toLatLon(meta, x, y));
  const o = at(0, 0), r = at(n, 0), d = at(0, n);
  const ex = (r[0] - o[0]) / n, ey = (d[0] - o[0]) / n, nx = (r[1] - o[1]) / n, ny = (d[1] - o[1]) / n, det = ex * ny - ey * nx;
  return {
    zone: o[2], e0: o[0], n0: o[1], ex, ey, nx, ny,
    fwd: (x, y) => [o[0] + ex * x + ey * y, o[1] + nx * x + ny * y],
    inv: (E, N) => { const a = E - o[0], c = N - o[1]; return [(a * ny - ey * c) / det, (ex * c - a * nx) / det]; },
  };
}

// ---------- vector layers -> two RGB masks ----------
// a: R water fill, G streams, B woods.   b: R roads, G trails, B ice.
export function rasterize({ meta, n, sea }, size) {
  const s = size / n;
  const make = () => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d', { alpha: false });
    g.fillStyle = '#000'; g.fillRect(0, 0, size, size);
    g.setTransform(s, 0, 0, s, 0, 0);
    g.globalCompositeOperation = 'lighter';
    g.lineJoin = g.lineCap = 'round';
    return [c, g];
  };
  const path = (g, arrs) => {
    g.beginPath();
    for (const p of arrs || []) {
      let x = 0, y = 0;
      for (let i = 0; i < p.length; i += 2) { x += p[i] / 8; y += p[i + 1] / 8; i ? g.lineTo(x, y) : g.moveTo(x, y); }
    }
  };
  // Printed sheets hold one merged set of rings; built maps hold one set per feature, as features may overlap.
  const fill = (g, k, c) => {
    const sets = Array.isArray(meta[k]?.[0]?.[0]) ? meta[k] : [meta[k]];
    g.fillStyle = c;
    for (const s of sets) { path(g, s); g.fill('evenodd'); }
  };
  const line = (g, k, c, w, dash = []) => { path(g, meta[k]); g.strokeStyle = c; g.lineWidth = w; g.setLineDash(dash); g.stroke(); };
  const [ca, a] = make(), [cb, b] = make();
  fill(a, 'woods', '#00f');
  fill(a, 'water', '#f00');
  if (sea) {
    const t = document.createElement('canvas'); t.width = t.height = n;
    const tg = t.getContext('2d'), im = tg.createImageData(n, n);
    for (let i = 0; i < sea.length; i++) if (sea[i]) { im.data[i * 4] = 255; im.data[i * 4 + 3] = 255; }
    tg.putImageData(im, 0, 0); a.drawImage(t, 0, 0, n, n);
  }
  line(a, 'stream', '#0f0', 0.75);
  line(a, 'dry', '#0a0', 0.6, [3, 1.4, 0.4, 1.4]);
  b.lineCap = 'butt';
  fill(b, 'ice', '#00f');
  line(b, 'trail', '#0f0', 0.65, [2.6, 1.5]);
  b.lineCap = 'round';
  line(b, 'lane', '#a00', 0.8);
  line(b, 'road', '#f00', 2.1);
  return [ca, cb];
}
