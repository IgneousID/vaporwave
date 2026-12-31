// Chart lettering, afloat. Names and soundings are single characters that ride the waves, get shoved by the
// hull, and drift back to where they were printed.
import * as THREE from 'three';
import { GROUND } from './water.js';

const SANS = '"Barlow Semi Condensed", "Arial Narrow", sans-serif', SERIF = '"Spectral", Georgia, serif';
const FACES = [`500 80px ${SANS}`, `italic 500 80px ${SERIF}`, `500 80px ${SERIF}`], CELL = 116, COLS = 17;
export const STYLE = { land: 0, sea: 1, depth: 2 };
const FACE_OF = [2, 1, 0];

const vert = /* glsl */`
  ${GROUND}
  in vec4 aPos; in vec4 aRect; in vec2 aMisc; uniform vec3 uCol[3];
  out vec2 vUv; out vec3 vCol; out float vStyle;
  void main(){
    float s = sin(aPos.z), c = cos(aPos.z); vec2 at = aPos.xy, wave = aMisc.y > .5 ? slopeAt(at) : vec2(0.);
    at -= clamp(wave * 7., -6., 6.);
    vec2 p = at + mat2(c, s, -s, c) * ((position.xy - .5) * aPos.w * ${(CELL / 80).toFixed(3)});
    vec3 w = vec3(p.x, surface(clamp(p, vec2(0.), vec2(uN))) + .5 + aMisc.x, p.y);
    vUv = aRect.xy + position.xy * aRect.zw; vCol = uCol[int(aMisc.y)]; vStyle = aMisc.y;
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
    vec4 near = projectionMatrix * viewMatrix * vec4(w + normalize(cameraPosition - w) * 8. * min(uRelief, 1.), 1.);
    gl_Position.z = near.z / near.w * gl_Position.w;
  }`;
const frag = /* glsl */`
  precision highp float; uniform sampler2D uAtlas; uniform vec3 uHalo, uHaloSea; in vec2 vUv; in vec3 vCol; in float vStyle; out vec4 frag;
  void main(){ vec2 t = texture(uAtlas, vUv).rg; float a = max(t.r, t.g * (vStyle > 1.5 ? .35 : .75)); if (a < .02) discard; frag = vec4(mix(vStyle > .5 ? uHaloSea : uHalo, vCol, t.r / a), a); }`;

export class Letters {
  constructor(water) {
    this.water = water; const c = () => new THREE.Color();
    this.uniforms = { ...water.ground, uAtlas: { value: null }, uHalo: { value: c() }, uHaloSea: { value: c() }, uCol: { value: [c(), c(), c()] } };
    this.mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.g = []; this.m = document.createElement('canvas').getContext('2d'); this.w = {};
  }
  adv(style, ch) { return this.w[style + ch] ??= (this.m.font = FACES[FACE_OF[style]], this.m.measureText(ch).width / 80); }
  width(style, s, track = 0) { let w = -track; for (const ch of s) w += this.adv(style, ch) + track; return w; }
  text(s, x, y, size, style, track = 0, rot = 0) {
    let u = -this.width(style, s, track) * size / 2; const c = Math.cos(rot), n = Math.sin(rot);
    for (const ch of s) { const a = this.adv(style, ch) * size; if (ch !== ' ') { const X = x + c * (u + a / 2), Y = y + n * (u + a / 2); this.g.push({ ch, size, style, x: X, y: Y, rot, hx: X, hy: Y, hr: rot, vx: 0, vy: 0, vr: 0, h: 0, vh: 0, t: 0, live: false }); } u += a + track * size; }
  }

