// The chart itself, printed on moving water. A small wave simulation runs over the whole sheet; the hull
// pushes on it, and every inked line under the wake is bent, bunched and slowly let go.
import * as THREE from 'three';

const PUSH = 7;                 // how many depth contours the hull shoulders aside
const WAVE = 27;                // wave speed in map units a second; slower than the boat, so the wake is a V

export const GROUND = /* glsl */`
  uniform highp sampler2D uE;    // feet; land above zero, sea floor below
  uniform highp sampler2D uSim;  // r: wave height, g: its speed, b: water shouldered aside
  uniform float uN, uRelief, uLandK, uTime;
  float eAt(ivec2 i){ return texelFetch(uE, clamp(i, ivec2(0), ivec2(int(uN)-1)), 0).r; }
  float feet(vec2 p){
    vec2 q = p - .5; ivec2 i = ivec2(floor(q)); vec2 f = fract(q);
    return mix(mix(eAt(i), eAt(i+ivec2(1,0)), f.x), mix(eAt(i+ivec2(0,1)), eAt(i+ivec2(1,1)), f.x), f.y);
  }
  vec2 slopeAt(vec2 p){
    vec2 u = p / uN, d = vec2(1.5 / uN, 0.);
    return vec2(textureLod(uSim, u + d.xy, 0.).r - textureLod(uSim, u - d.xy, 0.).r, textureLod(uSim, u + d.yx, 0.).r - textureLod(uSim, u - d.yx, 0.).r);
  }
  float swell(vec2 p){ return sin(p.x*.11 + p.y*.07 + uTime*1.1) * .35 + sin(p.x*-.06 + p.y*.13 + uTime*.8) * .3; }
  float surface(vec2 p){
    float e = feet(p);
    return e > 0. ? e * uLandK * uRelief : (textureLod(uSim, p / uN, 0.).r * 1.1 + swell(p) * smoothstep(0., -12., e)) * uRelief;
  }`;

const vert = /* glsl */`
  ${GROUND}
  out vec2 vP;
  void main(){
    vP = position.xz; vec2 q = clamp(vP, vec2(0.), vec2(uN));
    float y = distance(q, vP) < .01 ? surface(q) : 0.;
    gl_Position = projectionMatrix * viewMatrix * vec4(vP.x, y, vP.y, 1.);
  }`;
