// scene.js: the vaporwave stage. A holographic crystal floats on a marble
// column over a scrolling neon grid. Three objects orbit it, one per project.
// Drag to spin the orbit. Click an object (or its tag) to open that project;
// click the crystal to jump to the next one.
import * as THREE from 'three';

const PROJECTS = [
  { name: '01 DFW Council', color: 0xff3fb4 },
  { name: '02 Co-op Connections', color: 0x7d5cff },
  { name: '03 HeatWise', color: 0xff8a4c },
];

const stage = document.getElementById('stage');
const canvas = document.getElementById('gl');
const tagLayer = document.getElementById('tags');
const hint = document.getElementById('hint');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = matchMedia('(max-width: 860px)');

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch {
  stage.remove();
  hint?.remove();
  throw new Error('WebGL unavailable; text-only page.');
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);
const CAM = new THREE.Vector3(0, 2.6, 12.5);
const LOOK = new THREE.Vector3(0, 2.3, 0);

// ---------- Reflections: a pastel sky baked into an environment map ----------
{
  const envScene = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(10, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 p; void main(){
        float h = normalize(p).y;
        vec3 top = vec3(.45,.92,1.), mid = vec3(.78,.62,1.), low = vec3(1.,.45,.8), gnd = vec3(1.,.72,.55);
        vec3 c = h > 0. ? mix(mid, top, smoothstep(0., .7, h)) : mix(low, gnd, smoothstep(0., -.6, h));
        c = mix(c, low, smoothstep(.12, 0., abs(h)) * .7);
        gl_FragColor = vec4(c * 1.15, 1.);
      }`,
    }),
  );
  envScene.add(sky);
  // Bright strips give the crystal crisp highlights.
  const strip = new THREE.MeshBasicMaterial({ color: 0xffffff });
  [[-6, 4, 2], [6, 2, -3], [0, 7, 5]].forEach(([x, y, z]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.7), strip);
    m.position.set(x, y, z); m.lookAt(0, 0, 0); envScene.add(m);
  });
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  pmrem.dispose();
}
scene.add(new THREE.HemisphereLight(0xbfefff, 0xffb3e0, 0.6));
const sunLight = new THREE.DirectionalLight(0xfff0f8, 1.4);
sunLight.position.set(-4, 8, 6);
scene.add(sunLight);

// ---------- Neon grid floor ----------
const floorMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { uTime: { value: 0 } },
  vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix*vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }',
  fragmentShader: `uniform float uTime; varying vec3 w;
    void main(){
      vec2 g = vec2(w.x, w.z + uTime) / 1.6;
      vec2 d = abs(fract(g - .5) - .5) / fwidth(g);
      float line = 1. - min(min(d.x, d.y), 1.);
      float dist = length(w.xz);
      float fade = smoothstep(70., 8., dist);
      vec3 base = vec3(.86,.62,1.);
      vec3 neon = mix(vec3(1.,.25,.7), vec3(.49,.36,1.), smoothstep(5., 40., dist));
      vec3 c = mix(base, neon, line);
      gl_FragColor = vec4(c, (.32 + line * .68) * fade);
    }`,
});
const floor = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), floorMat);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

// ---------- Striped sun ----------
const sun = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 u; void main(){
      vec2 p = u - .5; if (length(p) > .5) discard;
      float y = u.y;
      vec3 c = mix(vec3(1.,.3,.62), vec3(1.,.9,.45), smoothstep(.1, .9, y));
      // horizontal cuts that widen toward the bottom
      float band = fract(y * 11.);
      float gap = smoothstep(.62, .05, y) * .55;
      if (y < .62 && band < gap) discard;
      gl_FragColor = vec4(c, 1.);
    }`,
  }),
);
sun.scale.setScalar(40);
sun.position.set(0, 15, -110);
sun.renderOrder = -2;
scene.add(sun);

