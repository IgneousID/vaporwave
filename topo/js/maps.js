// The "My maps" window: find a place, frame it, build it, and manage what is saved.
import { findPlace, survey, tile, project, unproject, mapId, coordName, MAX_LAT } from './survey.js';
import { openStore } from './store.js';

const $ = s => document.querySelector(s);
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

export class Maps {
  // openPack(pack): show a map. current(): id of the map on screen. store: where maps are kept. build: makes a pack.
  constructor({ openPack, current, store, build = survey, noun = 'map', missing = 'Water, roads and names did not load, so this map has contours only.', at = { lat: 46.5763, lon: 7.9904 } }) {
    Object.assign(this, { openPack, current, store, noun, missing, builder: build, at, z: 10, place: '', busy: null, tiles: new Map() });
    this.box = $('#maps'); this.pick = $('#pick');
    $('#maps-open').addEventListener('click', () => this.show());
    $('#maps-close').addEventListener('click', () => this.box.close());
    this.box.addEventListener('close', () => { this.busy?.abort(); });
    $('#find').addEventListener('submit', e => { e.preventDefault(); this.find($('#q').value); });
    $('#build').addEventListener('submit', e => { e.preventDefault(); this.busy ? this.busy.abort() : this.build({ ...this.at, name: $('#mapname').value.trim(), place: this.place }); });
    this.controls();
  }
  show() { this.box.showModal(); this.note(''); this.refresh(); this.draw(); }
  note(t, bad) { const n = $('#maps-note'); n.textContent = t; n.classList.toggle('bad', !!bad); }