const frag = /* glsl */`
  precision highp float;
  ${GROUND}
  uniform sampler2D uMask;       // r: lakes, g: compass rose, b: roads
  uniform float uDpr, uDark, uDepthStep, uLandStep;
  uniform vec4 uGrid;            // minutes: west, per unit east, north, per unit south
  uniform vec3 cLand, cHigh, cShoal, cShallow, cMid, cDeep, cLine, cIndex, cCoast, cContour, cRoad, cGrid, cRose, cPaper, cInk, cCrest, cTrough;
  in vec2 vP; out vec4 frag;
  float smoothFeet(vec2 p){
    vec2 q = p - .5, f = fract(q); ivec2 i = ivec2(floor(q)); vec2 f2 = f*f, f3 = f2*f;
    vec2 w0 = (1. - 3.*f + 3.*f2 - f3)/6., w1 = (4. - 6.*f2 + 3.*f3)/6., w2 = (1. + 3.*f + 3.*f2 - 3.*f3)/6., w3 = f3/6.;
    vec4 wx = vec4(w0.x,w1.x,w2.x,w3.x), wy = vec4(w0.y,w1.y,w2.y,w3.y); float s = 0.;
    for (int y=0;y<4;y++) for (int x=0;x<4;x++) s += wx[x]*wy[y]*eAt(i+ivec2(x-1,y-1));
    return s;
  }
  float hair(float d, float w){ return clamp(w*.5 + .5 - d, 0., 1.); }
  float lines(float v, float w){ return hair(abs(fract(v-.5)-.5)/max(length(vec2(dFdx(v),dFdy(v))),1e-6), w); }
  void main(){
    vec2 p = vP, u = p / uN;
    vec3 sim = texture(uSim, u).rgb;
    vec2 slope = slopeAt(p);
    float wet = smoothstep(1., -3., feet(p));
    vec2 q = p + clamp(slope * 7., -6., 6.) * wet;          // ink refracted by the waves
    float E = smoothFeet(q), fw = max(length(vec2(dFdx(E), dFdy(E))), 1e-5);
    float land = clamp(E/fw + .5, 0., 1.);
    float deeper = sim.b * ${PUSH.toFixed(1)} * uDepthStep * smoothstep(0., -uDepthStep*.8, E);
    float D = max(0., -E) + deeper, fd = max(fwidth(D), 1e-4) * .7;

    // Water: the blue tint marks shoal ground, as on a printed chart.
    vec3 sea = mix(cShoal, cShallow, smoothstep(-fd, fd, D - 6.));
    sea = mix(sea, cMid, smoothstep(-fd, fd, D - 18.));
    sea = mix(sea, cDeep, smoothstep(-fd, fd, D - 36.));
    float lv = D / uDepthStep, rate = length(vec2(dFdx(lv), dFdy(lv))), d = abs(fract(lv-.5)-.5) / max(rate, 1e-6);
    bool index = mod(floor(lv+.5), 5.) < .5; float crowd = rate * uDpr, fine = 1. - smoothstep(.2, .5, crowd);
    float ink = (lv < .5 ? 0. : 1.) * (index ? hair(d, uDpr*1.2) * (1. - smoothstep(.9, 2.6, crowd)) * .95 : hair(d, uDpr*.8) * mix(.2, .75, fine));
    sea = mix(sea, cLine, (1.-fine) * .25);
    sea = mix(sea, index ? cIndex : cLine, ink);
    float rose = texture(uMask, q / uN).g; sea = mix(sea, cRose, rose * .8);
    // Wave light from the north-west.
    vec2 sl = slope + vec2(cos(p.x*.11+p.y*.07+uTime*1.1)*.11*.35, cos(-p.x*.06+p.y*.13+uTime*.8)*.13*.3) * clamp(uRelief,0.,1.) * 1.5;
    float lit = dot(sl, vec2(.62,.78));
    sea = mix(sea, cTrough, clamp(-lit*1.5, 0., .6)); sea = mix(sea, cCrest, clamp(lit*1.9, 0., .85));

    // The wake is printed too: contours of the wave height itself.
    float wl = sim.r / .22, wr = max(length(vec2(dFdx(wl), dFdy(wl))), 1e-5);
    sea = mix(sea, cIndex, hair(abs(fract(wl)-.5)/wr, uDpr*.8) * (1. - smoothstep(.3, .7, wr*uDpr)) * smoothstep(.03, .09, abs(sim.r)) * .7);

    // Land.
    vec2 px = dFdx(p), py = dFdy(p); float det = px.x*py.y - px.y*py.x; vec2 dE = vec2(dFdx(E), dFdy(E));
    vec2 gE = vec2(dE.x*py.y - dE.y*px.y, -dE.x*py.x + dE.y*px.x) / det;
    vec3 c = mix(cLand, cHigh, smoothstep(0., 900., E));
    c *= 1. - clamp(-dot(gE, vec2(.62,.78)) * .0055, -.06, .24);
    float ll = E / uLandStep, lr = length(vec2(dFdx(ll), dFdy(ll)));
    c = mix(c, cContour, hair(abs(fract(ll-.5)-.5)/max(lr,1e-6), uDpr*.75) * step(.5, ll) * .6 * (1. - smoothstep(.25, .6, lr*uDpr)));
    vec3 m = texture(uMask, u).rgb;
    c = mix(c, cShallow, smoothstep(.35,.65,m.r)); c = mix(c, cRoad, smoothstep(.2,.7,m.b) * .8);
    c = mix(sea, c, land);
    c = mix(c, cGrid, max(lines((uGrid.x + uGrid.y*p.x)*.5, uDpr*.7), lines((uGrid.z + uGrid.w*p.y)*.5, uDpr*.7)) * .55);
    c = mix(c, cCoast, hair(abs(E)/fw, uDpr*1.7));

    vec2 o = max(-p, p - uN); float edge = max(o.x, o.y), pw = max(fwidth(edge), 1e-5);
    c = mix(c, cPaper, smoothstep(-.5, .5, edge/pw));
    c = mix(c, cInk, hair(abs(edge)/pw, uDpr*1.6)); c = mix(c, cInk, hair(abs(edge-7.)/pw, uDpr*.7));
    frag = vec4(c, 1.);
  }`;
const simFrag = /* glsl */`
  precision highp float;
  uniform highp sampler2D uE, uPrev; uniform float uN, uDt, uC, uForce, uWipe; uniform vec4 uHull;
  in vec2 vU; out vec4 frag;
  void main(){
    vec2 t = 1. / vec2(textureSize(uPrev, 0)); vec4 s = texture(uPrev, vU); vec2 p = vU * uN;
    float e = texelFetch(uE, ivec2(p), 0).r;
    float n = texture(uPrev, vU+vec2(0.,t.y)).r + texture(uPrev, vU-vec2(0.,t.y)).r + texture(uPrev, vU+vec2(t.x,0.)).r + texture(uPrev, vU-vec2(t.x,0.)).r;
    vec2 ab = uHull.zw - uHull.xy; float k = clamp(dot(p-uHull.xy, ab)/dot(ab,ab), 0., 1.), d = distance(p, uHull.xy + ab*k);
    float v = s.g + (n - 4.*s.r) * uC * uC * uDt;
    // The bow lifts water, the quarters draw it down.
    v += uForce * exp(-d*d/6.) * mix(-1.3, 1.5, k) * uDt;
    v *= exp(-uDt*.75); float h = clamp(s.r + v*uDt, -3., 3.) * exp(-uDt*.35);
    float w = clamp(d/15., 0., 1.); w = 1. - w*w;
    float a = max(s.b * exp(-uDt/4.2), w*w*(.45 + .55*clamp(uForce/40., 0., 1.)));
    frag = e > 0. ? vec4(0.) : vec4(h, v, a, 1.) * uWipe;
  }`;

