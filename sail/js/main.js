import * as THREE from 'three';
import { loadMap, unpack } from '../../topo/js/data.js';
import { Maps, linkFor, readLink } from '../../topo/js/maps.js';
import { openStore } from '../../topo/js/store.js';
import { Input } from '../../topo/js/input.js';
import { buildChart } from './chart.js';
import { Water } from './water.js';
import { Letters } from './letters.js';
import { Boat, NO_GO } from './boat.js';
import { Marks } from './marks.js';

const $ = s => document.querySelector(s), RAD = Math.PI / 180, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const CHARTS = ['goldengate', 'acadia', 'vineyard', 'sanjuan'];
const VIEWS = [{ name: 'Chart', pitch: 90, relief: 0, size: 300 }, { name: 'Bird', pitch: 46, relief: 1, size: 290 }, { name: 'Astern', pitch: 24, relief: 1, size: 165, follow: true }];
const INKS = {
  paper: { name: 'Paper', cLand: '#f3dfae', cHigh: '#e6c98a', cShoal: '#9fcfe6', cShallow: '#bfe0ef', cMid: '#dceff5', cDeep: '#fbfcf8', cLine: '#7fa9bd', cIndex: '#4f8099', cCoast: '#1d2426', cContour: '#b58e4f', cRoad: '#a5783f', cGrid: '#5b6a70', cRose: '#b0307c', cPaper: '#fbf9f1', cInk: '#1d2426', cCrest: '#ffffff', cTrough: '#5fa6c6', letters: ['#2a2317', '#1f4f6b', '#2c3a42'], halo: ['#f3dfae', '#eaf5f8'], track: '#b0307c', wind: '#2c6a88' },
  night: { name: 'Night', cLand: '#3a3526', cHigh: '#564c33', cShoal: '#27607a', cShallow: '#1d4a62', cMid: '#15364b', cDeep: '#0c2233', cLine: '#2f6a86', cIndex: '#58a0bd', cCoast: '#e6d7a6', cContour: '#7a6a42', cRoad: '#94804e', cGrid: '#3f6577', cRose: '#d76aa8', cPaper: '#101b24', cInk: '#d9e4e8', cCrest: '#a5dcee', cTrough: '#06131e', letters: ['#efe2b8', '#8fd0e8', '#b9d3dd'], halo: ['#3a3526', '#0f2a3d'], track: '#ff8fc6', wind: '#8fd0e8' },
  vapor: { name: 'Vaporwave', cLand: '#ffb38a', cHigh: '#ff7fb8', cShoal: '#8a5cff', cShallow: '#6a3fd0', cMid: '#45228f', cDeep: '#2a0f56', cLine: '#d83aa6', cIndex: '#ff6ac6', cCoast: '#ffe6f7', cContour: '#e0508f', cRoad: '#a52a7a', cGrid: '#7d5cff', cRose: '#29d9f2', cPaper: '#ffe9f8', cInk: '#2a0f3d', cCrest: '#7df0ff', cTrough: '#14052e', letters: ['#4a1145', '#8ff0ff', '#ffc2ea'], halo: ['#ffb38a', '#2f1260'], track: '#29d9f2', wind: '#ffd6f2' },
};
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, coarse = matchMedia('(pointer: coarse)').matches;
const mem = { get: k => { try { return localStorage.getItem('sail-' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('sail-' + k, v); } catch { /* private mode */ } } };

const canvas = $('#gl'); let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' }); } catch { /* handled below */ }
if (!renderer || !renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) { say('This chart needs WebGL 2. Try a current browser with hardware acceleration turned on.'); throw new Error('WebGL 2 with float targets unavailable'); }
renderer.autoClear = false;
const sheet = new THREE.Scene(), things = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1, 10, 6000);
const water = new Water(renderer, { lowEnd: coarse }), letters = new Letters(water), boat = new Boat(), marks = new Marks(water);
sheet.add(water.mesh, letters.mesh);
const sun = new THREE.DirectionalLight(0xffffff, 1.9); sun.position.set(-1, 2.2, -1); things.add(sun, new THREE.HemisphereLight(0xffffff, 0x9fb7c0, 1.35), boat.root, marks.group);
// Shadows: everything drawn again, flattened onto the water along the light. The stencil keeps overlaps from doubling.
const shade = new THREE.MeshBasicMaterial({ color: '#0d2a3a', transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
const flatten = new THREE.Matrix4().set(1, .42, 0, 0, 0, 0, 0, .7, 0, .42, 1, 0, 0, 0, 0, 1), upright = new THREE.Matrix4(); things.matrixAutoUpdate = false;

// The course sailed, plotted as a dashed line.
const DASH = 2600, track = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: .75, depthWrite: false }), DASH);
track.frustumCulled = false; track.renderOrder = 2; track.count = 0; sheet.add(track);
// Wind: faint streaks blowing across the view.
const GUSTS = 70, gustG = new THREE.BufferGeometry(), gusts = Array.from({ length: GUSTS }, () => ({ x: 0, y: 0, t: 9, life: 0, l: 0 }));
gustG.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GUSTS * 6), 3)); gustG.setAttribute('color', new THREE.BufferAttribute(new Float32Array(GUSTS * 8), 4));
const gustLines = new THREE.LineSegments(gustG, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })); gustLines.frustumCulled = false; gustLines.renderOrder = 3; sheet.add(gustLines);