  // ---------- find and frame ----------
  async find(q) {
    if (!q.trim()) return;
    const hits = $('#hits'); hits.replaceChildren(); this.note('Searching…');
    const mine = this.asking = Symbol();
    try {
      const found = await findPlace(q); if (mine !== this.asking) return;
      this.note(found.length ? '' : 'No place found. Check the spelling, or enter a latitude and longitude such as 43.74, -110.80.', !found.length);
      if (found.length) this.go(found[0]);
      if (found.length > 1) hits.append(...found.map((p, i) => el('li', {}, el('button', {
        type: 'button', ariaPressed: String(!i), textContent: [p.name, p.place].filter(Boolean).join(', '),
        onclick: e => { this.go(p); for (const b of hits.querySelectorAll('button')) b.ariaPressed = String(b === e.currentTarget); },
      }))));
    } catch (err) { if (mine === this.asking) { console.warn(err); this.note('Search did not respond. Try again, or enter a latitude and longitude such as 43.74, -110.80.', true); } }
  }
  go(p) { this.at = { lat: p.lat, lon: p.lon }; this.place = p.place; $('#mapname').value = p.name; this.z = 10; this.move(0, 0); }
  move(dx, dy) {
    const [x, y] = project(this.at.lat, this.at.lon, this.z), [lat, lon] = unproject(x + dx, y + dy, this.z);
    this.at = { lat: Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)), lon: ((lon + 540) % 360) - 180 }; this.draw();
  }
  zoom(d) { this.z = Math.max(4, Math.min(11, this.z + d)); this.draw(); }
  controls() {
    const c = this.pick; let last = null, wheel = 0;
    c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); last = [e.clientX, e.clientY]; });
    c.addEventListener('pointermove', e => { if (last) { this.move(last[0] - e.clientX, last[1] - e.clientY); last = [e.clientX, e.clientY]; } });
    for (const t of ['pointerup', 'pointercancel']) c.addEventListener(t, () => { last = null; });
    c.addEventListener('wheel', e => { e.preventDefault(); wheel += e.deltaY; if (Math.abs(wheel) > 80) { this.zoom(wheel < 0 ? 1 : -1); wheel = 0; } }, { passive: false });
    c.addEventListener('keydown', e => {
      const m = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] }[e.key];
      if (m) this.move(...m); else if (e.key === '+' || e.key === '=') this.zoom(1); else if (e.key === '-') this.zoom(-1); else return;
      e.preventDefault();
    });
    $('#zin').addEventListener('click', () => this.zoom(1)); $('#zout').addEventListener('click', () => this.zoom(-1));
    addEventListener('resize', () => this.box.open && this.draw());
  }
  draw() {
    const c = this.pick, w = c.clientWidth, h = c.clientHeight, r = Math.min(2, devicePixelRatio || 1); if (!w) return;
    c.width = w * r; c.height = h * r;
    const g = c.getContext('2d'); g.scale(r, r); g.fillStyle = '#e4e2d4'; g.fillRect(0, 0, w, h);
    const [x, y] = project(this.at.lat, this.at.lon, this.z), L = x - w / 2, T = y - h / 2;
    for (let ty = Math.floor(T / 256); ty * 256 < T + h; ty++) for (let tx = Math.floor(L / 256); tx * 256 < L + w; tx++) {
      const t = this.shade(this.z, tx, ty); if (t) g.drawImage(t, Math.round(tx * 256 - L), Math.round(ty * 256 - T));
    }
    const s = 1024 / 2 ** (13 - this.z), a = (w - s) / 2, b = (h - s) / 2;
    g.fillStyle = 'rgb(30 28 20 / .28)'; g.beginPath(); g.rect(0, 0, w, h); g.rect(a, b, s, s); g.fill('evenodd');
    g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeRect(a, b, s, s); g.strokeStyle = '#a4482f'; g.lineWidth = 2; g.strokeRect(a, b, s, s);
    $('#at').textContent = `${this.at.lat.toFixed(4)}, ${this.at.lon.toFixed(4)}`;
    $('#mapname').placeholder = coordName(this.at.lat, this.at.lon);
  }
  // Shaded relief straight from the elevation tiles, so the picker needs no other map service.
  shade(z, x, y) {
    const k = `${z}/${x}/${y}`;
    if (this.tiles.has(k)) return this.tiles.get(k);
    if (this.tiles.size > 150) this.tiles.delete(this.tiles.keys().next().value);
    this.tiles.set(k, null);
    tile(z, x, y).then(e => {
      const c = document.createElement('canvas'); c.width = c.height = 256;
      const g = c.getContext('2d'), im = g.createImageData(256, 256), m = 312000 / 2 ** z;      // metres across two pixels, roughly
      for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
        const o = j * 256 + i, v = e[o], d = (e[j * 256 + Math.min(255, i + 1)] - e[j * 256 + Math.max(0, i - 1)] + e[Math.min(255, j + 1) * 256 + i] - e[Math.max(0, j - 1) * 256 + i]) / m;
        const s = 1 + Math.max(-.4, Math.min(.14, d * .9)), f = Math.max(0, Math.min(1, v / 3200)), rgb = v <= 0 ? [166, 211, 223] : [200 + 48 * f, 222 + 20 * f, 190 + 42 * f];
        for (let q = 0; q < 3; q++) im.data[o * 4 + q] = rgb[q] * (v <= 0 ? 1 : s); im.data[o * 4 + 3] = 255;
      }
      g.putImageData(im, 0, 0); this.tiles.set(k, c); if (z === this.z && this.box.open) this.draw();
    }).catch(() => { this.tiles.delete(k); });
    return null;
  }

  // ---------- build, save, open ----------
  // Shared by the form, the "get details" button and shared links.
  async make(spec, step, signal) {
    const pack = await this.builder(spec, step, signal); let saved = true;
    try { await this.store.save(pack); } catch (err) { console.warn(err); saved = false; }
    return { pack, saved };
  }
  async build(spec) {
    const job = this.busy = new AbortController(), go = $('#build-go'); go.textContent = 'Cancel';
    try {
      const { pack, saved } = await this.make(spec, t => job.signal.aborted || this.note(t), job.signal);
      if (job.signal.aborted) return;
      this.openPack(pack);
      const why = [pack.meta.partial && `${this.missing} Choose Get details in the list to try again.`, !saved && `This browser would not save the ${this.noun}. It stays open until you leave the page.`].filter(Boolean);
      if (why.length) { this.note(why.join(' '), true); this.refresh(); } else { this.busy = null; this.box.close(); }
    } catch (err) {
      if (job.signal.aborted) this.note('Cancelled.');
      else { console.error(err); this.note(err.advice || 'Elevation did not load. Check your connection and try again.', true); }
    } finally { if (this.busy === job) this.busy = null; go.textContent = `Build and save ${this.noun}`; }
  }
  async refresh() {
    const ul = $('#saved'); let items = [];
    try { items = await this.store.list(); } catch { /* storage blocked: nothing to list */ }
    $('#saved-none').hidden = !!items.length;
    ul.replaceChildren(...items.map(m => {
      const del = el('button', { type: 'button', textContent: 'Delete', ariaLabel: `Delete ${m.title}` });
      del.onclick = async () => {
        if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'Confirm delete'; del.ariaLabel = `Confirm delete ${m.title}`; return; }
        try { await this.store.remove(m.id); this.refresh(); } catch { this.note(`That ${this.noun} could not be deleted. Try again.`, true); }
      };
      del.onblur = () => { delete del.dataset.sure; del.textContent = 'Delete'; del.ariaLabel = `Delete ${m.title}`; };
      const open = el('button', { type: 'button', className: 'open' }, el('b', { textContent: m.title }), el('span', { textContent: m.place || `${m.lat.toFixed(2)}, ${m.lon.toFixed(2)}` }));
      if (m.id === this.current()) open.setAttribute('aria-current', 'true');
      open.onclick = async () => {
        try { const p = await this.store.load(m.id); if (!p) throw new Error('missing'); this.openPack(p); this.box.close(); } catch { this.note(`That ${this.noun} could not be opened. Build it again.`, true); }
      };
      const row = el('li', {}, open);
      if (m.partial) row.append(el('button', { type: 'button', textContent: 'Get details', onclick: () => this.busy || this.build({ lat: m.lat, lon: m.lon, name: m.title, place: m.place }) }));
      row.append(del); return row;
    }));
  }
}

// ---------- links ----------
export const linkFor = m => '#' + new URLSearchParams({ at: `${m.lat.toFixed(4)},${m.lon.toFixed(4)}`, name: m.title, ...(m.place && { in: m.place }) });
export function readLink(hash) {
  const p = new URLSearchParams(hash.slice(1)), m = (p.get('at') || '').match(/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);
  if (!m || Math.abs(+m[1]) > MAX_LAT || Math.abs(+m[2]) > 180) return null;
  return { id: mapId(+m[1], +m[2]), lat: +m[1], lon: +m[2], name: (p.get('name') || '').slice(0, 60), place: (p.get('in') || '').slice(0, 60) };
}
export const store = openStore('topo-drive');
