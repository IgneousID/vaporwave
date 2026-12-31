import * as THREE from 'three';
import { loadMap, unpack, toLatLon } from './data.js';
import { Maps, linkFor, readLink, store as saved } from './maps.js';
import { Terrain } from './terrain.js';
import { Letters } from './letters.js';
import { Car } from './car.js';
import { CARS } from './models.js';
import { Input } from './input.js';

const $ = s => document.querySelector(s);
const SHEETS = ['teton', 'yosemite', 'chisos', 'sthelens'];
const VIEWS = [
  { name: 'Map', pitch: 90, relief: 0, size: 360, follow: false },
  { name: 'Relief', pitch: 50, relief: 1.25, size: 400, follow: false },
  { name: 'Chase', pitch: 33, relief: 1.25, size: 250, follow: true },
];
const INKS = {
  survey: {
    neon: 0, cOpen: '#f6f5ea', cWoods: '#cfe5c5', cFlat: '#d6eaca', cWater: '#a6d3df', cStream: '#83bdd0', cIce: '#eef6f8', cLine: '#a88f7c', cIndex: '#86684f', cRoad: '#e58a82',
    cTrail: '#3d4540', cGrid: '#a9d0de', cPaper: '#fdf8e8', cInk: '#23241f', cGlow: '#c9b27a', halo: '#dcead0', letters: ['#23261f', '#3f8fa8', '#6d533e', '#8fc3d6', '#23261f'],
  },
  vapor: {
    neon: 1, cOpen: '#33124f', cWoods: '#241046', cFlat: '#170a33', cWater: '#1c7fb0', cStream: '#29d9f2', cIce: '#4a2a78', cLine: '#d83aa6', cIndex: '#ff6ac6', cRoad: '#ffb38a',
    cTrail: '#ffd6f2', cGrid: '#5a3aa8', cPaper: '#ffe9f8', cInk: '#2a0f3d', cGlow: '#a52a9a', halo: '#260f46', letters: ['#ffe6f7', '#6fe9ff', '#ffc2ea', '#7d5cff', '#ffffff'],
  },
};
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

let renderer;
const canvas = $('#gl');
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); } catch { /* handled below */ }
if (!renderer || !renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) {
  say('This map needs WebGL 2. Try a current browser with hardware acceleration turned on.');
  throw new Error('WebGL 2 with float targets unavailable');
}

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1, 20, 6000);
const terrain = new Terrain(renderer, { lowEnd: coarse }), letters = new Letters(terrain), car = new Car();
const sun = new THREE.DirectionalLight(0xffffff, 1.7); sun.position.set(-1, 2.2, -1);
scene.add(terrain.mesh, letters.mesh, car.shadow, car.group, sun, new THREE.HemisphereLight(0xffffff, 0x8f9e90, 1.15));
const input = new Input(canvas, $('#stick'), document.querySelectorAll('[data-pad]'), key);

let map = null, view = 0, ink = 'survey', zoom = 1, last = null, auto = null, loading = 0;
const cam = { x: 0, y: 0, pitch: 90, yaw: 0, relief: 0, size: 400 };
let W = 1, H = 1, dpr = Math.min(devicePixelRatio || 1, 2);

