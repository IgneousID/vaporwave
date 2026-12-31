// Arcade vehicle model with real slip. The bodywork is in models.js.
// Heading 0 is north (-Z), clockwise positive. World x = east, y = south.
import * as THREE from 'three';
import { CARS, buildCar } from './models.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Car {
  constructor() {
    Object.assign(this, { x: 0, y: 0, heading: 0, vx: 0, vy: 0, steer: 0, throttle: 0, speed: 0, slip: 0, load: 0, yaw: 0, pitch: 0, roll: 0, pv: 0, rv: 0 });
    this.built = {}; this.group = new THREE.Group();
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(128 * .41, 192 * .41), new THREE.MeshBasicMaterial({ transparent: true, opacity: .5, depthWrite: false }));
    this.shadow.rotation.order = 'YXZ'; this.shadow.rotation.x = -Math.PI / 2; this.shadow.renderOrder = 2;
    this.setKind('4x4');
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
    else f += th * (th > 0 ? 190 : 120) * this.spec.power * (inp.boost ? 1.75 : 1) * (1 - .38 * this.load * (inp.boost ? .4 : 1)) * dt;
    const drag = 1.0 + (th === 0 ? .7 : 0) + (inp.hand ? 1.1 : 0) + this.load * .25;
    f *= Math.exp(-drag * dt);
    if (th === 0 && Math.abs(f) < 1.5) f = 0;

    const lock = .62 / (1 + (f / 190) ** 2);
    this.steer += (inp.steer * lock - this.steer) * (1 - Math.exp(-dt * 11));
    const want = f * Math.tan(this.steer) / 37 * this.spec.turn * (inp.hand ? 1.7 : 1);
    this.yaw += (want - this.yaw) * (1 - Math.exp(-dt * (inp.hand ? 5 : 12)));
    l *= Math.exp(-dt * (inp.hand ? 1.3 : 6.5 * this.spec.grip));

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
    this.pv += (clamp(acc / 420, -1, 1) * .09 * this.spec.lean - this.pitch) * 90 * dt - this.pv * 9 * dt; this.pitch += this.pv * dt;
    this.rv += (clamp(this.yaw * f / 420, -1, 1) * .13 * this.spec.lean - this.roll) * 90 * dt - this.rv * 9 * dt; this.roll += this.rv * dt;
  }

  pose(dt, time) {
    this.group.position.set(this.x, 0, this.y); this.group.rotation.y = -this.heading;
    const jit = Math.min(1, Math.abs(this.speed) / 120) * this.load;
    this.shell.rotation.set(this.pitch + Math.sin(time * 31) * .008 * jit, 0, this.roll + Math.sin(time * 23) * .012 * jit);
    this.shell.position.y = Math.sin(time * 27) * .35 * jit;
    for (const w of this.wheels) { w.spin.rotation.x -= this.speed * dt / w.r; if (w.front) w.hub.rotation.y = -this.steer; }
    this.tail.color.setHex(this.braking ? 0xff2a1a : 0xb3160f); this.tail.emissive.setHex(this.braking ? 0xff1800 : 0);
    this.shadow.position.set(this.x + 4.5, .35, this.y + 5.5); this.shadow.rotation.z = -this.heading;
  }

  // Swap the vehicle in place; position, speed and heading carry over.
  setKind(kind) {
    if (!CARS[kind] || kind === this.kind) return;
    this.kind = kind; this.spec = CARS[kind];
    const b = this.built[kind] ||= buildCar(kind);
    this.group.clear(); this.group.add(b.group);
    Object.assign(this, { shell: b.shell, wheels: b.wheels, tail: b.tail });
    // Soft contact shadow, thrown south-east to match the sheet's light.
    const [w, h] = this.spec.shadow, c = document.createElement('canvas'); c.width = 128; c.height = 192; const x = c.getContext('2d');
    x.shadowColor = '#000'; x.shadowBlur = 16; x.shadowOffsetX = 500; x.fillStyle = '#000'; x.beginPath(); x.roundRect(64 - w / 2 - 500, 96 - h / 2, w, h, 12); x.fill();
    this.shadow.material.map?.dispose(); this.shadow.material.map = new THREE.CanvasTexture(c); this.shadow.material.needsUpdate = true;
  }
  paint(kind, hex) { (this.built[kind] ||= buildCar(kind)).paint.color.set(hex); }
}