export class Water {
  constructor(renderer, { lowEnd }) {
    this.renderer = renderer; this.maskSize = Math.min(lowEnd ? 2048 : 4096, renderer.capabilities.maxTextureSize); this.size = lowEnd ? 512 : 1024;
    const rt = () => new THREE.WebGLRenderTarget(this.size, this.size, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.a = rt(); this.b = rt(); const col = () => ({ value: new THREE.Color() }), v = x => ({ value: x });
    this.ground = { uE: v(null), uSim: v(this.a.texture), uN: v(1024), uRelief: v(0), uLandK: v(.02), uTime: v(0) };
    this.uniforms = { ...this.ground, uMask: v(null), uDpr: v(1), uDark: v(0), uDepthStep: v(10), uLandStep: v(100), uGrid: v(new THREE.Vector4()) };
    for (const c of ['Land', 'High', 'Shoal', 'Shallow', 'Mid', 'Deep', 'Line', 'Index', 'Coast', 'Contour', 'Road', 'Grid', 'Rose', 'Paper', 'Ink', 'Crest', 'Trough']) this.uniforms['c' + c] = col();
    const seg = lowEnd ? 360 : 600;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1424, 1424, seg, seg).rotateX(-Math.PI / 2).translate(512, 0, 512), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag }));
    this.mesh.frustumCulled = false;
    this.sim = { uE: this.ground.uE, uN: this.ground.uN, uPrev: v(null), uDt: v(1 / 60), uC: v(WAVE * this.size / 1024), uForce: v(0), uHull: v(new THREE.Vector4()), uWipe: v(1) };
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.sim, vertexShader: 'out vec2 vU; void main(){ vU = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: simFrag, depthTest: false, depthWrite: false }));
    quad.frustumCulled = false; this.simScene = new THREE.Scene().add(quad); this.cam = new THREE.Camera(); this.left = 0; this.last = null;
  }

  setMap(map) {
    this.map = map; const { n, e, meta } = map, U = this.uniforms;
    U.uE.value?.dispose(); U.uMask.value?.dispose();
    const t = new THREE.DataTexture(e, n, n, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; U.uE.value = t;
    U.uDepthStep.value = meta.depthStep; U.uLandStep.value = meta.landStep; U.uLandK.value = Math.max(.014, Math.min(.07, 62 / (meta.zmax * 3.28)));
    U.uGrid.value.set((meta.west % 1) * 60, (meta.east - meta.west) * 60 / n, (meta.north % 1) * 60, (meta.south - meta.north) * 60 / n);
    this.shoreDistance(); this.pickSpots(); this.drawMask(); this.clear();
  }

  // Distance from every water cell to the nearest land, in map units (exact, two 1-D passes).
  shoreDistance() {
    const { n, e } = this.map, INF = 1e9, f = new Float64Array(n * n), v = new Int32Array(n), z = new Float64Array(n + 1), g = new Float64Array(n);
    for (let i = 0; i < f.length; i++) f[i] = e[i] > 0 ? 0 : INF;
    const pass = (at, step) => {
      for (let i = 0; i < n; i++) g[i] = f[at + i * step];
      let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q = 1; q < n; q++) { let s; do { const r = v[k]; s = (g[q] + q * q - g[r] - r * r) / (2 * q - 2 * r); } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = INF; }
      k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; f[at + q * step] = (q - v[k]) ** 2 + g[v[k]]; }
    };
    for (let x = 0; x < n; x++) pass(x, n); for (let y = 0; y < n; y++) pass(y * n, 1);
    this.shore = Float32Array.from(f, d => Math.min(400, Math.sqrt(d)));
  }
  dist(x, y) {
    const n = this.map.n, c = v => Math.max(0, Math.min(n - 1.001, v - .5)), i = c(x), j = c(y), a = Math.floor(i), b = Math.floor(j), u = i - a, w = j - b, s = this.shore, o = b * n + a;
    return (s[o] * (1 - u) + s[o + 1] * u) * (1 - w) + (s[o + n] * (1 - u) + s[o + n + 1] * u) * w;
  }
  depth(x, y) { const n = this.map.n, c = v => Math.max(0, Math.min(n - 1, Math.floor(v))); return Math.max(0, -this.map.e[c(y) * n + c(x)]); }
  pickSpots() {
    const n = this.map.n, best = fn => { let b = [-1e9]; for (let y = 60; y < n - 60; y += 6) for (let x = 60; x < n - 60; x += 6) { const s = fn(x, y, this.shore[y * n + x]); if (s > b[0]) b = [s, x, y]; } return b; };
    const c = n / 2, s = best((x, y, d) => Math.min(d, 75) - Math.hypot(x - c, y - c) * .11); this.start = [s[1], s[2]];
    const names = this.map.meta.labels.filter(l => l.k === 'sea');
    const r = best((x, y, d) => Math.min(d, 62, x - 20, n - 20 - x, y - 20, n - 20 - y) - Math.max(0, 150 - Math.hypot(x - s[1], y - s[2])) * .5 - names.reduce((a, l) => a + Math.max(0, 50 - Math.hypot(x - l.x, y - l.y)) * .4, 0));
    this.rose = [r[1], r[2], Math.max(20, Math.min(54, this.shore[r[2] * n + r[1]] * .9))];
  }
  drawMask() {
    const { meta, n } = this.map, size = this.maskSize, c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d', { alpha: false }), k = size / n; g.fillStyle = '#000'; g.fillRect(0, 0, size, size); g.setTransform(k, 0, 0, k, 0, 0); g.globalCompositeOperation = 'lighter'; g.lineJoin = g.lineCap = 'round';
    const path = ps => { g.beginPath(); for (const p of ps) { let x = 0, y = 0; for (let i = 0; i < p.length; i += 2) { x += p[i] / 8; y += p[i + 1] / 8; i ? g.lineTo(x, y) : g.moveTo(x, y); } } };
    g.fillStyle = '#f00'; for (const s of meta.water || []) { path(s); g.fill('evenodd'); }
    g.strokeStyle = '#00f'; g.lineWidth = .9; path(meta.road || []); g.stroke();
    // Compass rose, true north up.
    const [x, y, R] = this.rose; g.translate(x, y); g.strokeStyle = g.fillStyle = '#0f0';
    const ring = (r, w) => { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }; ring(R, .5); ring(R * .86, .3); ring(R * .56, .3);
    for (let a = 0; a < 360; a += R > 40 ? 2 : 5) { const l = a % 30 === 0 ? .14 : a % 10 === 0 ? .1 : .05, t = a * Math.PI / 180; g.lineWidth = a % 10 ? .25 : .45; g.beginPath(); g.moveTo(Math.sin(t) * R, -Math.cos(t) * R); g.lineTo(Math.sin(t) * R * (1 - l), -Math.cos(t) * R * (1 - l)); g.stroke(); }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 ${R * .1}px "Barlow Semi Condensed", sans-serif`;
    for (let a = 0; a < 360; a += 30) { g.save(); g.rotate(a * Math.PI / 180); g.fillText(String(a), 0, -R * .77); g.restore(); }
    for (let i = 0; i < 8; i++) { const L = R * (i % 2 ? .34 : .56), w = R * .075; g.save(); g.rotate(i * Math.PI / 4); g.beginPath(); g.moveTo(0, -L); g.lineTo(w, -w); g.lineTo(0, 0); g.closePath(); g.fill(); g.lineWidth = .3; g.beginPath(); g.moveTo(0, -L); g.lineTo(-w, -w); g.lineTo(0, 0); g.stroke(); g.restore(); }
    const t = new THREE.CanvasTexture(c); t.flipY = false; t.anisotropy = 4; this.uniforms.uMask.value = t;
  }

  clear() { this.step(0, 1 / 60, [0, 0, 1, 1], 0); this.step(0, 1 / 60, [0, 0, 1, 1], 0); }
  step(wipe, dt, hull, force) {
    const r = this.renderer, old = r.getRenderTarget(), s = this.sim;
    s.uWipe.value = wipe; s.uDt.value = dt; s.uForce.value = force; s.uHull.value.fromArray(hull); s.uPrev.value = this.a.texture;
    r.setRenderTarget(this.b); r.render(this.simScene, this.cam); r.setRenderTarget(old);
    [this.a, this.b] = [this.b, this.a]; this.ground.uSim.value = this.a.texture;
  }
  update(dt, boat, time) {
    this.ground.uTime.value = time; this.left += dt; const H = 1 / 60, hull = boat.keel(), from = this.last || hull, total = Math.max(1, Math.floor(this.left / H)); let i = 0;
    while (this.left >= H && i < 4) { i++; const f = Math.min(1, i / total); this.step(1, H, hull.map((v, k) => from[k] + (v - from[k]) * f), Math.min(70, Math.abs(boat.speed)) * .95); this.left -= H; }
    if (i) this.last = hull; if (this.left > H) this.left = 0;
  }
}
