// Map lettering as loose type: every character is its own piece, and the car can knock it off the sheet.
import * as THREE from 'three';
import { GROUND } from './terrain.js';

const SANS = '"Archivo", "Helvetica Neue", Arial, sans-serif', SERIF = '"Libre Caslon Text", Georgia, serif';
const FACES = [
  { font: `500 80px ${SANS}`, chars: '' },          // 0 names, contour figures, grid figures
  { font: `italic 400 80px ${SERIF}`, chars: '' },  // 1 water
];
const CELL = 112, COLS = 18, PEAK = '\u25b3';
export const STYLE = { name: 0, water: 1, figure: 2, grid: 3, area: 4 };

// Sweeping area names, set along a curve like a printed sheet. [x0,y0, control x,y, x1,y1]
const AREA = {
  teton: [['TETON', 23, [170, 300, 330, 205, 520, 250]], ['RANGE', 23, [250, 420, 390, 385, 500, 290]]],
  yosemite: [['YOSEMITE VALLEY', 16, [285, 592, 450, 500, 655, 562]]],
  chisos: [['CHISOS', 24, [235, 350, 420, 235, 610, 300]], ['MOUNTAINS', 20, [560, 640, 700, 660, 860, 540]]],
  sthelens: [['MOUNT ST. HELENS', 21, [300, 470, 520, 330, 760, 440]], ['VOLCANIC MONUMENT', 16, [330, 800, 560, 860, 800, 770]]],
};

const vert = /* glsl */`
  ${GROUND}
  in vec4 aPos; in vec4 aRect; in vec2 aMisc;     // x y rot size | atlas rect | hop, style
  uniform vec3 uCol[5];
  out vec2 vUv; out vec3 vCol; out float vStyle;
  void main(){
    vec2 q = (position.xy - .5) * aPos.w * ${(CELL / 80).toFixed(3)};
    float s = sin(aPos.z), c = cos(aPos.z);
    vec2 p = aPos.xy + mat2(c, s, -s, c) * q;
    float y = levelLinear(clamp(p, vec2(0.), vec2(uN))) * uRelief;
    vUv = aRect.xy + position.xy * aRect.zw; vCol = uCol[int(aMisc.y)]; vStyle = aMisc.y;
    vec3 w = vec3(p.x, y + .8 + aMisc.x, p.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
    // Test depth as if a little nearer the eye, so type never sinks into a slope it lies on.
    vec4 near = projectionMatrix * viewMatrix * vec4(w + normalize(cameraPosition - w) * 9. * min(uRelief, 1.), 1.);
    gl_Position.z = near.z / near.w * gl_Position.w;
  }`;
const frag = /* glsl */`
  precision highp float;
  uniform sampler2D uAtlas; uniform vec3 uHalo;
  in vec2 vUv; in vec3 vCol; in float vStyle; out vec4 frag;
  void main(){
    vec2 t = texture(uAtlas, vUv).rg;
    float halo = t.g * (vStyle > 2.5 ? 0. : .8);
    float al = max(t.r, halo);
    if (al < .02) discard;
    frag = vec4(mix(uHalo, vCol, t.r / al), al);
  }`;

export class Letters {
  constructor(terrain) {
    this.terrain = terrain;
    this.uniforms = { ...terrain.ground, uAtlas: { value: null }, uHalo: { value: new THREE.Color() }, uCol: { value: STYLE_COLORS() } };
    this.mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    this.g = []; this.m = document.createElement('canvas').getContext('2d');
  }