const input = new Input(canvas, $('#stick'), document.querySelectorAll('[data-pad]'), key), saved = openStore('sail-chart');
let map = null, view = 0, ink = 'paper', zoom = 1, loading = 0, auto = 0, logged = 0, plotted = null, base = 235, irons = 0, sailed = 0, note = 0;
const cam = { x: 0, y: 0, pitch: 90, yaw: 0, relief: 0, size: 300 }, colors = { hull: '#f6f4ee', kite: '#d8432f' };
let W = 1, H = 1, dpr = Math.min(devicePixelRatio || 1, 2);

// ---------- charts ----------
async function openChart(src, first) {
  const ticket = ++loading; document.body.classList.add('loading'); say('Unrolling the chart…');
  try {
    const [m] = await Promise.all([typeof src === 'string' ? loadMap(src) : src().then(unpack), Promise.all(['500 80px "Barlow Semi Condensed"', 'italic 500 80px Spectral', '500 80px Spectral'].map(f => Promise.race([document.fonts.load(f), new Promise(r => setTimeout(r, 4000))]).catch(() => {})))]);
    if (ticket !== loading) return; map = m;
  } catch (err) {
    if (ticket !== loading) return; console.error(err); document.body.classList.remove('loading');
    say(map ? '' : 'The chart did not load. Check your connection and reload the page.'); if (map) toast(err.advice || 'That chart did not load. Check your connection and pick it again.', 6); return;
  }
  const m = map.meta; water.setMap(map); letters.setMap(map); marks.setMap(map); setWind(m.wind);
  // Set off across the wind, on whichever side has more sea room.
  const [x, y] = water.start, room = deg => { let r = 0; while (r < 400 && water.dist(x + Math.sin(deg * RAD) * r, y - Math.cos(deg * RAD) * r) > 14) r += 6; return r; };
  const deg = [80, -80, 105, -105, 130, -130].map(a => m.wind + a).map(a => [room(a), a]).sort((p, q) => q[0] - p[0])[0][1];
  boat.place(x, y, deg); water.last = null; track.count = 0; plotted = [x, y]; logged = 0; irons = 0; Object.assign(cam, { x, y }); auto = calm ? 0 : 7; if (first) input.used = false;
  $('#title').textContent = m.title; $('#place').textContent = m.place; document.title = `${m.title} · Under Sail`;
  $('#credit').textContent = m.custom ? 'Depths: Terrain Tiles (coarse offshore).' : 'Depths and heights: NOAA NCEI.';
  for (const b of document.querySelectorAll('[data-chart]')) b.setAttribute('aria-pressed', b.dataset.chart === m.id);
  $('#maps-open').classList.toggle('on', !!m.custom); history.replaceState(null, '', m.custom ? linkFor(m) : '#' + m.id);
  document.body.classList.remove('loading'); say('');
}
function say(t) { const e = $('#say'); e.textContent = t; e.hidden = !t; }
function toast(t, s = 3.5) { const e = $('#toast'); if (e.textContent !== t) e.textContent = t; e.classList.add('on'); note = s; }

