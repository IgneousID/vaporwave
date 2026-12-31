// The 4x4: a small model plus an arcade vehicle model with real slip.
// Heading 0 is north (-Z), clockwise positive. World x = east, y = south.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Car {
  constructor() {
    Object.assign(this, { x: 0, y: 0, heading: 0, vx: 0, vy: 0, steer: 0, throttle: 0, speed: 0, slip: 0, load: 0, yaw: 0, pitch: 0, roll: 0, pv: 0, rv: 0 });
    this.model();
  }

  // The part of the footprint that must be flat: a capsule from tail to nose.
  body(l = 18) { const s = Math.sin(this.heading), c = Math.cos(this.heading); return [this.x - s * l, this.y + c * l, this.x + s * l, this.y - c * l]; }

  place(x, y, deg) { Object.assign(this, { x, y, heading: deg * Math.PI / 180, vx: 0, vy: 0, steer: 0, yaw: 0, pitch: 0, roll: 0, pv: 0, rv: 0 }); }

  step(dt, inp, terrain) {
    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    let f = this.vx * s - this.vy * c, l = this.vx * c + this.vy * s;      // forward, sideways
    const f0 = f;

    // Uncut ground ahead of the bumper pushes back, more so the higher it stands.
    const nose = 36 * (f < -2 ? -1 : 1), ahead = terrain.load(this.x + s * nose, this.y - c * nose);
    this.load += (clamp(ahead / 55, 0, 1) - this.load) * (1 - Math.exp(-dt * 6));

    const th = inp.throttle, braking = th * f < 0 && Math.abs(f) > 6;
    this.braking = braking || inp.hand;
    if (braking) f += Math.sign(th) * 420 * Math.abs(th) * dt;
    else f += th * (th > 0 ? 190 : 120) * (inp.boost ? 1.75 : 1) * (1 - .38 * this.load * (inp.boost ? .4 : 1)) * dt;
    const drag = 1.0 + (th === 0 ? .7 : 0) + (inp.hand ? 1.1 : 0) + this.load * .25;
    f *= Math.exp(-drag * dt);
    if (th === 0 && Math.abs(f) < 1.5) f = 0;

    const lock = .62 / (1 + (f / 190) ** 2);
    this.steer += (inp.steer * lock - this.steer) * (1 - Math.exp(-dt * 11));
    const want = f * Math.tan(this.steer) / 37 * (inp.hand ? 1.7 : 1);
    this.yaw += (want - this.yaw) * (1 - Math.exp(-dt * (inp.hand ? 5 : 12)));
    l *= Math.exp(-dt * (inp.hand ? 1.3 : 6.5));

    this.vx = s * f + c * l; this.vy = -c * f + s * l;
    this.heading += this.yaw * dt;
    this.x += this.vx * dt; this.y += this.vy * dt;

    // Neatline: the sheet ends here, so slide along it.
    const n = terrain.map.n, m = 24;
    if (this.x < m) { this.x = m; this.vx = Math.max(0, this.vx); } if (this.x > n - m) { this.x = n - m; this.vx = Math.min(0, this.vx); }
    if (this.y < m) { this.y = m; this.vy = Math.max(0, this.vy); } if (this.y > n - m) { this.y = n - m; this.vy = Math.min(0, this.vy); }

    this.speed = f; this.slip = l;
    const acc = (f - f0) / Math.max(dt, 1e-3);
    // Body roll and dive on a spring.
    this.pv += (clamp(acc / 420, -1, 1) * .09 - this.pitch) * 90 * dt - this.pv * 9 * dt; this.pitch += this.pv * dt;
    this.rv += (clamp(this.yaw * f / 420, -1, 1) * .13 - this.roll) * 90 * dt - this.rv * 9 * dt; this.roll += this.rv * dt;
  }

  pose(dt, time) {
    this.group.position.set(this.x, 0, this.y); this.group.rotation.y = -this.heading;
    const jit = Math.min(1, Math.abs(this.speed) / 120) * this.load;
    this.shell.rotation.set(this.pitch + Math.sin(time * 31) * .008 * jit, 0, this.roll + Math.sin(time * 23) * .012 * jit);
    this.shell.position.y = Math.sin(time * 27) * .35 * jit;
    for (const w of this.wheels) { w.spin.rotation.x -= this.speed * dt / 6.6; if (w.front) w.hub.rotation.y = -this.steer; }
    this.tail.color.setHex(this.braking ? 0xff2a1a : 0x9c1a12); this.tail.emissive.setHex(this.braking ? 0xff1800 : 0);
    this.shadow.position.set(this.x + 4.5, .35, this.y + 5.5); this.shadow.rotation.z = -this.heading;
  }

  model() {
    const mat = (color, roughness = .6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const paint = mat(0xd9dce0, .38, .25), roof = mat(0xf3f4f5, .5), black = mat(0x1b1c1f, .75), glass = mat(0x20262c, .15, .4), rubber = mat(0x141416, .95), steel = mat(0x8a8d92, .4, .6);
    this.tail = mat(0x9c1a12, .4); const lamp = mat(0xfff6dc, .2);
    const g = this.group = new THREE.Group(), sh = this.shell = new THREE.Group(); g.add(sh);
    const box = (m, w, h, d, x, y, z, r = 1, rx = 0) => {
      const b = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), m);
      b.position.set(x, y, z); b.rotation.x = rx; sh.add(b); return b;
    };
    box(black, 19, 4, 52, 0, 6.5, 0, 1.5);                       // chassis
    box(paint, 21.5, 8, 50, 0, 11, 1, 2.2);                      // tub
    box(paint, 18.6, 3.4, 18, 0, 15.6, -15.5, 1.6);              // hood
    box(paint, 8.5, 1, 15, 0, 17.3, -15, .5);                    // hood bulge
    for (const x of [-6.4, 6.4]) { box(black, 2.4, .5, 3.4, x, 17.35, -14.5, .2); box(black, 1, .9, 2, x * 1.42, 17, -21, .3); }
    box(black, 15, .5, 2, 0, 17.4, -7.6, .2);                    // cowl
    box(glass, 18.6, 1, 9.5, 0, 20.6, -4.6, .4, .95);            // windshield
    for (const x of [-4.5, 3.5]) { const w = box(black, 7, .4, .5, x, 18.6, -7, .15); w.rotation.y = .16; }
    box(glass, 20.2, 9, 27, 0, 19, 11.6, 1.6);                   // cabin glass
    box(roof, 20.8, 2.4, 29.4, 0, 24.6, 11, 1.1);                // roof
    for (let i = 0; i < 8; i++) box(roof, .9, .7, 23, -7.7 + i * 2.2, 25.95, 11.2, .3);
    box(black, 20.9, .5, .6, 0, 25.5, 2.6, .2);
    for (const x of [-1, 1]) {
      box(black, 5.4, 2.6, 15, x * 12, 13.4, -17.5, 1.3); box(black, 5.4, 2.6, 14.5, x * 12, 13.4, 16.5, 1.3);   // fenders
      box(black, 2.4, 1.6, 17, x * 12, 6.8, -.5, .7);            // step
      box(black, 3.6, 3, 2, x * 13, 18.6, -5, .8);               // mirror
      box(this.tail, 2, 4, 1.2, x * 9.4, 12.5, 26.2, .4);
      const l = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 1, 20).rotateX(Math.PI / 2), lamp); l.position.set(x * 6.8, 13.4, -24.4); sh.add(l);
    }
    box(black, 25, 3.6, 4, 0, 8.6, -27.6, 1.4); box(steel, 7, 1.6, 2.6, 0, 11, -27.4, .6);    // bumper, winch
    box(black, 23, 3.2, 3, 0, 8.4, 27.4, 1.2);
    const tyre = (w) => {
      const s = new THREE.Group();
      s.add(new THREE.Mesh(new THREE.CylinderGeometry(6.6, 6.6, w, 28).rotateZ(Math.PI / 2), rubber), new THREE.Mesh(new THREE.CylinderGeometry(3.7, 3.7, w + .3, 18).rotateZ(Math.PI / 2), steel));
      for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2, t = new THREE.Mesh(new THREE.BoxGeometry(w * .96, 1, 1.1), rubber); t.position.set(0, Math.cos(a) * 6.7, Math.sin(a) * 6.7); t.rotation.x = a; s.add(t); }
      return s;
    };
    const spare = tyre(4.4); spare.rotation.y = Math.PI / 2; spare.position.set(0, 15, 30.2); sh.add(spare);
    this.wheels = [];
    for (const z of [-17.5, 17]) for (const x of [-11.6, 11.6]) {
      const hub = new THREE.Group(), spin = tyre(5.4); hub.position.set(x, 6.6, z); hub.add(spin); g.add(hub); this.wheels.push({ hub, spin, front: z < 0 });
    }
    // Soft contact shadow, thrown south-east to match the sheet's light.
    const c = document.createElement('canvas'); c.width = 128; c.height = 192; const x = c.getContext('2d');
    x.shadowColor = '#000'; x.shadowBlur = 16; x.shadowOffsetX = 500; x.fillStyle = '#000'; x.beginPath(); x.roundRect(30 - 500, 26, 68, 140, 12); x.fill();
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(128 * .41, 192 * .41), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: .5, depthWrite: false }));
    this.shadow.rotation.order = 'YXZ'; this.shadow.rotation.x = -Math.PI / 2; this.shadow.renderOrder = 2;
  }
}
