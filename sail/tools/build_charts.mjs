// Build the printed charts in sail/data.
//   python sail/tools/dem.py <cache> <id> <lat> <lon>      for each chart below
//   node sail/tools/build_charts.mjs <cache> [id ...]
// Coastline, buoys and names come from Overpass, or from <cache>/<id>.osm.json if that file exists.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, frame, FEATURES } from '../js/chart.js';
import { overpass } from '../../topo/js/survey.js';

const CHARTS = [
  { id: 'goldengate', name: 'San Francisco Bay', place: 'California', lat: 37.835, lon: -122.445, wind: 265 },
  { id: 'acadia', name: 'Mount Desert Island', place: 'Maine', lat: 44.30, lon: -68.25, wind: 220 },
  { id: 'vineyard', name: 'Vineyard Sound', place: 'Massachusetts', lat: 41.47, lon: -70.62, wind: 230 },
  { id: 'sanjuan', name: 'San Juan Islands', place: 'Washington', lat: 48.58, lon: -123.0, wind: 200 },
];
const [cache, ...only] = process.argv.slice(2), out = join(dirname(fileURLToPath(import.meta.url)), '../data');
for (const { id, ...c } of CHARTS.filter(c => !only.length || only.includes(c.id))) {
  const b = readFileSync(join(cache, id + '.f32')), h = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), file = join(cache, id + '.osm.json'), f = frame(c.lat, c.lon);
  if (!existsSync(file)) writeFileSync(file, JSON.stringify({ elements: await overpass([f.south, f.west, f.north, f.east], undefined, FEATURES) }));
  const { q, meta } = compile(c, h, JSON.parse(readFileSync(file)).elements), n = meta.n, raw = new Uint8Array(n * n * 2);
  for (let i = 0; i < q.length; i++) { const d = (q[i] - (i % n ? q[i - 1] : 0)) & 0xffff; raw[i] = d & 255; raw[n * n + i] = d >> 8; }
  Object.assign(meta, { id, custom: false });
  writeFileSync(join(out, id + '.bin'), gzipSync(raw, { level: 9 })); writeFileSync(join(out, id + '.json'), JSON.stringify(meta));
  console.log(id, 'range m', meta.zmin, meta.zmax.toFixed(0), 'steps ft', meta.depthStep, meta.landStep, 'labels', meta.labels.length, 'marks', meta.marks.length, 'water', meta.water.length, 'road', meta.road.length);
}