  setMap(map) {
    this.map = map; this.g.length = 0; this.w = {}; const { n, meta, e } = map, taken = [], W = this.water;
    const grid = new Map(), cell = (x, y) => `${x >> 6},${y >> 6}`;
    const free = (x, y, w, h) => { if (x - w / 2 < 10 || x + w / 2 > n - 10 || y - h / 2 < 10 || y + h / 2 > n - 10) return false; for (let i = (x - w / 2 - 70) >> 6; i <= (x + w / 2 + 70) >> 6; i++) for (let j = (y - h / 2 - 70) >> 6; j <= (y + h / 2 + 70) >> 6; j++) for (const t of grid.get(`${i},${j}`) || []) if (Math.abs(t[0] - x) < (t[2] + w) / 2 + 2 && Math.abs(t[1] - y) < (t[3] + h) / 2 + 2) return false; return true; };
    // Wide boxes are filed in pieces, so the neighbour lookup above always finds them.
    const hold = (x, y, w, h) => { const k = Math.ceil(w / 60), l = Math.ceil(h / 60); for (let i = 0; i < k; i++) for (let j = 0; j < l; j++) { const X = x - w / 2 + w / k * (i + .5), Y = y - h / 2 + h / l * (j + .5), c = cell(X, Y); (grid.get(c) || grid.set(c, []).get(c)).push([X, Y, w / k, h / l]); } };
    const take = (x, y, w, h) => free(x, y, w, h) && (hold(x, y, w, h), true);
    for (const m of meta.marks) hold(m.x, m.y, 9, 9);
    const [rx, ry, R] = W.rose; hold(rx, ry, R * 1.7, R * 1.7);
    const rank = { sea: 0, island: 1, town: 2, cape: 3, peak: 4 }, seen = new Set();
    const labels = meta.labels.filter(l => !seen.has(l.k + l.t) && seen.add(l.k + l.t)).sort((a, b) => rank[a.k] - rank[b.k] || b.w - a.w);
    const quota = { sea: 34, island: 26, town: 22, cape: 24, peak: 16 };
    for (const l of labels) {
      if (!quota[l.k]) continue;
      // A bay or channel is often mapped as a box or a line, whose middle can be ashore. Float its name to open water.
      if (l.k === 'sea' && W.dist(l.x, l.y) < 4) {
        let best = 6, at = null; for (let r = 8; r <= 120; r += 8) for (let a = 0; a < 16; a++) { const x = l.x + Math.cos(a * Math.PI / 8) * r, y = l.y + Math.sin(a * Math.PI / 8) * r, s = Math.min(30, W.dist(x, y)) - r * .2; if (x > 0 && y > 0 && x < n && y < n && s > best) { best = s; at = [x, y]; } }
        if (!at) { if (W.dist(l.x, l.y) < 1) continue; } else [l.x, l.y] = at;
      }
      const sea = l.k === 'sea', size = sea ? Math.max(6, Math.min(17, 5 + l.w * .055)) : l.k === 'island' ? Math.max(5.8, Math.min(12, 4.5 + l.w * .05)) : l.k === 'town' ? 5.6 + l.w * .035 : 5.4;
      const track = size > 10 ? .22 : .02, st = sea || (e[(l.y | 0) * n + (l.x | 0)] < 0 && l.k !== 'town') ? STYLE.sea : STYLE.land, words = l.t.split(' ');
      const rows = words.length > 1 && l.t.length > 11 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [l.t];
      const w = Math.max(...rows.map(r => this.width(st, r, track))) * size, h = size * 1.15 * rows.length;
      for (const [dx, dy] of [[0, 0], [0, h * .8], [0, -h * .8], [w * .55, 0], [-w * .55, 0]]) if (take(l.x + dx, l.y + dy, w, h)) { rows.forEach((r, i) => this.text(r, l.x + dx, l.y + dy + (i - (rows.length - 1) / 2) * size * 1.15, size, st, track)); quota[l.k]--; break; }
    }
    // Soundings, in feet, straight off the sea-floor grid.
    const step = 25, rnd = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v) - .5; };
    for (let j = 1; j * step < n - 12; j++) for (let i = 1; i * step < n - 12; i++) {
      const x = i * step + (j % 2) * 12 + rnd(i, j) * 11, y = j * step + rnd(j, i) * 11; if (x > n - 12 || W.dist(x, y) < 5) continue;
      const ft = Math.round(W.depth(x, y)), s = String(ft); if (ft > 2 && take(x, y, this.width(2, s) * 5.2 + 3, 7)) this.text(s, x, y, 5.2, STYLE.depth);
    }
    this.build();
  }
  build() {
    const keys = [...new Set(this.g.map(g => FACE_OF[g.style] + g.ch))], at = new Map(keys.map((k, i) => [k, i])), rows = Math.ceil(keys.length / COLS) || 1, c = document.createElement('canvas'); c.width = COLS * CELL; c.height = rows * CELL;
    const x = c.getContext('2d', { alpha: false }); x.fillRect(0, 0, c.width, c.height); x.textAlign = 'center'; x.lineJoin = 'round'; x.globalCompositeOperation = 'lighter'; x.fillStyle = '#f00'; x.strokeStyle = '#0f0'; x.lineWidth = 18;
    keys.forEach((k, i) => { const X = (i % COLS + .5) * CELL, Y = ((i / COLS | 0) + .5) * CELL + 26; x.font = FACES[+k[0]]; x.strokeText(k.slice(1), X, Y); x.fillText(k.slice(1), X, Y); });
    this.uniforms.uAtlas.value?.dispose(); const t = new THREE.CanvasTexture(c); t.flipY = false; t.anisotropy = 8; this.uniforms.uAtlas.value = t;
    const N = this.g.length, geo = new THREE.InstancedBufferGeometry(), inst = k => new THREE.InstancedBufferAttribute(new Float32Array(N * k), k).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.aPos = inst(4); this.aMisc = inst(2); const rect = inst(4);
    this.g.forEach((g, i) => { const k = at.get(FACE_OF[g.style] + g.ch); rect.array.set([(k % COLS) / COLS, (k / COLS | 0) / rows, 1 / COLS, 1 / rows], i * 4); this.write(g, i); });
    geo.setAttribute('aRect', rect); geo.setAttribute('aPos', this.aPos); geo.setAttribute('aMisc', this.aMisc); geo.instanceCount = N; this.mesh.geometry.dispose(); this.mesh.geometry = geo;
  }
  write(g, i) { this.aPos.array.set([g.x, g.y, g.rot, g.size], i * 4); this.aMisc.array[i * 2] = g.h; this.aMisc.array[i * 2 + 1] = g.style; }
  update(dt, boat) {
    const s = Math.sin(boat.heading), c = Math.cos(boat.heading), sp = Math.hypot(boat.vx, boat.vy); let dirty = false;
    for (let i = 0; i < this.g.length; i++) {
      const g = this.g[i], dx = g.x - boat.x, dy = g.y - boat.y;
      if (g.style && dx * dx + dy * dy < 700) {
        const u = dx * s - dy * c, v = dx * c + dy * s, hu = 18 + g.size * .3, hv = 5.5 + g.size * .35;
        if (Math.abs(u) < hu && Math.abs(v) < hv) {
          const side = v >= 0 ? 1 : -1, out = (hv - Math.abs(v)) * side, k = Math.min(1, dt * 12 + .1), kick = sp * (.25 + Math.random() * .35);
          g.x += c * out * k; g.y += s * out * k; g.vx = boat.vx * .35 + c * side * kick; g.vy = boat.vy * .35 + s * side * kick; g.vr += side * Math.random() * sp * .03; if (g.h < .5) g.vh = 6 + sp * .12 * Math.random(); g.live = true; g.t = 0;
        }
      }
      if (!g.live) continue;
      dirty = true; g.t += dt;
      // Loose for a few seconds, then the current carries it home.
      const pull = Math.max(0, Math.min(1, (g.t - 2.5) / 3)) * 1.6, turn = Math.atan2(Math.sin(g.hr - g.rot), Math.cos(g.hr - g.rot)), f = Math.exp(-dt * 2.2);
      g.vx = (g.vx + (g.hx - g.x) * pull * dt * 2) * f; g.vy = (g.vy + (g.hy - g.y) * pull * dt * 2) * f; g.vr = (g.vr + turn * pull * dt * 4) * f;
      g.x += g.vx * dt; g.y += g.vy * dt; g.rot += g.vr * dt; g.vh -= 60 * dt; g.h = Math.max(0, g.h + g.vh * dt); if (!g.h) g.vh = 0;
      if (g.t > 5 && Math.hypot(g.hx - g.x, g.hy - g.y) < .15 && Math.abs(turn) < .02) { g.x = g.hx; g.y = g.hy; g.rot = g.hr; g.vx = g.vy = g.vr = 0; g.live = false; }
      this.write(g, i);
    }
    if (dirty) this.aPos.needsUpdate = this.aMisc.needsUpdate = true;
  }
  reset() { for (const g of this.g) if (g.live) g.t = 9; }
}
