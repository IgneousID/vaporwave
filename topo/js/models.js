// The vehicles. Front is -Z, units are map units. The Mazdas are drawn at 13.1 units to the metre from
// the real length, width, height and wheelbase, as smooth shells lofted through cross-sections.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// half: half-width. trim: how much narrower a lane it cuts than the 4x4. The rest tunes the driving.
export const CARS = {
  '4x4': { name: '4x4', color: '#d9dce0', half: 14.7, trim: 0, power: 1, grip: 1, turn: 1, lean: 1, shadow: [68, 140] },
  mazda5: { name: 'Mazda5', color: '#f4f5f6', half: 11.7, trim: 2.6, power: .92, grip: 1, turn: 1.04, lean: 1.15, shadow: [54, 142] },
  mazda3: { name: 'Mazda3', color: '#101114', half: 12, trim: 2.4, power: 1.14, grip: 1.25, turn: 1.12, lean: .6, shadow: [55, 138] },
};

const std = (color, roughness = .6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide });

export function buildCar(kind) {
  const m = {
    paint: std(CARS[kind].color, .34, .12), black: std(0x1b1c1f, .75), glass: std(0x33424d, .12, .35), rubber: std(0x141416, .95), steel: std(0x9a9da2, .35, .6),
    chrome: std(0xd7dade, .2, .7), seam: std(0x0c0d0f, .9), lamp: std(0xdfe9ee, .1), tail: std(0xb3160f, .4), plate: std(0xf3f3ee, .7), roof: std(0xf3f4f5, .5),
  };
  const group = new THREE.Group(), shell = new THREE.Group(), wheels = []; group.add(shell);
  const kit = {
    m, shell,
    add(geo, mat, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); shell.add(o); return o; },
    box(mat, w, h, d, x, y, z, r = 1, rx = 0) { const o = this.add(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), mat, x, y, z); o.rotation.x = rx; return o; },
    wheel(make, x, y, z) { const hub = new THREE.Group(), spin = make(); if (x < 0) spin.children.forEach(c => { c.userData.flip && (c.rotation.y = Math.PI); }); hub.position.set(x, y, z); hub.add(spin); group.add(hub); wheels.push({ hub, spin, front: z < 0, r: y }); },
  };
  ({ '4x4': fourByFour, mazda5, mazda3 })[kind](kit);
  return { group, shell, wheels, paint: m.paint, tail: m.tail };
}

