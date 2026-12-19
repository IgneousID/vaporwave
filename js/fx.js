// fx.js: small interactions on the text windows.
//  - Drag any window by its title bar (mouse only). Double-click the bar to send it home.
//  - Project cards tilt toward the cursor with a holographic sheen.
//  - Secret: type "aesthetic" (or triple-click the name) for ａｅｓｔｈｅｔｉｃ mode.

const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wins = [...document.querySelectorAll('.win')];
let topZ = 5;

// ---------- Draggable windows ----------
if (fine) {
  wins.forEach((win) => {
    const bar = win.querySelector('.win-bar');
    if (!bar) return;
    let start = null;
    let dragged = false;
    const pos = { x: 0, y: 0 };

    bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      start = { x: e.clientX - pos.x, y: e.clientY - pos.y, ox: e.clientX, oy: e.clientY };
      dragged = false;
      bar.setPointerCapture(e.pointerId);
    });
    bar.addEventListener('pointermove', (e) => {
      if (!start) return;
      if (!dragged && Math.hypot(e.clientX - start.ox, e.clientY - start.oy) < 4) return;
      if (!dragged) {
        dragged = true;
        win.classList.add('moving');
        win.classList.remove('returning', 'tilting');
        win.style.zIndex = ++topZ;
      }
      pos.x = e.clientX - start.x;
      pos.y = e.clientY - start.y;
      win.style.setProperty('--dx', `${pos.x}px`);
      win.style.setProperty('--dy', `${pos.y}px`);
    });
    const end = () => {
      start = null;
      win.classList.remove('moving');
      win.classList.toggle('moved', pos.x !== 0 || pos.y !== 0);
    };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
    // A drag should not also count as a click on the card.
    win.addEventListener('click', (e) => { if (dragged) { e.stopPropagation(); dragged = false; } }, true);
    bar.addEventListener('dblclick', () => {
      pos.x = pos.y = 0;
      win.classList.add('returning');
      win.classList.remove('moved');
      win.style.setProperty('--dx', '0px');
      win.style.setProperty('--dy', '0px');
      setTimeout(() => win.classList.remove('returning'), 600);
    });
  });
}

// ---------- Holographic tilt on project cards ----------
if (fine && !reduce) {
  document.querySelectorAll('.card').forEach((card) => {
    card.addEventListener('pointermove', (e) => {
      if (card.classList.contains('moving')) return;
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      card.classList.add('tilting');
      card.style.setProperty('--ry', `${(x - 0.5) * 9}deg`);
      card.style.setProperty('--rx', `${(0.5 - y) * 7}deg`);
      card.style.setProperty('--mx', `${x * 100}%`);
      card.style.setProperty('--my', `${y * 100}%`);
    });
    card.addEventListener('pointerleave', () => {
      card.classList.remove('tilting');
      card.style.setProperty('--rx', '0deg');
      card.style.setProperty('--ry', '0deg');
    });
  });
}

// ---------- ａｅｓｔｈｅｔｉｃ mode ----------
const WORD = 'aesthetic';
const wide = (str) => [...str].map((ch) => {
  const c = ch.charCodeAt(0);
  if (c === 32) return '\u3000';
  return c > 32 && c < 127 ? String.fromCharCode(c + 0xfee0) : ch;
}).join('');
const targets = [...document.querySelectorAll('h1, .card h3, .kicker')];
const originals = new Map();
let on = false;
let toast = null;

function textNodes(el) {
  const out = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) out.push(walk.currentNode);
  return out;
}

function setAesthetic(next) {
  on = next;
  document.documentElement.classList.toggle('aesthetic', on);
  targets.forEach((el) => textNodes(el).forEach((n) => {
    if (on) { originals.set(n, n.nodeValue); n.nodeValue = wide(n.nodeValue); }
    else if (originals.has(n)) n.nodeValue = originals.get(n);
  }));
  window.dispatchEvent(new CustomEvent('vw:aesthetic', { detail: on }));
  showToast(on ? 'Aesthetic mode on. Do it again to leave.' : 'Back to normal.');
}

function showToast(msg) {
  toast?.remove();
  toast = document.createElement('div');
  toast.className = 'win toast';
  toast.setAttribute('role', 'status');
  toast.innerHTML = `<div class="win-bar"><span>${wide('aesthetic')}.exe</span><i aria-hidden="true"></i></div>
    <div class="win-body"><p></p><button class="btn" type="button">OK</button></div>`;
  toast.querySelector('p').textContent = msg;
  const el = toast;
  el.querySelector('button').addEventListener('click', () => el.remove());
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('gone'), 3800);
  setTimeout(() => el.remove(), 4400);
}

let typed = '';
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
  typed = (typed + e.key.toLowerCase()).slice(-WORD.length);
  if (typed === WORD) { typed = ''; setAesthetic(!on); }
});
// Touch screens have no keyboard handy: triple-tap the name.
document.querySelector('h1')?.addEventListener('click', (e) => {
  if (e.detail === 3) { getSelection()?.removeAllRanges(); setAesthetic(!on); }
});
