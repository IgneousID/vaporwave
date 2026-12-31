// Buoys and lighthouses from the chart data, plus orange race marks where a chart has few of its own.
import * as THREE from 'three';

const COLORS = { red: '#c62d25', green: '#1f8a4c', yellow: '#e8b31b', white: '#f2f0e6', race: '#f26a1b' };
export class Marks {
  constructor(water) { this.water = water; this.group = new THREE.Group(); this.list = []; }
  setMap(map) {
    this.group.clear(); this.list = []; const W = this.water, near = (x, y, r) => this.list.some(m => Math.hypot(m.x - x, m.y - y) < r);
    for (const m of map.meta.marks) {
      if (m.k === 'light') { this.tower(m, map); continue; }
      if (W.dist(m.x, m.y) > 5 && !near(m.x, m.y, 14)) this.list.push({ ...m });
    }
    // Race marks: open water, well spread.
    const n = map.n, spots = []; for (let y = 60; y < n - 60; y += 20) for (let x = 60; x < n - 60; x += 20) if (W.dist(x, y) > 24) spots.push([x, y, Math.abs(Math.sin(x * 12.9 + y * 78.2))]);
    spots.sort((a, b) => a[2] - b[2]); let k = 0; for (const r of [190, 130, 90]) for (const [x, y] of spots) if (this.list.length < 9 && !near(x, y, r) && Math.hypot(x - W.start[0], y - W.start[1]) > 60) this.list.push({ k: 'buoy', c: 'race', x, y, t: `Race mark ${++k}` });
    for (const m of this.list) {
      const g = m.g = new THREE.Group(), body = new THREE.MeshStandardMaterial({ color: COLORS[m.c], roughness: .55 }), add = (geo, y, mat = body) => { const o = new THREE.Mesh(geo, mat); o.position.y = y; g.add(o); };
      if (m.c === 'race') { add(new THREE.CylinderGeometry(2.3, 2.8, 6, 18), 3); add(new THREE.CylinderGeometry(2.62, 2.72, 1.6, 18), 3.4, new THREE.MeshStandardMaterial({ color: '#fff' })); }
      else { add(new THREE.CylinderGeometry(3, 2.6, 1.8, 20), .9); add(m.c === 'red' ? new THREE.ConeGeometry(1.9, 6, 16) : new THREE.CylinderGeometry(1.5, 1.8, 5.4, 16), 4.6); add(new THREE.SphereGeometry(.6, 10, 8), 8.2, new THREE.MeshStandardMaterial({ color: '#fff7cf' })); }
      m.flag = new THREE.Mesh(new THREE.BoxGeometry(.2, 2.4, 4.2), new THREE.MeshStandardMaterial({ color: '#f0c419' })); m.flag.position.set(0, 10, 2.1); m.flag.visible = false; g.add(m.flag);
      g.position.set(m.x, 0, m.y); m.tilt = 0; m.tv = 0; m.dir = 0; m.done = false; this.group.add(g);
    }
  }
  tower(m, map) {
    const g = new THREE.Group(), white = new THREE.MeshStandardMaterial({ color: '#fbfaf3', roughness: .6 }), red = new THREE.MeshStandardMaterial({ color: '#b52a22', roughness: .6 }), lamp = new THREE.MeshStandardMaterial({ color: '#ffe9a0', emissive: '#ffcf4a', emissiveIntensity: .7 });
    const add = (geo, mat, y) => { const o = new THREE.Mesh(geo, mat); o.position.y = y; g.add(o); };
    add(new THREE.CylinderGeometry(1.9, 2.8, 12, 20), white, 6); add(new THREE.CylinderGeometry(2.27, 2.55, 3, 20), red, 4.6); add(new THREE.CylinderGeometry(2.5, 2.5, .5, 20), red, 12.2); add(new THREE.CylinderGeometry(1.3, 1.3, 2.2, 14), lamp, 13.5); add(new THREE.ConeGeometry(1.9, 1.7, 20), red, 15.4);
    g.position.set(m.x, 0, m.y); g.userData.ft = Math.max(0, map.e[(m.y | 0) * map.n + (m.x | 0)]); this.group.add(g);
  }
  get done() { return this.list.filter(m => m.done).length; }
  // Returns the mark just rounded, if any.
  update(dt, boat, t, relief, landK) {
    let hit = null;
    for (const o of this.group.children) if (o.userData.ft !== undefined) o.position.y = o.userData.ft * landK * relief;
    for (const m of this.list) {
      const dx = m.x - boat.x, dy = m.y - boat.y, d = Math.hypot(dx, dy);
      if (d < 26 && !m.done) { m.done = true; m.flag.visible = true; hit = m; }
      if (d < 9) { m.tv += Math.min(60, Math.hypot(boat.vx, boat.vy)) * .12 * dt * 10; m.dir = Math.atan2(dx, dy); }
      m.tv += (-m.tilt * 22 - m.tv * 1.4) * dt; m.tilt = Math.max(-1, Math.min(1, m.tilt + m.tv * dt));
      m.g.rotation.set(Math.cos(m.dir) * m.tilt + Math.sin(t * 1.4 + m.x) * .07, 0, -Math.sin(m.dir) * m.tilt + Math.cos(t * 1.1 + m.y) * .07);
      m.flag.rotation.y = -(boat.wind + 180) * Math.PI / 180 + Math.PI + Math.sin(t * 8 + m.x) * .15;
    }
    return hit;
  }
}