// ---------- 4x4 ----------
function fourByFour(k) {
  const { paint, black, glass, rubber, steel, lamp, tail, roof } = k.m, box = k.box.bind(k);
  box(black, 19, 4, 52, 0, 6.5, 0, 1.5);                       // chassis
  box(paint, 21.5, 8, 50, 0, 11, 1, 2.2);                      // tub
  box(paint, 18.6, 3.4, 18, 0, 15.6, -15.5, 1.6);              // hood
  box(paint, 8.5, 1, 15, 0, 17.3, -15, .5);                    // hood bulge
  for (const x of [-6.4, 6.4]) { box(black, 2.4, .5, 3.4, x, 17.35, -14.5, .2); box(black, 1, .9, 2, x * 1.42, 17, -21, .3); }
  box(black, 15, .5, 2, 0, 17.4, -7.6, .2);                    // cowl
  box(glass, 18.6, 1, 9.5, 0, 20.6, -4.6, .4, .95);            // windshield
  for (const x of [-4.5, 3.5]) box(black, 7, .4, .5, x, 18.6, -7, .15).rotation.y = .16;
  box(glass, 20.2, 9, 27, 0, 19, 11.6, 1.6);                   // cabin glass
  box(roof, 20.8, 2.4, 29.4, 0, 24.6, 11, 1.1);                // roof
  for (let i = 0; i < 8; i++) box(roof, .9, .7, 23, -7.7 + i * 2.2, 25.95, 11.2, .3);
  box(black, 20.9, .5, .6, 0, 25.5, 2.6, .2);
  for (const x of [-1, 1]) {
    box(black, 5.4, 2.6, 15, x * 12, 13.4, -17.5, 1.3); box(black, 5.4, 2.6, 14.5, x * 12, 13.4, 16.5, 1.3);   // fenders
    box(black, 2.4, 1.6, 17, x * 12, 6.8, -.5, .7);            // step
    box(black, 3.6, 3, 2, x * 13, 18.6, -5, .8);               // mirror
    box(tail, 2, 4, 1.2, x * 9.4, 12.5, 26.2, .4);
    k.add(new THREE.CylinderGeometry(2.1, 2.1, 1, 20).rotateX(Math.PI / 2), lamp, x * 6.8, 13.4, -24.4);
  }
  box(black, 25, 3.6, 4, 0, 8.6, -27.6, 1.4); box(steel, 7, 1.6, 2.6, 0, 11, -27.4, .6);    // bumper, winch
  box(black, 23, 3.2, 3, 0, 8.4, 27.4, 1.2);
  const tyre = w => {
    const s = new THREE.Group();
    s.add(new THREE.Mesh(new THREE.CylinderGeometry(6.6, 6.6, w, 28).rotateZ(Math.PI / 2), rubber), new THREE.Mesh(new THREE.CylinderGeometry(3.7, 3.7, w + .3, 18).rotateZ(Math.PI / 2), steel));
    for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2, t = new THREE.Mesh(new THREE.BoxGeometry(w * .96, 1, 1.1), rubber); t.position.set(0, Math.cos(a) * 6.7, Math.sin(a) * 6.7); t.rotation.x = a; s.add(t); }
    return s;
  };
  const spare = tyre(4.4); spare.rotation.y = Math.PI / 2; spare.position.set(0, 15, 30.2); k.shell.add(spare);
  for (const z of [-17.5, 17]) for (const x of [-11.6, 11.6]) k.wheel(() => tyre(5.4), x, 6.6, z);
}