// ---------- Wireframe mountains ----------
function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
{
  const geo = new THREE.PlaneGeometry(200, 40, 80, 16);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const side = THREE.MathUtils.smoothstep(Math.abs(x), 12, 45);
    const edge = 1 - Math.abs(z) / 20; // low at the front and back rows
    const h = (noise(x * 0.09, z * 0.12) * 0.7 + noise(x * 0.25, z * 0.3) * 0.3) * 22 * side * Math.max(edge, 0);
    pos.setY(i, h);
  }
  geo.computeVertexNormals();
  const fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xc9a4ff, transparent: true, opacity: 0.55, depthWrite: true }));
  const wire = new THREE.LineSegments(new THREE.WireframeGeometry(geo), new THREE.LineBasicMaterial({ color: 0xff4fc0, transparent: true, opacity: 0.7 }));
  const range = new THREE.Group();
  range.add(fill, wire);
  range.position.set(0, -0.05, -72);
  range.renderOrder = -1;
  scene.add(range);
}

// ---------- Marble column ----------
const marble = new THREE.MeshStandardMaterial({ color: 0xfff4fb, roughness: 0.5, metalness: 0, envMapIntensity: 0.45 });
const column = new THREE.Group();
{
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.22, 1.5), marble);
  plinth.position.y = 0.11;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.66, 0.16, 48), marble);
  base.position.y = 0.3;
  // Fluted shaft: push vertices in and out around the circumference.
  const shaftGeo = new THREE.CylinderGeometry(0.46, 0.5, 1.5, 96, 1);
  const sp = shaftGeo.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i), z = sp.getZ(i);
    const a = Math.atan2(z, x);
    const k = 1 - 0.05 * Math.pow(Math.abs(Math.cos(a * 10)), 0.6);
    sp.setX(i, x * k); sp.setZ(i, z * k);
  }
  shaftGeo.computeVertexNormals();
  const shaft = new THREE.Mesh(shaftGeo, marble);
  shaft.position.y = 1.13;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.5, 0.18, 48), marble);
  cap.position.y = 1.97;
  const abacus = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.12, 1.36), marble);
  abacus.position.y = 2.12;
  column.add(plinth, base, shaft, cap, abacus);
}
scene.add(column);

// ---------- Holographic crystal ----------
const CRYSTAL_Y = 3.45;
const crystal = new THREE.Group();
crystal.position.y = CRYSTAL_Y;
const crystalGeo = new THREE.IcosahedronGeometry(0.85, 0);
crystalGeo.scale(1, 1.3, 1);
// Each face knows its centre and a random number, so it can fly apart on its own.
{
  const pa = crystalGeo.attributes.position;
  const centers = new Float32Array(pa.count * 3);
  const rand = new Float32Array(pa.count);
  for (let f = 0; f < pa.count; f += 3) {
    const r = Math.random();
    for (let k = 0; k < 3; k++) {
      const c = [0, 1, 2].map((ax) => (pa.getComponent(f, ax) + pa.getComponent(f + 1, ax) + pa.getComponent(f + 2, ax)) / 3);
      centers.set(c, (f + k) * 3);
      rand[f + k] = r;
    }
  }
  crystalGeo.setAttribute('aCenter', new THREE.BufferAttribute(centers, 3));
  crystalGeo.setAttribute('aRand', new THREE.BufferAttribute(rand, 1));
}
// Holographic foil: colour shifts with the angle of each facet to the viewer.
const holo = new THREE.ShaderMaterial({
  uniforms: { uTime: { value: 0 }, uShift: { value: 0 }, uBurst: { value: 0 }, uCharge: { value: 0 } },
  vertexShader: `attribute vec3 aCenter; attribute float aRand;
    uniform float uBurst; uniform float uCharge;
    varying vec3 vW; varying vec3 vV;
    vec3 rot(vec3 v, vec3 k, float a){ return v*cos(a) + cross(k,v)*sin(a) + k*dot(k,v)*(1.-cos(a)); }
    void main(){
      vec3 dir = normalize(aCenter);
      vec3 local = position - aCenter;
      local = rot(local, normalize(cross(dir, vec3(.2,1.,.3))), uBurst * (1.5 + aRand * 3.));
      vec3 p = aCenter * (1. - uCharge * .14) + local * (1. - uCharge * .1) + dir * uBurst * (1.1 + aRand * 1.8);
      vec4 w = modelMatrix*vec4(p,1.); vW = w.xyz; vV = cameraPosition - w.xyz;
      gl_Position = projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform float uTime; uniform float uShift; varying vec3 vW; varying vec3 vV;
    // pink -> violet -> cyan -> peach, looping
    vec3 pal(float t){
      t = fract(t) * 4.;
      vec3 a = vec3(1.,.36,.75), b = vec3(.55,.42,1.), c = vec3(.35,.9,1.), d = vec3(1.,.8,.6);
      return t < 1. ? mix(a,b,t) : t < 2. ? mix(b,c,t-1.) : t < 3. ? mix(c,d,t-2.) : mix(d,a,t-3.);
    }
    void main(){
      vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));   // flat facets
      vec3 v = normalize(vV);
      float f = dot(n, v);
      float t = f * 1.6 + n.y * .5 + n.x * .35 + uTime * .05 + uShift;
      vec3 c = pal(t);
      float rim = pow(1. - abs(f), 3.);
      float spec = pow(max(dot(reflect(-v, n), normalize(vec3(-.4,.8,.5))), 0.), 24.);
      c += rim * .6 + spec * .9;
      gl_FragColor = vec4(c, 1.);
    }`,
});
const gem = new THREE.Mesh(crystalGeo, holo);
const edges = new THREE.LineSegments(
  new THREE.EdgesGeometry(crystalGeo),
  new THREE.LineBasicMaterial({ color: 0x2a0f3d, transparent: true, opacity: 0.5 }),
);
edges.scale.setScalar(1.002);
const cage = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.25, 1)),
  new THREE.LineBasicMaterial({ color: 0x29d9f2, transparent: true, opacity: 0.35 }),
);
crystal.add(gem, edges, cage);
scene.add(crystal);

