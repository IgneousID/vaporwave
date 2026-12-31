// Keyboard, gamepad, and a drag/touch stick, merged into one set of controls.
const KEYS = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'hand', ShiftLeft: 'boost', ShiftRight: 'boost' };
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export class Input {
  constructor(surface, stickEl, pads, onKey) {
    this.k = {}; this.pad = {}; this.stick = null; this.used = false; this.edge = {};
    const typing = e => e.target.closest?.('button, a, select') && (e.code === 'Space');
    addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]') || e.target.matches?.('input')) return;
      const k = KEYS[e.code];
      if (k) { if (typing(e)) return; this.k[k] = true; this.used = true; e.preventDefault(); }
      else if (!e.repeat) onKey(e.code);
    });
    addEventListener('keyup', e => { const k = KEYS[e.code]; if (k) this.k[k] = false; });
    const drop = () => { this.k = {}; this.pad = {}; this.end(); };
    addEventListener('blur', drop); document.addEventListener('visibilitychange', () => document.hidden && drop());

    this.el = stickEl;
    surface.addEventListener('pointerdown', e => {
      if (this.stick || e.button) return;
      surface.setPointerCapture(e.pointerId); this.used = true;
      this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; this.draw();
    });
    surface.addEventListener('pointermove', e => {
      const s = this.stick; if (!s || s.id !== e.pointerId) return;
      s.dx = e.clientX - s.x; s.dy = e.clientY - s.y;
      const l = Math.hypot(s.dx, s.dy); if (l > 62) { s.dx *= 62 / l; s.dy *= 62 / l; }
      this.draw();
    });
    for (const t of ['pointerup', 'pointercancel']) surface.addEventListener(t, e => this.stick?.id === e.pointerId && this.end());
    surface.addEventListener('contextmenu', e => e.preventDefault());
    for (const b of pads) {
      b.addEventListener('pointerdown', e => { b.setPointerCapture(e.pointerId); this.pad[b.dataset.pad] = true; this.used = true; });
      for (const t of ['pointerup', 'pointercancel']) b.addEventListener(t, () => { this.pad[b.dataset.pad] = false; });
      b.addEventListener('contextmenu', e => e.preventDefault());
    }
    this.onKey = onKey;
  }
  end() { this.stick = null; this.el.hidden = true; }
  draw() {
    const s = this.stick; this.el.hidden = false;
    this.el.style.transform = `translate(${s.x}px,${s.y}px)`; this.el.firstElementChild.style.transform = `translate(${s.dx}px,${s.dy}px)`;
  }

  // The stick points where you want to go on screen; the car steers itself round to it.
  read(car, camYaw) {
    const k = this.k, p = this.pad;
    let throttle = (k.up ? 1 : 0) - (k.down || p.back ? 1 : 0), steer = (k.right ? 1 : 0) - (k.left ? 1 : 0);
    let hand = !!(k.hand || p.hand), boost = !!(k.boost || p.boost);
    if (this.stick) {
      const { dx, dy } = this.stick, m = Math.min(1, Math.hypot(dx, dy) / 56);
      if (m > .16) {
        const diff = wrap(Math.atan2(dx, -dy) + camYaw - car.heading), back = p.back ? -1 : 1;
        steer = Math.max(-1, Math.min(1, diff * 2)) * back;
        if (!p.back) throttle = m * (Math.abs(diff) > 1.6 ? .6 : 1);
      }
    }
    const g = [...(navigator.getGamepads?.() || [])].find(Boolean);
    if (g) {
      const dz = v => Math.abs(v) < .14 ? 0 : v, b = i => g.buttons[i]?.value || 0;
      const gs = dz(g.axes[0] || 0) + b(15) - b(14), gt = b(7) - b(6);
      if (gs) steer = Math.max(-1, Math.min(1, gs)); if (gt) throttle = gt;
      hand ||= b(0) > .5; boost ||= b(5) > .5 || b(1) > .5;
      if (gs || gt || b(0)) this.used = true;
      for (const [i, code] of [[3, 'KeyV'], [9, 'KeyR'], [8, 'KeyM'], [2, 'KeyC']]) { const on = b(i) > .5; if (on && !this.edge[i]) this.onKey(code); this.edge[i] = on; }
    }
    return { throttle, steer, hand, boost };
  }
}