  adv(face, ch) {
    this.m.font = FACES[face].font;
    return ch === PEAK ? 0.8 : this.m.measureText(ch).width / 80;
  }
  width(face, s, track = 0) { let w = 0; for (const ch of s) w += this.adv(face, ch) + track; return w - track; }
  put(ch, x, y, rot, size, style) {
    if (ch !== ' ') this.g.push({ ch, face: style === STYLE.water ? 1 : 0, x, y, rot, size, style, vx: 0, vy: 0, vr: 0, h: 0, vh: 0, live: false, home: [x, y, rot] });
  }
  straight(s, cx, cy, rot, size, style, track = 0.02) {
    const f = style === STYLE.water ? 1 : 0;
    let u = -this.width(f, s, track) * size / 2;
    for (const ch of s) {
      const a = this.adv(f, ch) * size;
      this.put(ch, cx + Math.cos(rot) * (u + a / 2), cy + Math.sin(rot) * (u + a / 2), rot, size, style);
      u += a + track * size;
    }
  }
  // Text along a polyline; justified across the full length when `spread` is set.
  along(s, pts, size, style, spread) {
    const f = style === STYLE.water ? 1 : 0;
    if (pts[0][0] > pts.at(-1)[0]) pts = pts.slice().reverse();
    const acc = [0];
    for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = acc.at(-1), w = this.width(f, s) * size;
    if (w > L * 0.92) return false;
    const gap = spread ? (L - w) / Math.max(1, s.length - 1) : size * 0.1;
    let u = spread ? 0 : (L - w - gap * (s.length - 1)) / 2;
    const at = d => {
      let i = 1; while (i < acc.length - 1 && acc[i] < d) i++;
      const t = (d - acc[i - 1]) / (acc[i] - acc[i - 1] || 1), a = pts[i - 1], b = pts[i];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    for (const ch of s) {
      const a = this.adv(f, ch) * size, p = at(u), q = at(u + a), rot = Math.atan2(q[1] - p[1], q[0] - p[0]), off = spread ? 0 : size * 0.7;
      this.put(ch, (p[0] + q[0]) / 2 + Math.sin(rot) * off, (p[1] + q[1]) / 2 - Math.cos(rot) * off, rot, size, style);
      u += a + gap;
    }
    return true;
  }

  // Built maps carry their own name across the middle of the sheet.
  titleArc(title) {
    const s = title.toUpperCase();
    return [[s, Math.min(23, 330 / this.width(0, s)), [270, 420, 512, 300, 754, 420]]];
  }

  setMap(map) {
    this.g.length = 0; this.map = map;
    const taken = [], { meta, n, e } = map;
    const hit = (x, y, w, h) => x - w / 2 < 10 || x + w / 2 > n - 10 || y - h / 2 < 10 || y + h / 2 > n - 10 ||
      taken.some(t => Math.abs(t[0] - x) < (t[2] + w) / 2 + 2 && Math.abs(t[1] - y) < (t[3] + h) / 2 + 2);
    const take = (x, y, w, h) => !hit(x, y, w, h) && taken.push([x, y, w, h]);
    const since = i => { for (const g of this.g.slice(i)) taken.push([g.x, g.y, g.size, g.size]); };

    for (const [s, size, [x0, y0, cx, cy, x1, y1]] of AREA[meta.id] || this.titleArc(meta.title)) {
      const pts = Array.from({ length: 41 }, (_, i) => { const t = i / 40, u = 1 - t; return [u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1]; });
      const i = this.g.length; this.along(s, pts, size, STYLE.area, true); since(i);
    }
    const by = k => meta.labels.filter(l => l.k === k);
    for (const l of by('peak').sort((a, b) => b.z - a.z).slice(0, 34)) {
      const s = 6.4, t = l.t, ft = String(l.z), w = Math.max(this.width(0, t, .02) * s, 14);
      if (!take(l.x, l.y - 1, w + 2, 19)) continue;
      this.put(PEAK, l.x, l.y, 0, 5.5, STYLE.name);
      this.straight(t, l.x, l.y - 7, 0, s, STYLE.name);
      this.straight(ft, l.x, l.y + 6.2, 0, 5, STYLE.name);
    }
    for (const l of by('town').sort((a, b) => b.w - a.w).slice(0, 30))
      if (take(l.x, l.y, this.width(0, l.t, .02) * l.w, l.w * 1.3)) this.straight(l.t, l.x, l.y, 0, l.w, STYLE.name);
    for (const k of ['water', 'ice']) for (const l of by(k).sort((a, b) => b.w - a.w).slice(0, 14)) {
      const s = l.w > 900 ? 8.5 : 6, words = l.t.split(' '), two = words.length > 1 && l.w > 250;
      const rows = two ? [words.slice(0, -1).join(' '), words.at(-1)] : [l.t], w = Math.max(...rows.map(r => this.width(1, r) * s));
      if (take(l.x, l.y, w, s * 1.15 * rows.length)) rows.forEach((r, i) => this.straight(r, l.x, l.y + (i - (rows.length - 1) / 2) * s * 1.15, 0, s, STYLE.water));
    }
    for (const k of ['valley', 'gap', 'falls']) for (const l of by(k).slice(0, 14)) {
      const s = k === 'valley' ? 6 : 5.4, st = k === 'falls' ? STYLE.water : STYLE.name, w = this.width(st, l.t, .02) * s;
      if (take(l.x, l.y, w, s * 1.2)) this.straight(l.t, l.x, l.y, 0, s, st);
    }
    for (const l of by('stream').sort((a, b) => b.w - a.w).slice(0, 14)) {
      const i = this.g.length, mid = l.p[l.p.length >> 1];
      if (hit(mid[0], mid[1], 12, 12)) continue;
      if (this.along(l.t, l.p, 5.8, STYLE.water, false)) {
        const mine = this.g.slice(i);
        if (mine.some(g => hit(g.x, g.y, 5, 5))) this.g.length = i; else since(i);
      }
    }
    // UTM kilometre figures along one easting and one northing.
    const [Ea, Na] = map.utm.fwd(0, n), [Eb, Nb] = map.utm.fwd(n, 0), midN = Math.round(Na * .62 + Nb * .38), midE = Math.round(Ea * .32 + Eb * .68);
    const fig = (E, N, v) => { const [x, y] = map.utm.inv(E, N); if (take(x, y, 13, 10)) this.straight(String(v % 100).padStart(2, '0'), x, y, 0, 8.5, STYLE.grid); };
    for (let E = Math.ceil(Ea); E < Eb; E++) fig(E, midN, E);
    for (let N = Math.ceil(Na); N < Nb; N++) fig(midE, N, N);

    // Elevation figures on index contours, set along the line and kept upright.
    const step = 58;
    for (let gy = 20; gy < n - 20; gy += step) for (let gx = 20 + (gy / step & 1) * step / 2; gx < n - 20; gx += step) {
      let best = null;
      for (let y = gy | 0; y < Math.min(n - 14, gy + step); y += 2) for (let x = gx | 0; x < Math.min(n - 14, gx + step); x += 2) {
        const v = e[y * n + x], off = Math.abs(v / 5 - Math.round(v / 5));
        if (off > 0.02) continue;
        const D = 4, dx = (e[y * n + x + D] - e[y * n + x - D]) / (2 * D), dy = (e[(y + D) * n + x] - e[(y - D) * n + x]) / (2 * D), sl = Math.hypot(dx, dy);
        if (sl < 0.03 || sl > 0.3) continue;
        const tx = -dy / sl * 7, ty = dx / sl * 7;        // a straight run of line reads best
        const bend = Math.abs(e[Math.round(y + ty) * n + Math.round(x + tx)] - v) + Math.abs(e[Math.round(y - ty) * n + Math.round(x - tx)] - v);
        const score = bend + sl * .6 + off * 8;
        if (!best || score < best.score) best = { score, x, y, dx, dy, v: Math.round(v / 5) * 5 * map.interval };
      }
      if (best && best.score < .55 && take(best.x + .5, best.y + .5, 15, 15)) {
        let r = Math.atan2(best.dx, -best.dy); if (Math.cos(r) < 0) r += Math.PI;
        this.straight(String(best.v), best.x + .5, best.y + .5, r, 5, STYLE.figure);
      }
    }
    this.build();
  }

  build() {
    const keys = [...new Set(this.g.map(g => g.face + g.ch))], rows = Math.ceil(keys.length / COLS), c = document.createElement('canvas');
    c.width = COLS * CELL; c.height = rows * CELL;
    const x = c.getContext('2d', { alpha: false }); x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
    x.textAlign = 'center'; x.lineJoin = 'round'; x.globalCompositeOperation = 'lighter';
    keys.forEach((k, i) => {
      const X = (i % COLS + .5) * CELL, Y = ((i / COLS | 0) + .5) * CELL, ch = k.slice(1);
      x.fillStyle = '#f00'; x.strokeStyle = '#0f0';
      if (ch === PEAK) {
        x.beginPath(); x.moveTo(X, Y - 26); x.lineTo(X + 29, Y + 24); x.lineTo(X - 29, Y + 24); x.closePath();
        x.fillStyle = '#0f0'; x.fill(); x.strokeStyle = '#f00'; x.lineWidth = 9; x.stroke();
      } else { x.font = FACES[+k[0]].font; x.lineWidth = 20; x.strokeText(ch, X, Y + 28); x.fillText(ch, X, Y + 28); }
    });
    this.uniforms.uAtlas.value?.dispose();
    const t = new THREE.CanvasTexture(c); t.flipY = false; t.anisotropy = 8;
    this.uniforms.uAtlas.value = t;

    const N = this.g.length, geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
    const rect = new Float32Array(N * 4);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aMisc = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.g.forEach((g, i) => {
      const k = keys.indexOf(g.face + g.ch);
      rect.set([(k % COLS) / COLS, (k / COLS | 0) / rows, 1 / COLS, 1 / rows], i * 4);
      this.write(g, i);
    });
    geo.setAttribute('aRect', new THREE.InstancedBufferAttribute(rect, 4)); geo.setAttribute('aPos', this.aPos); geo.setAttribute('aMisc', this.aMisc);
    geo.instanceCount = N;
    this.mesh.geometry.dispose(); this.mesh.geometry = geo;
  }
  write(g, i) { this.aPos.array.set([g.x, g.y, g.rot, g.size], i * 4); this.aMisc.array[i * 2] = g.h; this.aMisc.array[i * 2 + 1] = g.style; }

  reset() { for (const g of this.g) if (g.live || g.moved) { g.back = 0.9; g.live = true; } }

  update(dt, car) {
    let dirty = false; const n = this.map.n, s = Math.sin(car.heading), c = Math.cos(car.heading);
    for (let i = 0; i < this.g.length; i++) {
      const g = this.g[i];
      if (g.back > 0) {
        g.back -= dt; const k = g.back > 0 ? 1 - Math.exp(-dt * 7) : 1;
        g.x += (g.home[0] - g.x) * k; g.y += (g.home[1] - g.y) * k; g.rot += (g.home[2] - g.rot) * k; g.h *= 1 - k;
        if (g.back <= 0) { g.live = g.moved = false; g.vx = g.vy = g.vr = g.vh = 0; }
        this.write(g, i); dirty = true; continue;
      }
      const dx = g.x - car.x, dy = g.y - car.y;
      if (dx * dx + dy * dy < 1900) {
        // Car frame: u forward, v to the right.
        const u = dx * s - dy * c, v = dx * c + dy * s, hu = 31 + g.size * .3, hv = car.spec.half + g.size * .3;
        if (Math.abs(u) < hu && Math.abs(v) < hv) {
          const sp = Math.hypot(car.vx, car.vy), side = v >= 0 ? 1 : -1, nose = u > 0 ? 1 : 0;
          // Off the bow or out of the door: pushed to the near side, then thrown on with the car's speed.
          const out = (hv - Math.abs(v)) * side, push = Math.min(1, dt * 14 + (nose ? .12 : .4));
          g.x += c * out * push; g.y += s * out * push;
          const kick = Math.min(sp, 260) * (.18 + Math.random() * .5), fwd = sp * (nose ? .5 + Math.random() * .55 : .2);
          g.vx = car.vx / (sp || 1) * fwd + c * side * kick; g.vy = car.vy / (sp || 1) * fwd + s * side * kick;
          g.vr += side * (Math.random() * .9 + .1) * sp * .03; g.vr = Math.max(-14, Math.min(14, g.vr));
          if (g.h < 1) g.vh = 10 + sp * .16 * Math.random();
          g.live = g.moved = true;
        }
      }
      if (!g.live) continue;
      dirty = true;
      g.x += g.vx * dt; g.y += g.vy * dt; g.rot += g.vr * dt; g.vh -= 130 * dt; g.h += g.vh * dt;
      const air = g.h > 0; if (!air) { g.h = 0; g.vh = g.vh < -22 ? -g.vh * .35 : 0; }
      const f = Math.exp(-dt * (air ? .8 : 4.2)); g.vx *= f; g.vy *= f; g.vr *= f;
      if (g.x < 6 || g.x > n - 6) { g.vx *= -.5; g.x = Math.max(6, Math.min(n - 6, g.x)); }
      if (g.y < 6 || g.y > n - 6) { g.vy *= -.5; g.y = Math.max(6, Math.min(n - 6, g.y)); }
      if (!air && Math.hypot(g.vx, g.vy) < .4 && Math.abs(g.vr) < .05) g.live = false;
      this.write(g, i);
    }
    if (dirty) { this.aPos.needsUpdate = true; this.aMisc.needsUpdate = true; }
  }
}
function STYLE_COLORS() { return Array.from({ length: 5 }, () => new THREE.Color()); }