// ---------- sheets ----------
// src: the id of a printed sheet, or a function that resolves to a built map pack.
async function openSheet(src, first) {
  const ticket = ++loading;
  document.body.classList.add('loading'); say('Unfolding the sheet…');
  try {
    const [m] = await Promise.all([typeof src === 'string' ? loadMap(src) : src().then(unpack), Promise.all(['500 80px Archivo', 'italic 400 80px "Libre Caslon Text"'].map(f => Promise.race([document.fonts.load(f), new Promise(r => setTimeout(r, 4000))]).catch(() => {})))]);
    if (ticket !== loading) return;
    map = m;
  } catch (err) {
    if (ticket !== loading) return;
    console.error(err); document.body.classList.remove('loading');
    say(map ? 'That sheet did not load. Check your connection and pick it again.' : 'The map did not load. Check your connection and reload the page.');
    return;
  }
  terrain.setMap(map); letters.setMap(map); index.setMap();
  const [sx, sy, deg] = map.meta.start, a = deg * Math.PI / 180, s = Math.sin(a), c = Math.cos(a), run = calm ? 0 : 250;
  // Arrive along a lane already cut from the edge of the sheet.
  const reach = Math.min((sx - 0) / s, (map.n - sy) / c) - .5;
  car.place(sx - s * run, sy + c * run, deg);
  terrain.cut(sx - s * reach, sy + c * reach, car.x, car.y, 2.1);
  auto = calm ? null : { x: sx, y: sy, s, c }; if (first) input.used = false;
  last = [car.x, car.y];
  Object.assign(cam, { x: sx, y: sy });
  const m = map.meta;
  $('#title').textContent = m.title; $('#place').textContent = m.place;
  $('#sheets').textContent = m.custom ? '' : `USGS 7.5-minute sheets: ${m.sheets.join(', ')}. Elevation: USGS 3DEP via AWS Terrain Tiles.`;
  $('#osm').hidden = !m.custom; $('#interval').textContent = map.interval;
  document.title = `${m.title} · Topo Drive`;
  for (const b of document.querySelectorAll('[data-sheet]')) b.setAttribute('aria-pressed', b.dataset.sheet === m.id);
  $('#maps-open').classList.toggle('on', !!m.custom);
  history.replaceState(null, '', m.custom ? linkFor(m) : '#' + m.id);
  document.body.classList.remove('loading'); say('');
}
function say(t) { const e = $('#say'); e.textContent = t; e.hidden = !t; }

// ---------- controls ----------
function setView(v) { view = v; $('#view b').textContent = VIEWS[v].name; }
function setInk(k) {
  ink = k; const p = INKS[k], u = terrain.uniforms;
  // The sheet shader writes display colours directly, so skip three's linear conversion.
  const set = (c, h) => c.setStyle(h, THREE.LinearSRGBColorSpace);
  for (const key in p) if (key[0] === 'c' && u[key]) set(u[key].value, p[key]);
  u.uNeon.value = p.neon; set(letters.uniforms.uHalo.value, p.halo);
  p.letters.forEach((h, i) => set(letters.uniforms.uCol.value[i], h));
  renderer.setClearColor(new THREE.Color(p.cPaper), 1);
  document.body.dataset.ink = k; $('#ink b').textContent = k === 'survey' ? 'Survey' : 'Vaporwave'; store.set('topo-ink', k);
}
// ---------- garage ----------
const PAINTS = [['White', '#f4f5f6'], ['Silver', '#b9bdc2'], ['Gray', '#53575d'], ['Black', '#101114'], ['Red', '#9d1020'], ['Blue', '#1d4e9e'], ['Green', '#2f5d43'], ['Sand', '#b89a6a'], ['Pink', '#ff3fb4']];
const isHex = c => /^#[0-9a-f]{6}$/i.test(c || ''), colors = {};
for (const k in CARS) { const c = store.get('topo-paint-' + k); colors[k] = isHex(c) ? c : CARS[k].color; if (colors[k] !== CARS[k].color) car.paint(k, colors[k]); }
function setCar(k) {
  car.setKind(k); terrain.trim = CARS[k].trim; store.set('topo-car', k);
  $('#car b').textContent = CARS[k].name; showGarage();
}
function setPaint(hex) { const k = car.kind; colors[k] = hex.toLowerCase(); car.paint(k, hex); store.set('topo-paint-' + k, colors[k]); showGarage(); }
function showGarage() {
  for (const b of document.querySelectorAll('[data-car]')) b.setAttribute('aria-pressed', b.dataset.car === car.kind);
  for (const b of document.querySelectorAll('[data-paint]')) b.setAttribute('aria-pressed', b.dataset.paint === colors[car.kind]);
  $('#paint').value = colors[car.kind]; $('#paint-for').textContent = `${CARS[car.kind].name} color`;
}
function toggleGarage(open = $('#garage').hidden) { $('#garage').hidden = !open; $('#car').setAttribute('aria-expanded', open); }
for (const k in CARS) { const b = document.createElement('button'); b.type = 'button'; b.dataset.car = k; b.textContent = CARS[k].name; b.onclick = e => { setCar(k); if (e.detail) b.blur(); }; $('#cars').append(b); }
for (const [name, hex] of PAINTS) { const b = document.createElement('button'); b.type = 'button'; b.dataset.paint = hex; b.title = name; b.setAttribute('aria-label', name); b.style.background = hex; b.onclick = e => { setPaint(hex); if (e.detail) b.blur(); }; $('#paints').append(b); }
$('#paint').addEventListener('input', e => setPaint(e.target.value));
$('#paint').addEventListener('change', e => e.target.blur());
$('#garage-close').addEventListener('click', () => { toggleGarage(false); $('#car').focus({ preventScroll: true }); $('#car').blur(); });

