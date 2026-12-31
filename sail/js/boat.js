// A small sloop: hull, rig and a simple but real sailing model. Heading 0 is north (-Z), clockwise.
// `wind` is the bearing the wind blows from. The boat cannot sail closer than about 35 degrees to it.
import * as THREE from 'three';
import { curve, skin, patch } from '../../topo/js/models.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), RAD = Math.PI / 180;
export const NO_GO = 35;
// Share of top speed by angle off the wind.
const plain = curve([[0, 0], [30, .02], [38, .42], [50, .74], [70, .93], [100, 1], [130, .86], [180, .6]]);
const kite = curve([[0, 0], [70, .1], [90, .8], [110, 1.35], [145, 1.42], [180, 1.15]]);
const TOP = 66;

export class Boat {
  constructor() {
    Object.assign(this, { x: 0, y: 0, heading: 0, vx: 0, vy: 0, speed: 0, yaw: 0, rudder: 0, heel: 0, hv: 0, side: 1, boom: 20, fill: 0, spin: 0, wind: 235, off: 90, aground: 0, spec: { half: 5 } });
    this.model();
  }
  keel() { const s = Math.sin(this.heading), c = Math.cos(this.heading); return [this.x - s * 13, this.y + c * 13, this.x + s * 15, this.y - c * 15]; }
  place(x, y, deg) { Object.assign(this, { x, y, heading: deg * RAD, vx: 0, vy: 0, speed: 0, yaw: 0, rudder: 0, heel: 0, hv: 0, spin: 0, aground: 0 }); }

  step(dt, inp, water) {
    const rel = wrap(this.wind * RAD - this.heading), off = Math.abs(rel) / RAD; this.off = off;
    const drive = Math.max(0, inp.throttle), back = Math.max(0, -inp.throttle), up = inp.boost && drive > 0 ? 1 : 0;
    this.spin += (up - this.spin) * (1 - Math.exp(-dt * 3.2));
    const power = plain(off) * (1 - this.spin) + kite(off) * this.spin;
    this.fill += (clamp(power * 2.4, 0, 1) * (drive ? 1 : .25) - this.fill) * (1 - Math.exp(-dt * 4));
    const s = Math.sin(this.heading), c = Math.cos(this.heading); let f = this.vx * s - this.vy * c, l = this.vx * c + this.vy * s;
    const goal = drive ? Math.max(TOP * power * drive, 9 * drive) : back ? -14 * back : 0;       // sculling with the rudder gets you out of irons
    f += (goal - f) * (1 - Math.exp(-dt * (drive ? (goal > f ? .75 : .5) : back ? 1.5 : .32)));
    l *= Math.exp(-dt * 2.6);
    this.rudder += (inp.steer - this.rudder) * (1 - Math.exp(-dt * 7));
    const want = this.rudder * (.35 + 1.25 * Math.min(1, Math.abs(f) / 45)) * (f < -2 ? -1 : 1) * (inp.hand ? 1.5 : 1);
    if (inp.hand) f *= Math.exp(-dt * .9);
    this.yaw += (want - this.yaw) * (1 - Math.exp(-dt * 3.6)); this.heading += this.yaw * dt;
    const s2 = Math.sin(this.heading), c2 = Math.cos(this.heading); this.vx = s2 * f + c2 * l; this.vy = -c2 * f + s2 * l;
    this.x += this.vx * dt; this.y += this.vy * dt;
    // Shore: three round fenders along the hull, pushed back out along the slope of the shore-distance field.
    this.aground = Math.max(0, this.aground - dt);
    for (const u of [13, 0, -10]) {
      const x = this.x + s2 * u, y = this.y - c2 * u, d = water.dist(x, y); if (d >= 5) continue;
      let gx = water.dist(x + 1.5, y) - water.dist(x - 1.5, y), gy = water.dist(x, y + 1.5) - water.dist(x, y - 1.5); const g = Math.hypot(gx, gy); if (g < .05) continue; gx /= g; gy /= g;
      this.x += gx * (5 - d) * .5; this.y += gy * (5 - d) * .5;
      const into = this.vx * gx + this.vy * gy; if (into < 0) { this.vx -= gx * into * 1.15; this.vy -= gy * into * 1.15; if (into < -9) this.aground = 1.6; }
      this.heading += (u > 0 ? 1 : u < 0 ? -1 : 0) * (gx * c2 + gy * s2) * dt * 1.6;
    }
    const n = water.map.n, m = 18;
    if (this.x < m) { this.x = m; this.vx = Math.max(0, this.vx); } if (this.x > n - m) { this.x = n - m; this.vx = Math.min(0, this.vx); }
    if (this.y < m) { this.y = m; this.vy = Math.max(0, this.vy); } if (this.y > n - m) { this.y = n - m; this.vy = Math.min(0, this.vy); }
    this.speed = this.vx * s2 - this.vy * c2;
    // Sails fill on the side away from the wind and the hull leans with them.
    if (off > 3 && off < 176) this.side += ((rel > 0 ? -1 : 1) - this.side) * (1 - Math.exp(-dt * 4.5));
    this.boom += (clamp((off - 18) * .5, 6, 82) - this.boom) * (1 - Math.exp(-dt * 4));
    const lean = this.side * this.fill * Math.sin(Math.min(off, 150) * RAD) * (.38 + .1 * this.spin);
    this.hv += ((lean - this.heel) * 26 - this.hv * 5) * dt; this.heel += this.hv * dt;
  }