// Soft glow disc under the crystal.
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.4, 'rgba(255,170,230,.5)'); r.addColorStop(1, 'rgba(255,170,230,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, opacity: 0.55 }));
halo.scale.setScalar(4.2);
halo.position.y = CRYSTAL_Y;
halo.renderOrder = -1;
scene.add(halo);

// Shockwave that runs across the floor when the crystal bursts.
const wave = new THREE.Mesh(
  new THREE.RingGeometry(0.92, 1, 96),
  new THREE.MeshBasicMaterial({ color: 0xff3fb4, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
);
wave.rotation.x = -Math.PI / 2;
wave.position.y = 0.03;
wave.renderOrder = 1;
scene.add(wave);
let waveT = -1;

// ---------- Orbiting project objects ----------
const R = 2.25;
const orbit = new THREE.Group();
orbit.position.y = CRYSTAL_Y;
orbit.rotation.x = 0.18;
scene.add(orbit);
const ring = new THREE.Mesh(
  new THREE.TorusGeometry(R, 0.008, 6, 160),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }),
);
ring.rotation.x = Math.PI / 2;
orbit.add(ring);

const shapes = [
  new THREE.TorusGeometry(0.24, 0.1, 20, 48),     // DFW: a loop, like a council
  new THREE.OctahedronGeometry(0.32, 0),          // Co-ops: a node in a network
  new THREE.SphereGeometry(0.29, 32, 16),         // HeatWise: a sun
];
const sats = PROJECTS.map((p, i) => {
  const mat = new THREE.MeshPhysicalMaterial({
    color: p.color, emissive: p.color, emissiveIntensity: 0.35,
    metalness: 0.4, roughness: 0.2, iridescence: 0.6, flatShading: i === 1,
  });
  const m = new THREE.Mesh(shapes[i], mat);
  m.userData.id = i;
  orbit.add(m);
  const tag = document.createElement('button');
  tag.type = 'button';
  tag.className = 'tag';
  tag.tabIndex = -1;
  tag.textContent = p.name;
  tag.addEventListener('click', () => pick(i));
  tagLayer.appendChild(tag);
  return { mesh: m, tag };
});

// ---------- State ----------
const STEP = (Math.PI * 2) / PROJECTS.length;
let angle = 0.6;         // orbit rotation
let target = null;       // angle we ease toward after a pick
let vel = 0;             // drag inertia
let selected = -1;
let glitchT = 0;
let idleUntil = 0;
let charge = 0;          // 0..1 while the crystal is held down
let burst = 0, burstVel = 0;
let aesthetic = false;   // secret mode (see fx.js)
let gridPos = 0, warp = 0, lastScroll = scrollY;
const pointer = new THREE.Vector2(0, 0);
const look = new THREE.Vector2(0, 0);

function frontAngle(i) {
  // satellite i sits at angle + i*STEP; it faces the camera when that is 0 (mod 2π)
  const want = -i * STEP;
  const k = Math.round((angle - want) / (Math.PI * 2));
  return want + k * Math.PI * 2;
}

function pick(i, fromCrystal = false) {
  selected = i;
  target = frontAngle(i);
  vel = 0;
  glitchT = 1;
  sats.forEach((s, j) => s.tag.classList.toggle('on', j === i));
  canvas.classList.remove('rgb'); void canvas.offsetWidth; canvas.classList.add('rgb');
  window.dispatchEvent(new CustomEvent('vw:pick', { detail: i }));
  
  hideHint();
}

function shatter(power) {
  burstVel = 3.5 + power * 5;
  glitchT = 1;
  waveT = 0;
  canvas.classList.remove('rgb'); void canvas.offsetWidth; canvas.classList.add('rgb');
  hideHint();
}

window.addEventListener('vw:aesthetic', (e) => { aesthetic = e.detail; glitchT = 1; });

// Scrolling speeds up the grid, like a warp.
addEventListener('scroll', () => {
  warp = Math.min(warp + Math.abs(scrollY - lastScroll) * 0.015, 5);
  lastScroll = scrollY;
}, { passive: true });

window.addEventListener('vw:select', (e) => {
  selected = e.detail;
  target = selected < 0 ? null : frontAngle(selected);
  vel = 0;
  sats.forEach((s, j) => s.tag.classList.toggle('on', j === selected));
});

function hideHint() { hint?.classList.add('gone'); }
setTimeout(hideHint, 9000);

// ---------- Input ----------
const ray = new THREE.Raycaster();
let down = null;
let lastX = 0;
let lastT = 0;

function ndc(e) {
  const r = canvas.getBoundingClientRect();
  return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
}

canvas.addEventListener('pointerdown', (e) => {
  ray.setFromCamera(ndc(e), camera);
  const onGem = ray.intersectObject(gem).length > 0 && Math.abs(burst) < 0.2;
  down = { x: e.clientX, y: e.clientY, moved: false, onGem };
  lastX = e.clientX; lastT = performance.now();
  vel = 0;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  if (!down) {
    ray.setFromCamera(ndc(e), camera);
    canvas.style.cursor = ray.intersectObjects([gem, ...sats.map((s) => s.mesh)]).length ? 'pointer' : '';
    return;
  }
  const dx = e.clientX - lastX;
  if (Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 6) {
    if (!down.moved) { canvas.classList.add('dragging'); hideHint(); }
    down.moved = true;
    down.onGem = false;
    target = null;
  }
  if (down.moved) {
    const now = performance.now();
    const d = dx * 0.008;
    angle += d;
    vel = d / Math.max(now - lastT, 8) * 16;
    lastT = now;
  }
  lastX = e.clientX;
});
canvas.addEventListener('pointerup', (e) => {
  canvas.classList.remove('dragging');
  if (down?.onGem && charge > 0.3) {
    shatter(charge);          // held long enough: burst
  } else if (down && !down.moved) {
    ray.setFromCamera(ndc(e), camera);
    const hit = ray.intersectObjects([gem, ...sats.map((s) => s.mesh)])[0];
    if (hit) {
      if (hit.object === gem) pick((selected + 1) % PROJECTS.length, true);
      else pick(hit.object.userData.id);
    }
  }
  if (down?.moved) idleUntil = performance.now() + 4000;
  down = null;
});
canvas.addEventListener('pointercancel', () => { down = null; canvas.classList.remove('dragging'); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerleave', () => pointer.set(0, 0));

// ---------- Layout ----------
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  if (narrow.matches) {
    camera.fov = 56;
    camera.setViewOffset(w, h, 0, h * 0.06, w, h);
  } else {
    // Centre the scene in the space to the right of the text panel.
    const panel = document.getElementById('panel').getBoundingClientRect().width;
    camera.fov = 38;
    camera.setViewOffset(w, h, -panel / 2, 0, w, h);
  }
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------- Loop ----------
const clock = new THREE.Clock();
const tmp = new THREE.Vector3();
const camDir = new THREE.Vector3();

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  const now = performance.now();

  // Grid: steady scroll, faster in aesthetic mode, plus a warp from page scrolling.
  warp *= Math.pow(0.08, dt);
  if (!reduce) {
    gridPos += dt * (2.2 * (aesthetic ? 3 : 1) + warp * 9);
    floorMat.uniforms.uTime.value = gridPos;
    holo.uniforms.uTime.value = t * (aesthetic ? 4 : 1);
  }

  // Hold to charge, release to burst; a damped spring pulls the shards home.
  charge = down?.onGem ? Math.min(charge + dt / 1.1, 1) : Math.max(charge - dt * 4, 0);
  burstVel += (-7 * burst - 2.6 * burstVel) * dt;
  burst = Math.max(burst + burstVel * dt, -0.08);
  holo.uniforms.uBurst.value = burst;
  holo.uniforms.uCharge.value = charge;
  edges.material.opacity = 0.5 * Math.max(0, 1 - Math.abs(burst) * 4);
  if (waveT >= 0) {
    waveT += dt;
    const k = waveT / 1.4;
    wave.scale.setScalar(1 + k * 14);
    wave.material.opacity = 0.8 * Math.max(0, 1 - k);
    if (k >= 1) waveT = -1;
  }
  holo.uniforms.uShift.value += glitchT * dt * 1.5;

  // Orbit: ease to a pick, coast after a drag, otherwise drift.
  if (target !== null) {
    angle += (target - angle) * Math.min(dt * 4, 1);
  } else if (!down) {
    angle += vel;
    vel *= 0.94;
    if (!reduce && Math.abs(vel) < 0.0005 && now > idleUntil) angle += dt * (aesthetic ? 0.9 : 0.18);
  }
  orbit.rotation.y = angle;

  // Crystal: slow spin, bob, lean toward the pointer, kick on a pick.
  glitchT = Math.max(0, glitchT - dt * 2.2);
  const spin = reduce ? 0 : dt * ((aesthetic ? 1.4 : 0.35) + glitchT * 6 + charge * 5);
  gem.rotation.y += spin; edges.rotation.y = gem.rotation.y;
  cage.rotation.y -= spin * 0.5; cage.rotation.x += spin * 0.2;
  look.lerp(pointer, 0.05);
  crystal.rotation.x = -look.y * 0.25;
  crystal.rotation.z = -look.x * 0.15;
  const bob = reduce ? 0 : Math.sin(t * 1.3) * 0.08;
  crystal.position.y = CRYSTAL_Y + bob;
  crystal.scale.setScalar(1 + glitchT * 0.08);
  // Tremble while charging.
  crystal.position.x = charge ? (Math.random() - 0.5) * 0.05 * charge : 0;
  cage.scale.setScalar(1 - charge * 0.18 + Math.max(burst, 0) * 0.35);
  cage.material.opacity = 0.35 + charge * 0.4;
  halo.scale.setScalar(4.2 + charge * 1.6 + Math.max(burst, 0) * 2);

  sats.forEach((s, i) => {
    const a = i * STEP;
    s.mesh.position.set(Math.sin(a) * R, 0, Math.cos(a) * R);
    s.mesh.rotation.x += dt * 0.8; s.mesh.rotation.y += dt * 1.1;
    const on = i === selected;
    s.mesh.scale.setScalar(THREE.MathUtils.lerp(s.mesh.scale.x, on ? 1.45 : 1, 0.12));
    s.mesh.material.emissiveIntensity = on ? 0.7 : 0.3;
  });

  // Camera: gentle parallax.
  camera.position.set(CAM.x + look.x * 0.6, CAM.y + look.y * 0.3, narrow.matches ? 9.5 : CAM.z);
  camera.lookAt(LOOK);

  renderer.render(scene, camera);

  // Tags follow their objects; ones behind the crystal fade.
  camera.getWorldDirection(camDir);
  const w = stage.clientWidth, h = stage.clientHeight;
  sats.forEach((s) => {
    s.mesh.getWorldPosition(tmp);
    const behind = tmp.z < -0.3;
    tmp.project(camera);
    const x = (tmp.x * 0.5 + 0.5) * w, y = (-tmp.y * 0.5 + 0.5) * h;
    const tx = Math.min(Math.max(x + 16, 8), w - s.tag.offsetWidth - 8);
    const ty = Math.min(Math.max(y - 30, 8), h - 36);
    s.tag.style.transform = `translate(${tx}px, ${ty}px)`;
    s.tag.classList.toggle('behind', behind);
  });

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