function restore() { if (!map) return; terrain.heal(); letters.reset(); last = [car.x, car.y]; index.clear(); }
function key(code) {
  if (code === 'KeyG') toggleGarage();
  else if (code === 'Escape') toggleGarage(false);
  else if (code === 'KeyV') setView((view + 1) % VIEWS.length);
  else if (code === 'KeyR') restore();
  else if (code === 'KeyC') setInk(ink === 'survey' ? 'vapor' : 'survey');
  else if (code === 'KeyM' && map) nextSheet();
}
async function nextSheet() {
  const mine = await saved.list().catch(() => []), ids = [...SHEETS, ...mine.map(m => m.id)], id = ids[(ids.indexOf(map.meta.id) + 1) % ids.length];
  openSheet(SHEETS.includes(id) ? id : () => saved.load(id));
}
const maps = new Maps({ openPack: pack => openSheet(async () => pack), current: () => map?.meta.id, store: saved });
const on = (sel, code) => $(sel).addEventListener('click', e => { key(code); if (e.detail) e.currentTarget.blur(); });
on('#car', 'KeyG'); on('#view', 'KeyV'); on('#restore', 'KeyR'); on('#ink', 'KeyC');
for (const b of document.querySelectorAll('[data-sheet]')) b.addEventListener('click', e => { openSheet(b.dataset.sheet); if (e.detail) b.blur(); });
canvas.addEventListener('wheel', e => { e.preventDefault(); zoom = Math.max(.55, Math.min(2.1, zoom * Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * .0025))); }, { passive: false });