// ---------- controls ----------
function setView(v) { view = v; $('#view b').textContent = VIEWS[v].name; }
function setWind(d) { base = (d % 360 + 360) % 360; }
function setInk(k) {
  ink = k; const p = INKS[k], raw = (c, h) => c.setStyle(h, THREE.LinearSRGBColorSpace);
  for (const n in p) if (n[0] === 'c' && water.uniforms[n]) raw(water.uniforms[n].value, p[n]);
  p.letters.forEach((h, i) => raw(letters.uniforms.uCol.value[i], h)); raw(letters.uniforms.uHalo.value, p.halo[0]); raw(letters.uniforms.uHaloSea.value, p.halo[1]);
  track.material.color.set(p.track); shade.opacity = k === 'paper' ? .2 : .4; renderer.setClearColor(new THREE.Color(p.cPaper), 1);
  document.body.dataset.ink = k; $('#ink b').textContent = p.name; mem.set('ink', k);
}
function reset() { if (!map) return; water.clear(); letters.reset(); track.count = 0; plotted = [boat.x, boat.y]; }
async function nextChart() { const ids = [...CHARTS, ...(await saved.list().catch(() => [])).map(m => m.id)], id = ids[(ids.indexOf(map.meta.id) + 1) % ids.length]; openChart(CHARTS.includes(id) ? id : () => saved.load(id)); }
function key(code) {
  if (code === 'KeyV') setView((view + 1) % VIEWS.length);
  else if (code === 'KeyC') { const k = Object.keys(INKS); setInk(k[(k.indexOf(ink) + 1) % k.length]); }
  else if (code === 'KeyR') reset();
  else if (code === 'KeyQ') setWind(base - 15); else if (code === 'KeyE') setWind(base + 15);
  else if (code === 'KeyG') paints(); else if (code === 'Escape') paints(false);
  else if (code === 'KeyM' && map) nextChart();
}
const maps = new Maps({ openPack: pack => openChart(async () => pack), current: () => map?.meta.id, store: saved, build: buildChart, noun: 'chart', missing: 'The coastline, buoys and names did not load, so this chart has depths and contours only.', at: { lat: 41.38, lon: 2.19 } });
const on = (sel, code) => $(sel).addEventListener('click', e => { key(code); if (e.detail) e.currentTarget.blur(); });
on('#view', 'KeyV'); on('#ink', 'KeyC'); on('#reset', 'KeyR'); on('#boat', 'KeyG');
for (const b of document.querySelectorAll('[data-chart]')) b.addEventListener('click', e => { openChart(b.dataset.chart); if (e.detail) b.blur(); });
canvas.addEventListener('wheel', e => { e.preventDefault(); zoom = Math.max(.5, Math.min(2.4, zoom * Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * .0025))); }, { passive: false });
function paints(open = $('#paints').hidden) { $('#paints').hidden = !open; $('#boat').setAttribute('aria-expanded', open); }
$('#paints-close').addEventListener('click', () => paints(false));
for (const part of ['hull', 'kite']) {
  const el = $('#c-' + part), old = mem.get(part), set = h => { colors[part] = h; boat[part + 'Mat'].color.set(h); el.value = h; mem.set(part, h); for (const b of $('#s-' + part).children) b.setAttribute('aria-pressed', b.dataset.c === h); };
  for (const [name, c] of [['White', '#f6f4ee'], ['Navy', '#1b3558'], ['Red', '#d8432f'], ['Teal', '#1f8c8c'], ['Yellow', '#efb92e'], ['Pink', '#ff3fb4']]) { const b = Object.assign(document.createElement('button'), { type: 'button', title: name, ariaLabel: name }); b.dataset.c = c; b.style.background = c; b.onclick = e => { set(c); if (e.detail) b.blur(); }; $('#s-' + part).append(b); }
  el.addEventListener('input', () => set(el.value)); el.addEventListener('change', () => el.blur()); set(/^#[0-9a-f]{6}$/.test(old || '') ? old : colors[part]);
}

// ---------- instruments ----------
const dial = $('#dial');
{ // ticks and the no-sail sector
  const t = $('#ticks'); let d = ''; for (let a = 0; a < 360; a += 10) { const s = Math.sin(a * RAD), c = -Math.cos(a * RAD), r = a % 30 ? 44 : 41; d += `M${s * 47} ${c * 47}L${s * r} ${c * r}`; } t.setAttribute('d', d);
  const a = NO_GO * RAD; $('#nogo').setAttribute('d', `M0 0L${-Math.sin(a) * 39} ${-Math.cos(a) * 39}A39 39 0 0 1 ${Math.sin(a) * 39} ${-Math.cos(a) * 39}Z`);
  let held = false; const turn = e => { const r = dial.getBoundingClientRect(); setWind(Math.atan2(e.clientX - r.left - r.width / 2, -(e.clientY - r.top - r.height / 2)) / RAD + cam.yaw / RAD); };
  dial.addEventListener('pointerdown', e => { held = true; dial.setPointerCapture(e.pointerId); turn(e); }); dial.addEventListener('pointermove', e => held && turn(e)); for (const t of ['pointerup', 'pointercancel']) dial.addEventListener(t, () => { held = false; });
}
const put = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
function instruments() {
  const y = cam.yaw / RAD; $('#card').setAttribute('transform', `rotate(${-y})`); $('#windg').setAttribute('transform', `rotate(${boat.wind - y})`); $('#hullg').setAttribute('transform', `rotate(${boat.heading / RAD - y})`);
  put('#knots', (Math.abs(boat.speed) / 8).toFixed(1)); put('#depth', `${Math.round(water.depth(boat.x, boat.y))} ft`); put('#logged', `${(logged * map.meta.mpu / 1852).toFixed(1)} nm`); put('#rounded', `${marks.done} of ${marks.list.length}`);
  const px = H / cam.size / map.meta.mpu * 1852, nm = [.1, .25, .5, 1, 2].filter(v => v * px < 130).pop() || .1; $('#bar').style.width = nm * px + 'px'; put('#bar-t', `${nm} nautical mile${nm === 1 ? '' : 's'}`);
}
// The zebra border: tenths of a minute round the window, as on a printed chart.
const rim = $('#rim'), rg = rim.getContext('2d');
function drawRim() {
  const r = dpr, B = 22, css = getComputedStyle(document.body), inkC = css.getPropertyValue('--ink'), paper = css.getPropertyValue('--paper');
  if (rim.width !== Math.round(W * r) || rim.height !== Math.round(H * r)) { rim.width = Math.round(W * r); rim.height = Math.round(H * r); }
  rg.setTransform(r, 0, 0, r, 0, 0); rg.clearRect(0, 0, W, H); rg.fillStyle = paper; rg.beginPath(); rg.rect(0, 0, W, H); rg.rect(B, B, W - 2 * B, H - 2 * B); rg.fill('evenodd');
  rg.strokeStyle = rg.fillStyle = inkC; rg.lineWidth = 1; rg.strokeRect(B - .5, B - .5, W - 2 * B + 1, H - 2 * B + 1); rg.strokeRect(B - 5.5, B - 5.5, W - 2 * B + 11, H - 2 * B + 11); rg.font = '500 11px "Barlow Semi Condensed", sans-serif'; rg.textAlign = 'center'; rg.textBaseline = 'middle';
  if (cam.pitch > 88) {
    const k = H / cam.size, m = map.meta, side = (lo, perUnit, origin, len, draw) => {
      const a = lo + perUnit * (origin - len / 2 / k), b = lo + perUnit * (origin + len / 2 / k), pos = v => ((v - lo) / perUnit - origin) * k + len / 2, s = Math.min(a, b), e = Math.max(a, b), step = Math.abs(k / perUnit) > 340 ? .1 : .2;
      for (let i = Math.floor(s / step); i * step < e; i++) { const p = pos(i * step), q = pos((i + 1) * step); draw(Math.min(p, q), Math.abs(q - p), i & 1, null); }
      for (let i = Math.ceil(s); i <= e; i++) draw(pos(i), 0, 0, `${((Math.abs(i) % 60) + 60) % 60}′`);
    }, cl = (p, w, L) => [Math.max(B, p), Math.min(L - B, p + w) - Math.max(B, p)];
    side(m.west * 60, (m.east - m.west) * 60 / map.n, cam.x, W, (p, w, odd, t) => { if (t) { if (p > B + 14 && p < W - B - 14) { rg.fillText(t, p, 9); rg.fillText(t, p, H - 8); } return; } const [a, l] = cl(p, w, W); if (odd && l > 0) { rg.fillRect(a, B - 5, l, 4); rg.fillRect(a, H - B + 1, l, 4); } });
    side(m.north * 60, (m.south - m.north) * 60 / map.n, cam.y, H, (p, w, odd, t) => { if (t) { if (p > B + 14 && p < H - B - 14) for (const [x, a] of [[8.5, -1], [W - 8.5, 1]]) { rg.save(); rg.translate(x, p); rg.rotate(a * Math.PI / 2); rg.fillText(t, 0, 0); rg.restore(); } return; } const [a, l] = cl(p, w, H); if (odd && l > 0) { rg.fillRect(B - 5, a, 4, l); rg.fillRect(W - B + 1, a, 4, l); } });
  } else {
    const c = cam.yaw / RAD, fov = 2 * Math.atan(Math.tan(camera.fov * RAD / 2) * W / H) / RAD, k = W / fov;
    for (let a = Math.ceil((c - fov / 2) / 5) * 5; a < c + fov / 2; a += 5) { const x = W / 2 + (a - c) * k, b = ((a % 360) + 360) % 360; if (x < B + 14 || x > W - B - 14) continue; rg.fillRect(x - .5, B - 5, 1, 4); if (a % 10 === 0 || b % 45 === 0) rg.fillText({ 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[b] || `${b}°`, x, 9); }
  }
}

// ---------- frame ----------
function resize() { W = canvas.clientWidth; H = canvas.clientHeight; renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix(); water.uniforms.uDpr.value = dpr; }
addEventListener('resize', resize);
const f3 = new THREE.Vector3(), tgt = new THREE.Vector3(), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), S3 = new THREE.Vector3(4.4, 1, .75), P3 = new THREE.Vector3();
function moveCamera(dt) {
  const v = VIEWS[view], ease = r => calm ? 1 : 1 - Math.exp(-dt * r);
  cam.pitch += (v.pitch - cam.pitch) * ease(4); if (Math.abs(cam.pitch - v.pitch) < .05) cam.pitch = v.pitch;
  cam.relief += (v.relief - cam.relief) * ease(4); if (cam.relief < .002) cam.relief = 0;
  cam.yaw += wrap((v.follow ? boat.heading : 0) - cam.yaw) * (1 - Math.exp(-dt * 2.2));
  cam.size += (Math.max(v.size, 200 / camera.aspect * (v.follow ? .7 : 1)) * zoom - cam.size) * ease(5);
  const lead = v.follow ? .15 : .6; let x = boat.x + boat.vx * lead, y = boat.y + boat.vy * lead;
  if (!v.follow) { const m = 30, hw = Math.min(cam.size * camera.aspect / 2, map.n / 2 + m), hh = Math.min(cam.size / 2, map.n / 2 + m); x = Math.max(hw - m, Math.min(map.n - hw + m, x)); y = Math.max(hh - m, Math.min(map.n - hh + m, y)); }
  const k = 1 - Math.exp(-dt * (v.follow ? 7 : 2.4)); cam.x += (x - cam.x) * k; cam.y += (y - cam.y) * k;
  const p = cam.pitch * RAD, d = cam.size / 2 / Math.tan(camera.fov * RAD / 2), h = v.follow ? 12 * cam.relief : 0;
  f3.set(Math.sin(cam.yaw), 0, -Math.cos(cam.yaw)); tgt.set(cam.x, h, cam.y); camera.position.copy(tgt).addScaledVector(f3, -Math.cos(p) * d); camera.position.y += Math.sin(p) * d;
  // Keep the lens out of hillsides.
  const n = map.n, cx = camera.position.x | 0, cy = camera.position.z | 0; if (cx >= 0 && cy >= 0 && cx < n && cy < n) camera.position.y = Math.max(camera.position.y, map.e[cy * n + cx] * water.ground.uLandK.value * cam.relief + 16);
  camera.up.copy(f3).multiplyScalar(Math.sin(p)); camera.up.y = Math.cos(p); camera.lookAt(tgt); water.ground.uRelief.value = cam.relief;
}
function blow(dt) {
  const a = (boat.wind + 180) * RAD, dx = Math.sin(a), dy = -Math.cos(a), P = gustG.attributes.position.array, C = gustG.attributes.color.array, col = new THREE.Color(INKS[ink].wind), R = cam.size * Math.max(1, camera.aspect) * .6;
  gusts.forEach((g, i) => {
    g.t += dt; if (g.t > g.life) { g.x = cam.x + (Math.random() - .5) * 2 * R; g.y = cam.y + (Math.random() - .5) * 2 * R; g.t = 0; g.life = 1.2 + Math.random() * 2; g.l = 7 + Math.random() * 16; }
    g.x += dx * 46 * dt; g.y += dy * 46 * dt; P.set([g.x, 3, g.y, g.x - dx * g.l, 3, g.y - dy * g.l], i * 6);
    const al = calm ? .25 : Math.sin(Math.PI * Math.min(1, g.t / g.life)) * .5; C.set([col.r, col.g, col.b, al, col.r, col.g, col.b, 0], i * 8);
  });
  gustG.attributes.position.needsUpdate = gustG.attributes.color.needsUpdate = true;
}
const STEP = 1 / 120; let then = performance.now(), time = 0; const slow = { t: 0, n: 0 };
function sail(dt) {
  let inp = input.read(boat, cam.yaw); if (input.used) auto = 0;
  if (auto > 0) { auto -= dt; const s = Math.sin(boat.heading), c = Math.cos(boat.heading); if (water.dist(boat.x + s * 70, boat.y - c * 70) < 16) auto = 0; else inp = { throttle: 1, steer: 0, hand: false, boost: false }; }
  boat.wind = base + Math.sin(time * .13) * 6; const x = boat.x, y = boat.y;
  for (let t = dt; t > 1e-5; t -= STEP) boat.step(Math.min(STEP, t), inp, water);
  logged += Math.hypot(boat.x - x, boat.y - y);
  const dx = boat.x - plotted[0], dy = boat.y - plotted[1];
  if (Math.hypot(dx, dy) > 8.5) { const i = track.userData.i = track.count ? (track.userData.i + 1) % DASH : 0, a = Math.atan2(-dy, dx), s = Math.sin(boat.heading), c = Math.cos(boat.heading); track.setMatrixAt(i, M4.compose(P3.set(boat.x - s * 16, .6, boat.y + c * 16), Q.setFromAxisAngle(UP, a), S3)); track.count = Math.max(track.count, i + 1); track.instanceMatrix.needsUpdate = true; plotted = [boat.x, boat.y]; }
  // Coaching, only when it is needed.
  irons = inp.throttle > 0 && boat.off < NO_GO && Math.abs(inp.steer) < .3 ? irons + dt : 0;
  if (boat.aground) toast('Aground. Steer away from the shore, or hold S to back off.', 1.5);
  else if (irons > 1.2) toast('Too close to the wind. Turn away from the arrow until the sails fill, then zigzag upwind.', 1.5);
  else if (inp.boost && boat.off < 85) toast('The spinnaker only works with the wind behind you.', 1.5);
  const hit = marks.update(dt, boat, time, cam.relief, water.ground.uLandK.value); if (hit) toast(marks.done === marks.list.length ? `${hit.t} rounded. That is every mark on this chart.` : `${hit.t} rounded.`);
  if (input.used && Math.abs(boat.speed) > 15) sailed += dt; if (sailed > 6) $('#hint').classList.add('gone');
  note -= dt; if (note < 0) $('#toast').classList.remove('on');
}
function advance(dt) {
  if (!document.body.classList.contains('loading') && !maps.box.open) sail(dt);
  water.update(dt, boat, time); letters.update(dt, boat); boat.pose(dt, time, cam.relief); moveCamera(dt); blow(dt);
}
function draw() {
  renderer.clear(); renderer.render(sheet, camera);
  things.matrix.copy(flatten); things.matrixWorldNeedsUpdate = true; things.overrideMaterial = shade; renderer.render(things, camera);
  things.matrix.copy(upright); things.matrixWorldNeedsUpdate = true; things.overrideMaterial = null; renderer.render(things, camera);
  drawRim(); instruments();
}
function frame(now) {
  requestAnimationFrame(frame); const raw = (now - then) / 1000; then = now; if (!map) return; const dt = Math.min(raw, .05); time += dt;
  if (raw < .25) { slow.t += raw; if (++slow.n >= 50) { if (slow.t / slow.n > .027 && dpr > .8) { dpr = Math.max(.75, dpr * .8); resize(); } slow.t = slow.n = 0; } }
  advance(dt); draw();
}
setInk(INKS[mem.get('ink')] ? mem.get('ink') : 'paper'); setView(0); resize();
const asked = location.hash.slice(1), link = readLink(location.hash);
openChart(CHARTS.includes(asked) ? asked : link ? async () => await saved.load(link.id).catch(() => null) || (await maps.make(link, say)).pack : 'goldengate', true).then(() => map || openChart('goldengate', true)).then(() => requestAnimationFrame(frame));
window.sail = { boat, water, letters, marks, cam, input, maps, setView, setInk, setWind, openChart, draw, tick: dt => { time += dt; advance(dt); }, get map() { return map; } };