  pose(dt, t, relief) {
    this.root.position.set(this.x, (relief ? Math.sin(t * 1.3) * .4 : 0), this.y); this.root.rotation.y = -this.heading;
    this.tilt.rotation.set(Math.sin(t * 1.7) * .018 - Math.abs(this.speed) * .0004, 0, -this.heel);
    const luff = 1 - this.fill, flap = Math.sin(t * 17) * .3 * luff;
    this.boomG.rotation.y = this.side * this.boom * RAD + flap * .2; this.main.scale.x = this.side * (.4 + .6 * this.fill) + flap;
    const j = 1 - this.spin; this.jibG.visible = j > .1; this.jibG.scale.setScalar(Math.max(.01, j)); this.jib.scale.x = this.side * (.4 + .6 * this.fill) * (.6 + this.boom / 70) + flap;
    this.kite.visible = this.spin > .03; this.kite.scale.set(this.spin, this.spin, this.spin * (1 + Math.sin(t * 3) * .04)); this.kite.rotation.y = this.side * -.35;
    this.tiller.rotation.y = this.rudder * .5; this.crew.position.x = -this.side * 3.1 * clamp(Math.abs(this.heel) * 3 + .4, 0, 1);
    this.flag.rotation.y = this.heading - (this.wind + 180) * RAD + Math.sin(t * 9) * .12;
  }

