// app.js: page text and the link between the text cards and the 3D scene.

// The intro follows the resume a visitor came from: ?from=ps (default), ?from=ux or ?from=pm.
const PROFILES = {
  ps: { role: 'Product strategist & UX designer', title: 'I turn what people need into products teams can build.' },
  ux: { role: 'UX strategist & designer', title: 'I design around people and what they need.' },
  pm: { role: 'Project manager & UX strategist', title: 'I keep cross-functional work moving.' },
};
const ALIASES = { product: 'ps', strategy: 'ps', design: 'ux', project: 'pm' };

let from = (new URLSearchParams(location.search).get('from') || '').toLowerCase().trim();
from = ALIASES[from] || from;
const profile = PROFILES[from] || PROFILES.ps;
document.querySelectorAll('[data-intro]').forEach((el) => { el.textContent = profile[el.dataset.intro]; });
document.title = `Ian Smith · ${profile.role}`;

// Cards <-> scene. The scene sends 'vw:pick' when a project is chosen there;
// the cards send 'vw:select' when clicked.
const cards = [...document.querySelectorAll('.card')];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

let current = -1;
let quietUntil = 0; // pause the scroll link while the page scrolls itself
function mark(id) {
  current = id;
  cards.forEach((c) => c.classList.toggle('on', Number(c.dataset.id) === id));
}
const select = (id) => window.dispatchEvent(new CustomEvent('vw:select', { detail: id }));

cards.forEach((card) => {
  card.addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    const id = Number(card.dataset.id);
    mark(id);
    select(id);
  });
});

// Scroll link: the card crossing the middle of the screen turns the orbit to its project.
let scrolled = false;
const spy = new IntersectionObserver((entries) => {
  if (!scrolled || performance.now() < quietUntil) return;
  entries.forEach((en) => {
    const id = Number(en.target.dataset.id);
    if (en.isIntersecting && id !== current) { mark(id); select(id); }
  });
}, { rootMargin: '-45% 0px -45% 0px' });
cards.forEach((c) => spy.observe(c));
addEventListener('scroll', () => {
  scrolled = true;
  // Back at the top: let the orbit drift again.
  if (scrollY < 40 && current !== -1 && performance.now() > quietUntil) { mark(-1); select(-1); }
}, { passive: true });

window.addEventListener('vw:pick', (e) => {
  const id = e.detail;
  quietUntil = performance.now() + 1200;
  mark(id);
  const card = cards[id];
  if (!card) return;
  card.classList.remove('glitch');
  void card.offsetWidth; // restart the animation
  card.classList.add('glitch');
  // Bring the card into view if it is off screen.
  const r = card.getBoundingClientRect();
  if (r.top < 0 || r.bottom > innerHeight) card.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
});