// ---------- lofting ----------
// Smooth curve through [z, value] points that never overshoots them.
export function curve(p) {
  const n = p.length, d = [], t = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  for (let i = 0; i < n; i++) t.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  return z => {
    let i = 0; while (i < n - 2 && z > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0], s = Math.max(0, Math.min(1, (z - p[i][0]) / h)), s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * p[i][1] + (s3 - 2 * s2 + s) * h * t[i] + (3 * s2 - 2 * s3) * p[i + 1][1] + (s3 - s2) * h * t[i + 1];
  };
}
// A skin over sections in z. u runs 0..1 from the right sill, over the top, to the left sill, so any trim piece
// (lamp, seam, pillar) can be cut from the same surface it sits on, lifted by `off`.
export const skin = (s) => ({ w: curve(s.w), lo: curve(s.lo), hi: curve(s.hi), nx: s.nx, ny: s.ny });
export function patch(s, z0, z1, u0 = 0, u1 = 1, off = 0, nz = 24, nu = 28, ends = false) {
  const pos = [], idx = [], pw = (v, e) => Math.sign(v) * Math.abs(v) ** e, row = nu + 1, f = v => typeof v === 'function' ? v : () => v, a = f(u0), b = f(u1);
  for (let i = 0; i <= nz; i++) {
    // Sections crowd toward the ends, where the nose and tail curve fastest.
    const q = i / nz, z = z0 + (z1 - z0) * (ends ? (1 - Math.cos(q * Math.PI)) / 2 : q), w = s.w(z) + off, lo = s.lo(z), hi = s.hi(z) + off, ua = a(q), ub = b(q);
    for (let j = 0; j <= nu; j++) { const t = (ua + (ub - ua) * j / nu) * Math.PI; pos.push(w * pw(Math.cos(t), 2 / s.nx), lo + (hi - lo) * pw(Math.sin(t), 2 / s.ny), z); }
  }
  for (let i = 0; i < nz; i++) for (let j = 0; j < nu; j++) { const o = i * row + j; idx.push(o, o + row, o + 1, o + 1, o + row, o + row + 1); }
  if (ends) for (const i of [0, nz]) for (let j = 1; j < nu; j++) idx.push(i * row, i * row + j, i * row + j + 1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  // Flat ends get their own vertices so they do not smear the shading round the edge.
  const out = ends ? g.toNonIndexed() : g; if (!ends) { g.computeVertexNormals(); return g; }
  g.setIndex(idx.slice(0, nz * nu * 6)); g.computeVertexNormals(); const nrm = [];
  for (let i = 0; i < idx.length; i++) { const cap = i >= nz * nu * 6, front = i < nz * nu * 6 + (nu - 1) * 3; if (cap) nrm.push(0, 0, front ? -1 : 1); else nrm.push(...g.attributes.normal.array.slice(idx[i] * 3, idx[i] * 3 + 3)); }
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return out;
}
function mazda(k, c) {
  const { paint, black, glass, rubber, steel, chrome, seam, lamp, tail, plate } = k.m, body = skin(c.body), cab = skin(c.cab), box = k.box.bind(k);
  const [zf, zr] = c.ends, both = fn => { fn(v => v, 1); fn(v => 1 - v, -1); };
  k.add(patch(body, zf, zr, 0, 1, 0, 64, 40, true), paint);
  k.add(patch(cab, c.cab.w[0][0], c.cab.w.at(-1)[0], 0, 1, 0, 48, 36, true), glass);
  box(black, c.sill * 2, 3, zr - zf - 5, 0, 2.9, 0, 1.2);                                      // underbody
  // Roof skin, then pillars that follow the edges of the windshield and rear glass.
  k.add(patch(cab, c.header[0], c.header[1], c.rail, 1 - c.rail, .16, 30, 26), paint);
  both(u => {
    k.add(patch(cab, c.cab.w[0][0] + .3, c.header[0] + .4, u(c.rail), u(c.rail + .055), .14, 14, 4), paint);
    k.add(patch(cab, c.header[1] - .4, c.cab.w.at(-1)[0] - .2, u(c.rear[0]), u(c.rear[1]), .14, 14, 8), paint);
    for (const [z, w] of c.pillars) k.add(patch(cab, z, z + w, u(.02), u(c.rail + .01), .08, 2, 8), black);
    // Seams: door gaps, sill and hood shut lines.
    for (const z of c.doors) k.add(patch(body, z, z + .28, u(.05), u(.3), .05, 1, 10), seam);
    k.add(patch(body, c.hood[0], c.hood[1], u(c.hood[2]), u(c.hood[2] + .012), .09, 40, 1), seam);
    k.add(patch(body, c.head[0] - .35, c.head[1] + .5, u(c.head[2] - .012), u(c.head[3] + .012), .09, 14, 8), seam);      // lamp surround
    k.add(patch(body, ...c.head.slice(0, 2), u(c.head[2]), u(c.head[3]), .13, 12, 8), lamp);
    k.add(patch(body, ...c.tail.slice(0, 2), u(c.tail[2]), u(c.tail[3]), .13, 10, 8), tail);
  });
  k.add(patch(body, c.hood[0], c.hood[0] + .28, c.hood[2], 1 - c.hood[2], .05, 1, 26), seam);
  for (const s of [1, -1]) {
    for (const z of c.axles) k.add(new THREE.CylinderGeometry(c.tyre + .8, c.tyre + .8, .5, 32).rotateZ(Math.PI / 2), black, s * (body.w(z) - .16), c.tyre + .1, z);
    for (const z of c.handles) box(c.chromeHandles ? chrome : paint, .5, .5, 2.2, s * (body.w(z) - .12), body.hi(z) - 2.6, z, .2);
    box(paint, 2.6, 1.7, 1.5, s * (body.w(c.mirror) + .9), body.hi(c.mirror) + 1, c.mirror, .6);
    box(black, 1.4, .5, .7, s * (body.w(c.mirror) - .5), body.hi(c.mirror) + .4, c.mirror, .2);
    box(black, .5, 1.2, c.axles[1] - c.axles[0] - 11, s * (c.half - .15), 2.8, (c.axles[0] + c.axles[1]) / 2, .2);
  }
  // Wipers and rear plate.
  for (const x of [-4.2, 2.4]) box(black, 6.4, .25, .35, x, cab.hi(c.cab.w[0][0] + 1.4) + .25, c.cab.w[0][0] + 1.1, .1).rotation.y = .1;
  box(plate, 5, 1.5, .3, 0, c.plateY, zr + .06, .1);
  const wheel = () => {
    const s = new THREE.Group(), r = c.tyre, w = 3, add = (g, mat, x = 0) => { const o = new THREE.Mesh(g, mat); o.position.x = x; s.add(o); return o; };
    add(new THREE.CylinderGeometry(r, r, w, 36).rotateZ(Math.PI / 2), rubber); add(new THREE.CylinderGeometry(r * .74, r * .74, w + .1, 32).rotateZ(Math.PI / 2), seam);
    add(new THREE.TorusGeometry(r * .72, .16, 8, 36).rotateY(Math.PI / 2), c.rim(k.m), w / 2 + .05); add(new THREE.TorusGeometry(r * .72, .16, 8, 36).rotateY(Math.PI / 2), c.rim(k.m), -w / 2 - .05);
    for (const x of [1, -1]) for (let i = 0; i < c.spokes; i++) { const a = i / c.spokes * Math.PI * 2, o = add(new THREE.BoxGeometry(.22, r * .7, r * .15), c.rim(k.m), x * (w / 2 + .06)); o.position.y = Math.cos(a) * r * .36; o.position.z = Math.sin(a) * r * .36; o.rotation.x = a; }
    return s;
  };
  for (const z of c.axles) for (const x of [-1, 1]) k.wheel(wheel, x * (c.half - 1.45), c.tyre, z);
  return { body, cab, box };
}
const slab = (pts, d) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(...p))), { depth: d, bevelEnabled: false });