// ---------- collar ----------
const strip = $('#strip'), sg = strip.getContext('2d');
function drawStrip() {
  const w = strip.clientWidth, h = strip.clientHeight, css = getComputedStyle(document.body), r = dpr;
  if (strip.width !== Math.round(w * r)) { strip.width = Math.round(w * r); strip.height = Math.round(h * r); }
  sg.setTransform(r, 0, 0, r, 0, 0); sg.clearRect(0, 0, w, h); sg.textAlign = 'center'; sg.textBaseline = 'middle';
  const flat = cam.pitch > 88;
  if (flat) {
    const k = H / cam.size, yb = cam.y + cam.size / 2, X = x => (x - cam.x) * k + W / 2, u = map.utm;
    const [E0] = u.fwd(cam.x - W / 2 / k, yb), [E1] = u.fwd(cam.x + W / 2 / k, yb);
    sg.font = '500 13px Archivo, sans-serif'; sg.fillStyle = css.getPropertyValue('--grid');
    for (let E = Math.ceil(E0); E <= E1; E++) {
      const x = ((E - u.e0) - u.ey * yb) / u.ex; if (x < 0 || x > map.n) continue;
      const m = ((map.meta.west + (map.meta.east - map.meta.west) * x / map.n) * 60 % 1 + 1) % 1 * map.n / (map.meta.east - map.meta.west) / 60 * k;
      if (Math.min(m, map.n / (map.meta.east - map.meta.west) / 60 * k - m) < 24) continue;      // minute figure goes here
      sg.fillText(String(E % 100).padStart(2, '0'), X(x), h / 2 + 1);
    }
    sg.font = '700 13px "Libre Caslon Text", serif'; sg.fillStyle = css.getPropertyValue('--ink');
    const { west, east } = map.meta, step = 1 / 60;
    for (let L = Math.ceil(west / step); L * step < east; L++) {
      const x = X((L * step - west) / (east - west) * map.n); if (x < 16 || x > W - 16) continue;
      sg.fillRect(x - .5, 0, 1, 4); sg.fillText(`${Math.abs(L) % 60}′`, x, h / 2 + 2);
    }
  } else {
    // Off the vertical the grid no longer meets the margin, so show bearings instead.
    const c = THREE.MathUtils.radToDeg(cam.yaw), fov = 2 * Math.atan(Math.tan(camera.fov * Math.PI / 360) * W / H) * 180 / Math.PI, k = W / fov;
    sg.fillStyle = css.getPropertyValue('--ink');
    for (let a = Math.ceil((c - fov / 2) / 5) * 5; a < c + fov / 2; a += 5) {
      const x = W / 2 + (a - c) * k, b = ((a % 360) + 360) % 360, card = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[b];
      sg.fillRect(x - .5, 0, 1, card ? 6 : 4); sg.font = card ? '700 13px "Libre Caslon Text", serif' : '500 12px Archivo, sans-serif';
      if (card || a % 10 === 0) sg.fillText(card || b + '°', x, h / 2 + 2);
    }
  }
}
function drawScale() {
  const pxPerM = H / cam.size / map.meta.mpu, nice = [100, 200, 250, 500, 1000, 2000, 3000, 5000];
  const bar = (sel, unit, name) => {
    const el = $(sel), d = nice.filter(v => v / 1000 * unit * pxPerM < 150).pop() || 100, w = d / 1000 * unit * pxPerM;
    el.style.width = w + 'px'; el.nextElementSibling.textContent = `${d / 1000} ${name}`;
  };
  bar('#bar-km', 1000, 'km'); bar('#bar-mi', 1609.34, 'mi');
  $('#ratio').textContent = '1:' + (Math.round(96 / .0254 / pxPerM / 500) * 500).toLocaleString('en-US').replace(',', ' ');
}
const index = {
  c: $('#index'), s: 128,
  setMap() {
    const g = this.g = this.c.getContext('2d'), s = this.s, img = g.createImageData(s, s), { n, e, base, max } = map, k = n / s;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = y * k * n + x * k, h = (e[i] - base) / (max - base), d = e[Math.min(n * n - 1, i + 6 * n + 6)] - e[i], v = 168 + h * 40 + d * 14, o = (y * s + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.max(70, Math.min(250, v)); img.data[o + 3] = 255;
    }
    this.img = img; this.frame = 0;
  },
  clear() { this.frame = 0; },
  draw() {
    if (this.frame++ % 6) return;
    const { g, s } = this, out = this.out ||= g.createImageData(s, s), f = terrain.flat, src = this.img.data, col = ink === 'survey' ? [92, 158, 92] : [255, 63, 180];
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const o = (y * s + x) * 4, hit = f[(y * 4 + 2) * 512 + x * 4 + 2];
      for (let c = 0; c < 3; c++) out.data[o + c] = hit ? col[c] : src[o + c]; out.data[o + 3] = 255;
    }
    g.putImageData(out, 0, 0); g.save(); g.translate(car.x / map.n * s, car.y / map.n * s); g.rotate(car.heading);
    g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -8); g.lineTo(6, 7); g.lineTo(0, 4); g.lineTo(-6, 7); g.closePath(); g.stroke(); g.fill(); g.restore();
  },
};
const put = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
function readouts() {
  const [la, lo] = toLatLon(map.meta, car.x, car.y), dms = (v, p, q) => { const a = Math.round(Math.abs(v) * 3600); return `${a / 3600 | 0}°${String((a / 60 | 0) % 60).padStart(2, '0')}′${String(a % 60).padStart(2, '0')}″${v < 0 ? q : p}`; };
  put('#pos', `${dms(la, 'N', 'S')} ${dms(lo, 'E', 'W')}`);
  put('#elev', `${Math.round(terrain.elevation(car.x, car.y)).toLocaleString('en-US')} ft`);
  put('#graded', `${(terrain.flatCount / terrain.flat.length * 100).toFixed(1)}%`);
  put('#moved', `${(terrain.volume / 1e9).toFixed(1)} km³`);
}