  model() {
    const std = (color, roughness = .6) => new THREE.MeshStandardMaterial({ color, roughness, side: THREE.DoubleSide });
    this.hullMat = std('#f6f4ee', .35); this.kiteMat = std('#d8432f', .8); this.kiteAlt = std('#fbf7ea', .8); this.sailMat = std('#fffdf4', .85);
    // Daylight comes through sailcloth, so the shaded side still glows.
    for (const m of [this.sailMat, this.kiteMat, this.kiteAlt]) { m.emissive = m.color; m.emissiveIntensity = .42; }
    const teak = std('#b98550', .75), dark = std('#23303a', .4), metal = std('#c9ced2', .35), navy = std('#1f3a5c', .5), coat = std('#e9b32a', .8), skinTone = std('#8d5f42', .8);
    const root = this.root = new THREE.Group(), tilt = this.tilt = new THREE.Group(); root.add(tilt);
    const add = (g, m, x = 0, y = 0, z = 0, to = tilt) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); to.add(o); return o; }, box = (w, h, d, m, x, y, z, to) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z, to);
    const hull = skin({ nx: 2.6, ny: 5, w: [[-18, .25], [-15, 1.9], [-10, 3.9], [-3, 5.2], [5, 5.4], [12, 4.6], [16, 3.8]], lo: [[-18, 2.4], [-14, -.4], [0, -1.4], [12, -.4], [16, 1]], hi: [[-18, 5], [-6, 4.1], [4, 3.8], [16, 4.2]] });
    add(patch(hull, -18, 16, 0, 1, 0, 40, 36, true), this.hullMat);
    add(patch(hull, -17, 15.4, .13, .87, .07, 30, 20), teak);
    for (const u of [v => v, v => 1 - v]) add(patch(hull, -17.4, 15.8, u(.065), u(.1), .1, 30, 3), navy);       // sheer stripe
    const cabin = skin({ nx: 3.4, ny: 3.4, w: [[-9, 1.6], [-6, 2.6], [1.5, 3]], lo: [[-9, 3.8], [1.5, 3.4]], hi: [[-9, 4.5], [-6, 5.7], [1.5, 6.2]] });
    add(patch(cabin, -9, 1.5, 0, 1, 0, 16, 18, true), this.hullMat); for (const u of [v => v, v => 1 - v]) add(patch(cabin, -5.6, .2, u(.1), u(.22), .06, 8, 4), dark);
    box(5, .3, 9.6, dark, 0, 3.95, 7.6); for (const x of [-2.9, 2.9]) box(1, .9, 10, teak, x, 4.3, 7.6); box(6.6, .9, .8, teak, 0, 4.3, 12.8);
    this.tiller = new THREE.Group(); this.tiller.position.set(0, 5, 14.6); tilt.add(this.tiller); box(.35, .35, 6, teak, 0, .2, -3, this.tiller); box(.5, 5, 1.8, navy, 0, -2.6, 1.4, this.tiller);
    // Rig.
    const M = [0, -3.4], TOPY = 43, stick = (a, b, r, m, to = tilt) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), o = add(new THREE.CylinderGeometry(r, r, A.distanceTo(B), 8), m, 0, 0, 0, to); o.position.copy(A).add(B).multiplyScalar(.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.sub(A).normalize()); return o; };
    stick([0, 4, M[1]], [0, TOPY, M[1]], .32, metal); stick([0, 5, -17.6], [0, 37, M[1]], .09, metal); stick([0, 4.3, 15.8], [0, TOPY, M[1]], .09, metal);
    for (const s of [1, -1]) { stick([s * 5, 4, -2], [0, 36, M[1]], .08, metal); stick([s * 2.4, 24, M[1]], [0, 24, M[1]], .16, metal); }
    const sheet = (nu, nv, fn, mat) => { const p = [], ix = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) p.push(...fn(i / nu, j / nv)); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const o = j * (nu + 1) + i; ix.push(o, o + 1, o + nu + 1, o + 1, o + nu + 2, o + nu + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return new THREE.Mesh(g, mat); };
    // Sails are cut for the starboard side; x is scaled by the tack, so they pass through flat as they swap over.
    const belly = u => Math.sin(Math.PI * u ** .75);
    this.boomG = new THREE.Group(); this.boomG.position.set(0, 0, M[1]); tilt.add(this.boomG); stick([0, 8, .3], [0, 8, 16.4], .3, metal, this.boomG);
    this.main = sheet(12, 18, (u, v) => { const c = 15.6 * (1 - v) ** .78 + .6; return [belly(u) * c * .13 + u * v * 2.6, 8.4 + v * 33.6, .4 + u * c]; }, this.sailMat); this.boomG.add(this.main);
    this.jibG = new THREE.Group(); tilt.add(this.jibG);
    this.jib = sheet(10, 16, (u, v) => { const c = 14.4 * (1 - v), z = -17.4 + v * 13.6; return [(belly(u) * c * .16 + u * (1 - v) * 3.4), 5.6 + v * 30.6 + u * (1 - v) * 1.6, z + u * c]; }, this.sailMat); this.jibG.add(this.jib);
    this.kite = new THREE.Group(); this.kite.position.set(0, 0, M[1]); tilt.add(this.kite);
    for (let k = 0; k < 5; k++) this.kite.add(sheet(4, 16, (u, v) => { const a = (k + u) / 5 * 2 - 1, w = 13 * Math.sin(Math.PI * (.16 + .84 * v) ** .8) ** .8 + .1, b = Math.sin(Math.PI * Math.min(1, v * .92 + .08)); return [a * w, 40 - (1 - v) * 31, -5 - (1 - v) * 9 - (1 - a * a) * 9 * b - 3 * b]; }, k % 2 ? this.kiteAlt : this.kiteMat));
    this.flag = new THREE.Group(); this.flag.position.set(0, TOPY + .4, M[1]); tilt.add(this.flag); box(.15, 1.3, 4, this.kiteMat, 0, 0, -2, this.flag);
    this.crew = new THREE.Group(); this.crew.position.set(2, 4.8, 9.4); tilt.add(this.crew); add(new THREE.CapsuleGeometry(1.05, 1.7, 4, 10), coat, 0, 1.6, 0, this.crew); add(new THREE.SphereGeometry(.85, 14, 10), skinTone, 0, 4, 0, this.crew); add(new THREE.CylinderGeometry(.95, 1, .5, 14), navy, 0, 4.6, 0, this.crew);
  }
}