// Mazda5: 4585 x 1750 x 1615 mm, wheelbase 2750. One-box nose, tall glass, sliding rear doors, upright tail lamps.
function mazda5(k) {
  const { black, chrome, glass, lamp, seam, tail } = k.m;
  const { body, cab, box } = mazda(k, {
    ends: [-30, 30], half: 11.45, sill: 10.2, tyre: 4.2, axles: [-18.2, 17.8], spokes: 10, rim: m => m.steel,
    body: { nx: 5.5, ny: 3.4, w: [[-30, 7.6], [-29.2, 9.3], [-27, 10.5], [-22, 11.2], [-16, 11.45], [18, 11.45], [25, 11.1], [28.6, 10.5], [30, 9.6]], lo: [[-30, 3.4], [-27, 2.6], [27, 2.6], [30, 3.6]], hi: [[-30, 8.2], [-28.6, 9.8], [-24, 11.6], [-17, 13.2], [-6, 13.7], [14, 14.2], [27, 14.4], [29, 13.8], [30, 12.6]] },
    cab: { nx: 4.6, ny: 3.6, w: [[-18.5, 9], [-10, 10.2], [2, 10.6], [18, 10.4], [28.6, 9.4]], lo: [[-18.5, 11.5], [28.6, 12.5]], hi: [[-18.5, 13], [-13, 16.8], [-6, 20], [0, 20.9], [8, 21.2], [18, 20.8], [25.4, 19.7], [27.4, 17.4], [28.6, 14.6]] },
    header: [-6.4, 25.6], rail: .2, rear: [.1, .24], pillars: [[-8.6, .7], [3.4, .9], [17.6, .9]],
    doors: [-9.6, 3.6, 17.2], handles: [.8, 6], hood: [-28.2, -18, .2], head: [-28.6, -20.6, .13, .235], tail: [27.6, 29.7, .06, .2], mirror: -10.6, plateY: 9.4,
  });
  // Rear lamps carry on up the pillars; the sliding door runs in a track below the glass.
  for (const s of [1, -1]) {
    box(seam, .3, .35, 12, s * (body.w(20) - .05), 12.2, 22.4 - 4, .1);
    box(lamp, 2, 1.1, .5, s * 7, 4.8, -29.75, .4);                                              // fogs
  }
  k.add(slab([[-6, 6.3], [-4.6, 4], [4.6, 4], [6, 6.3], [3.6, 5.7], [-3.6, 5.7]], .5), black, 0, 0, -30.35);     // smiling lower grille
  k.box(black, 7.4, .8, .5, 0, 7.6, -30.05, .3); k.box(chrome, 1.7, 1.1, .3, 0, 7.7, -30.35, .5);
  for (const u of [v => v, v => 1 - v]) {
    k.add(patch(cab, 25.9, 28.4, u(.1), u(.25), .22, 10, 8), tail);
    k.add(patch(cab, -4, 22, u(.232), u(.247), .7, 24, 2), chrome);                              // roof rails
  }
  k.add(patch(cab, -2.6, 3.4, .35, .65, .22, 8, 14), glass);                                     // sunroof
  k.add(patch(cab, 23.6, 26.7, .24, .76, .5, 8, 20), k.m.paint);                                 // roof spoiler
  k.box(black, 17, 2.2, .8, 0, 4.6, 29.9, .4);
}
// Mazda3 hatchback: 4460 x 1795 x 1435 mm, wheelbase 2725. Long hood, low roof, thick rear pillar, round tail lamps.
function mazda3(k) {
  const { black, chrome, seam, tail, steel } = k.m;
  const { cab, box } = mazda(k, {
    ends: [-29.2, 29.2], half: 11.75, sill: 10.4, tyre: 4.35, axles: [-17.6, 18.1], spokes: 5, rim: m => m.steel,
    body: { nx: 4.4, ny: 2.9, w: [[-29.2, 7.9], [-28.4, 9.4], [-26, 10.5], [-21, 11.4], [-16, 11.75], [-2, 11.45], [17, 11.75], [24, 11.2], [27.6, 10.2], [29.2, 8.8]], lo: [[-29.2, 3.2], [-26, 2.4], [26, 2.5], [29.2, 4]], hi: [[-29.2, 7.6], [-28, 9], [-24, 10.5], [-16, 11.9], [-8, 12.6], [6, 13], [20, 13.9], [26, 13.6], [28.4, 12.2], [29.2, 10.6]] },
    cab: { nx: 3.7, ny: 3, w: [[-10.5, 8.8], [-3, 9.9], [6, 10.1], [16, 9.7], [26.6, 8]], lo: [[-10.5, 11], [26.6, 12]], hi: [[-10.5, 12.4], [-5, 15.4], [1, 18], [6, 18.8], [12, 18.6], [19.6, 17.4], [24, 15.4], [26.6, 13.2]] },
    header: [.6, 20.4], rail: .2, rear: [.02, .24], pillars: [[5.4, .9]],
    doors: [-6.4, 6, 14.6], handles: [3, 11.8], chromeHandles: false, hood: [-27.6, -10, .2], head: [-28.2, -21.5, .15, .215], tail: [26.2, 28.9, .13, .22], mirror: -4.4, plateY: 6.6,
  });
  k.add(slab([[-6.2, 8.2], [-7, 6.6], [-4.4, 3.4], [4.4, 3.4], [7, 6.6], [6.2, 8.2]], .5), black, 0, 0, -29.6);   // grille
  // Bright wing under the grille, running out toward the lamps.
  for (const s of [1, -1]) {
    const a = box(chrome, 4.1, .4, .4, s * 5.7, 5, -29.55, .15); a.rotation.z = s * .89;
    for (const x of [4.9, 7]) k.add(new THREE.TorusGeometry(.75, .24, 8, 24), tail, s * x, 8.7, 29.25);
    k.add(new THREE.CylinderGeometry(.75, .75, 1.4, 20).rotateX(Math.PI / 2), steel, s * 7, 3.4, 29.1);           // exhausts
  }
  box(chrome, 7.2, .4, .4, 0, 3.45, -29.6, .15); box(chrome, 1.8, 1.3, .3, 0, 6.8, -29.72, .6);
  k.add(patch(cab, 18.6, 22, .23, .77, .45, 8, 20), k.m.paint);                                  // roof spoiler
  box(black, 17.5, 2.4, .9, 0, 4.2, 28.9, .4); box(seam, 5.8, 2.2, .3, 0, 6.6, 29.14, .1);
  box(black, .5, .8, 1.8, 0, 18.3, 16.4, .2);                                                        // antenna fin
}