// ---------- frame ----------
function resize() {
  W = canvas.clientWidth; H = canvas.clientHeight;
  renderer.setPixelRatio(dpr); renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix(); terrain.uniforms.uDpr.value = dpr;
}
addEventListener('resize', resize);
const f3 = new THREE.Vector3(), tgt = new THREE.Vector3();
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
function moveCamera(dt) {
  const v = VIEWS[view], ease = r => calm ? 1 : 1 - Math.exp(-dt * r);
  cam.pitch += (v.pitch - cam.pitch) * ease(4); if (Math.abs(cam.pitch - v.pitch) < .05) cam.pitch = v.pitch;
  cam.relief += (v.relief - cam.relief) * ease(4); if (cam.relief < .002) cam.relief = 0;
  cam.yaw += wrap((v.follow ? car.heading : 0) - cam.yaw) * (1 - Math.exp(-dt * 3));
  const size = Math.max(v.size, 245 / camera.aspect * (v.follow ? .8 : 1)) * zoom; cam.size += (size - cam.size) * ease(5);
  // Lead the car a little, and stop at the margins so the sheet fills the window.
  const lead = v.follow ? .1 : .34; let x = car.x + car.vx * lead, y = car.y + car.vy * lead;
  if (auto) { x = auto.x; y = auto.y; }
  if (!v.follow) {
    const m = 34, hw = Math.min(cam.size * camera.aspect / 2, map.n / 2 + m), hh = Math.min(cam.size / 2, map.n / 2 + m);
    x = Math.max(hw - m, Math.min(map.n - hw + m, x)); y = Math.max(hh - m, Math.min(map.n - hh + m, y));
  }
  const k = 1 - Math.exp(-dt * (v.follow ? 9 : 3.2)); cam.x += (x - cam.x) * k; cam.y += (y - cam.y) * k;
  const p = cam.pitch * Math.PI / 180, d = cam.size / 2 / Math.tan(camera.fov * Math.PI / 360);
  f3.set(Math.sin(cam.yaw), 0, -Math.cos(cam.yaw)); tgt.set(cam.x, 0, cam.y);
  camera.position.copy(tgt).addScaledVector(f3, -Math.cos(p) * d); camera.position.y = Math.sin(p) * d;
  camera.up.copy(f3).multiplyScalar(Math.sin(p)); camera.up.y = Math.cos(p); camera.lookAt(tgt);
  terrain.ground.uRelief.value = cam.relief;
}
const slow = { t: 0, n: 0 };
function adapt(raw) {
  if (raw > .25) return;                       // tab switch, not a slow frame
  slow.t += raw; if (++slow.n < 50) return;
  if (slow.t / slow.n > .027 && dpr > .8) { dpr = Math.max(.75, dpr * .8); resize(); }
  slow.t = slow.n = 0;
}
let then = performance.now(), time = 0, driven = 0;
const STEP = 1 / 120;
function drive(dt) {
  let inp = input.read(car, cam.yaw);
  if (auto) {
    const left = (auto.x - car.x) * auto.s - (auto.y - car.y) * auto.c;
    if (input.used || left < 34) auto = null; else inp = { throttle: Math.min(1, left / 90), steer: 0, hand: false, boost: false };
  }
  for (let t = dt; t > 1e-5; t -= STEP) {
    const h = Math.min(STEP, t); car.step(h, inp, terrain);
    if (Math.hypot(car.x - last[0], car.y - last[1]) > 5) { terrain.cut(last[0], last[1], car.x, car.y); last = [car.x, car.y]; }
  }
  if (input.used && Math.abs(car.speed) > 30) driven += dt;
  if (driven > 5) $('#hint').classList.add('gone');
}
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - then) / 1000; then = now;
  if (!map) return;
  const dt = Math.min(raw, .05); time += dt; adapt(raw); tick(dt);
}
function tick(dt) {
  if (!document.body.classList.contains('loading') && !maps.box.open) drive(dt);
  terrain.update(dt, car.body()); letters.update(dt, car); car.pose(dt, time); moveCamera(dt);
  renderer.render(scene, camera);
  drawStrip(); drawScale(); index.draw(); readouts();
}

setInk(INKS[store.get('topo-ink')] ? store.get('topo-ink') : 'survey'); setView(0); setCar(CARS[store.get('topo-car')] ? store.get('topo-car') : '4x4'); resize();
// A shared link opens the saved copy, or builds and saves the map if this browser does not have it yet.
const fromLink = l => async () => await saved.load(l.id).catch(() => null) || (await maps.make(l, say)).pack;
function firstSheet() {
  const asked = location.hash.slice(1), link = readLink(location.hash);
  return openSheet(SHEETS.includes(asked) ? asked : link ? fromLink(link) : 'teton', true).then(() => { if (!map) return openSheet('teton', true); });
}
firstSheet().then(() => requestAnimationFrame(frame));
window.topo = { tick, car, terrain, letters, cam, input, setView, setInk, setCar, setPaint, restore, openSheet, maps, get map() { return map; }, get dpr() { return dpr; } };
