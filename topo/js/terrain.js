// The map sheet: real heights, a "graded" mask the car stamps into, and the contour shader.
import * as THREE from 'three';
import { rasterize } from './data.js';

const TRAIL_LIFE = 2.2;      // seconds a fresh cut keeps slumping outward
const CUT = { r0: 15.5, r1: 19, w0: 30, w1: 78 };   // lane half-width and shoulder width, fresh -> settled
const LANE_R = 17;

// Shared by the sheet and the lettering, so both sit on the same ground.
export const GROUND = /* glsl */`
  uniform highp sampler2D uE;      // natural height, contour levels
  uniform sampler2D uA;            // 0 natural .. 1 graded flat
  uniform float uN, uBase, uRelief;
  float eAt(ivec2 i){ return texelFetch(uE, clamp(i, ivec2(0), ivec2(int(uN)-1)), 0).r; }
  float levelLinear(vec2 p){
    vec2 q = p - .5; ivec2 i = ivec2(floor(q)); vec2 f = fract(q);
    float e = mix(mix(eAt(i), eAt(i+ivec2(1,0)), f.x), mix(eAt(i+ivec2(0,1)), eAt(i+ivec2(1,1)), f.x), f.y);
    return (e - uBase) * (1. - textureLod(uA, p / uN, 0.).r);
  }`;

const sheetVert = /* glsl */`
  ${GROUND}
  out vec2 vP;
  void main(){
    vP = position.xz;
    vec2 q = clamp(vP, vec2(0.), vec2(uN));
    float inside = step(distance(q, vP), .01);
    vec3 pos = vec3(vP.x, inside * levelLinear(q) * uRelief, vP.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.);
  }`;

const sheetFrag = /* glsl */`
  precision highp float;
  ${GROUND}
  uniform sampler2D uMaskA, uMaskB;
  uniform float uDpr, uNeon;
  uniform vec4 uUtmE, uUtmN;       // xy: gradient, z: offset (km)
  uniform vec3 cOpen, cWoods, cFlat, cWater, cStream, cIce, cLine, cIndex, cRoad, cTrail, cGrid, cPaper, cInk, cGlow;
  in vec2 vP;
  out vec4 frag;

  // Cubic B-spline: rounds off the sample grid so contour lines stay smooth when zoomed in.
  float levelSmooth(vec2 p){
    vec2 q = p - .5, f = fract(q); ivec2 i = ivec2(floor(q));
    vec2 f2 = f*f, f3 = f2*f;
    vec2 w0 = (1. - 3.*f + 3.*f2 - f3)/6., w1 = (4. - 6.*f2 + 3.*f3)/6., w2 = (1. + 3.*f + 3.*f2 - 3.*f3)/6., w3 = f3/6.;
    vec4 wx = vec4(w0.x,w1.x,w2.x,w3.x), wy = vec4(w0.y,w1.y,w2.y,w3.y);
    float s = 0.;
    for (int y=0;y<4;y++) for (int x=0;x<4;x++) s += wx[x]*wy[y]*eAt(i+ivec2(x-1,y-1));
    return s;
  }
  float hair(float d, float w){ return clamp(w*.5 + .5 - d, 0., 1.); }
  float gridLine(float v, float w){ return hair(abs(fract(v-.5)-.5)/max(fwidth(v),1e-6), w); }

  void main(){
    vec2 p = vP;
    float a = texture(uA, p/uN).r;
    float natural = levelSmooth(p);
    float E = uBase + (natural - uBase) * (1. - a);

    // Screen-space rate of change, and the same slope in map units for shading.
    vec2 dE = vec2(dFdx(E), dFdy(E));
    vec2 px = dFdx(p), py = dFdy(p);
    float det = px.x*py.y - px.y*py.x;
    vec2 gE = vec2(dE.x*py.y - dE.y*px.y, -dE.x*py.x + dE.y*px.x) / det;
    vec2 dA = vec2(dFdx(a), dFdy(a));
    vec2 gA = vec2(dA.x*py.y - dA.y*px.y, -dA.x*py.x + dA.y*px.x) / det;

    // Ink layers are shoved sideways off the lane, then cut where the ground is flat.
    vec2 uv = (p + gA * 260. * a) / uN;
    vec3 ma = texture(uMaskA, uv).rgb, mb = texture(uMaskB, uv).rgb;
    float lane = smoothstep(.55, .97, a), keep = 1. - lane;

    vec3 c = mix(cOpen, cWoods, smoothstep(.3,.7,ma.b));
    c = mix(c, cIce, smoothstep(.3,.7,mb.b));
    c = mix(c, cFlat, lane);

    // Light from the north-west. Gentle on the flat sheet, stronger once it has relief.
    float shade = dot(gE, vec2(.62,.78));
    float amt = mix(.10, .26, clamp(uRelief,0.,1.));
    c *= 1. - clamp(-shade*amt, -.07, .24) * (1. - .4*uNeon);
    // Warm glow where ground is piled up beside the lane.
    float piled = 4.*a*(1.-a) * smoothstep(1., 16., natural - uBase);
    c = mix(c, cGlow, piled * mix(.32,.5,uNeon));

    float km = max(gridLine(dot(uUtmE.xy,p)+uUtmE.z, uDpr*.8), gridLine(dot(uUtmN.xy,p)+uUtmN.z, uDpr*.8));
    c = mix(c, cGrid, km * mix(.75, .55, lane));

    c = mix(c, cStream, smoothstep(.12,.6,ma.g) * keep * .9);
    float water = smoothstep(.35,.65,ma.r) * keep;
    c = mix(c, cWater, water);

    // Contours. As lines crowd together the light ones fade and leave the index lines.
    float rate = length(dE), d = abs(fract(E-.5)-.5) / max(rate,1e-6);
    bool index = mod(floor(E+.5), 5.) < .5;
    float crowd = rate * uDpr;
    float fine = 1. - smoothstep(.2, .5, crowd), heavy = 1. - smoothstep(.9, 2.6, crowd);
    vec3 lineC = mix(cLine, cIndex, index ? 1. : 0.);
    if (uNeon > .5) lineC = mix(lineC, cStream, smoothstep(.15,.95,(E-uBase)/60.) * .85);
    c = mix(c, cLine, (1.-fine) * .30);
    float ink = index ? hair(d, uDpr*1.25) * heavy * .95 : hair(d, uDpr*.85) * mix(.22, .8, fine);
    c = mix(c, lineC, ink * (1. - water*.75));

    c = mix(c, cTrail, smoothstep(.2,.65,mb.g) * keep * .85);
    c = mix(c, cRoad, smoothstep(.15,.6,mb.r) * keep * .85);

    // Sheet edge.
    vec2 o = max(-p, p - uN); float edge = max(o.x, o.y), pxw = max(fwidth(edge), 1e-5);
    c = mix(c, cPaper, smoothstep(-.5, .5, edge/pxw));
    c = mix(c, cInk, hair(abs(edge)/pxw, uDpr*1.6));
    c = mix(c, cInk, hair(abs(edge-7.)/pxw, uDpr*.7));
    frag = vec4(c, 1.);
  }`;

const stampVert = /* glsl */`
  attribute vec4 aSeg;  attribute vec2 aCut;     // x0 y0 x1 y1, lane radius + shoulder width
  uniform float uN;
  varying vec2 vQ; varying vec4 vSeg; varying vec2 vCut;
  void main(){
    float R = aCut.x + aCut.y;
    vec2 lo = min(aSeg.xy, aSeg.zw) - R, hi = max(aSeg.xy, aSeg.zw) + R;
    vQ = mix(lo, hi, position.xy); vSeg = aSeg; vCut = aCut;
    gl_Position = vec4(vQ / uN * 2. - 1., 0., 1.);
  }`;
const stampFrag = /* glsl */`
  precision highp float;
  varying vec2 vQ; varying vec4 vSeg; varying vec2 vCut;
  void main(){
    vec2 ab = vSeg.zw - vSeg.xy, ap = vQ - vSeg.xy;
    float d = distance(ap, ab * clamp(dot(ap,ab)/max(dot(ab,ab),1e-4), 0., 1.));
    // Steep at the lane, long tail outside: lines bunch at the edge and fan out.
    float t = clamp((d - vCut.x) / vCut.y, 0., 1.), s = 1. - t;
    gl_FragColor = vec4(s*s*s*(1. + .9*t), 0., 0., 1.);
  }`;

const MAX_STAMPS = 256;

export class Terrain {
  constructor(renderer, { lowEnd }) {
    this.renderer = renderer;
    this.maskSize = Math.min(lowEnd ? 2048 : 4096, renderer.capabilities.maxTextureSize);
    this.rt = new THREE.WebGLRenderTarget(lowEnd ? 1024 : 2048, lowEnd ? 1024 : 2048, {
      type: THREE.HalfFloatType, format: THREE.RedFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      depthBuffer: false, generateMipmaps: false,
    });
    this.ground = { uE: { value: null }, uA: { value: this.rt.texture }, uN: { value: 1024 }, uBase: { value: 0 }, uRelief: { value: 0 } };
    const col = () => ({ value: new THREE.Color() });
    this.uniforms = {
      ...this.ground, uMaskA: { value: null }, uMaskB: { value: null }, uDpr: { value: 1 }, uNeon: { value: 0 },
      uUtmE: { value: new THREE.Vector4() }, uUtmN: { value: new THREE.Vector4() },
      cOpen: col(), cWoods: col(), cFlat: col(), cWater: col(), cStream: col(), cIce: col(), cLine: col(), cIndex: col(),
      cRoad: col(), cTrail: col(), cGrid: col(), cPaper: col(), cInk: col(), cGlow: col(),
    };
    const seg = lowEnd ? 360 : 560, geo = new THREE.PlaneGeometry(1424, 1424, seg, seg).rotateX(-Math.PI / 2).translate(512, 0, 512);
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.uniforms, vertexShader: sheetVert, fragmentShader: sheetFrag }));
    this.mesh.frustumCulled = false;

    // Stamp pass: one quad per trail segment, MAX-blended into the graded mask.
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.aSeg = new THREE.InstancedBufferAttribute(new Float32Array(MAX_STAMPS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aCut = new THREE.InstancedBufferAttribute(new Float32Array(MAX_STAMPS * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aSeg', this.aSeg); g.setAttribute('aCut', this.aCut);
    this.stampGeo = g;
    const stamp = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uN: this.ground.uN }, vertexShader: stampVert, fragmentShader: stampFrag, depthTest: false, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    }));
    stamp.frustumCulled = false;
    this.stampScene = new THREE.Scene().add(stamp);

    // Heal pass: multiplies the mask toward zero so the land springs back.
    this.fade = { value: 1 };
    const fade = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { k: this.fade }, vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: 'uniform float k;void main(){gl_FragColor=vec4(0.,0.,0.,k);}', depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcAlphaFactor,
    }));
    fade.frustumCulled = false;
    this.fadeScene = new THREE.Scene().add(fade);
    this.cam = new THREE.Camera();
    this.trail = []; this.healing = 0; this.trim = 0;      // trim: how much a narrow car takes off the lane
    this.cells = 512; this.flat = new Uint8Array(512 * 512);
  }

  setMap(map) {
    this.map = map;
    for (const k of ['uE', 'uMaskA', 'uMaskB']) this.uniforms[k].value?.dispose();
    const e = new THREE.DataTexture(map.e, map.n, map.n, THREE.RedFormat, THREE.FloatType);
    e.needsUpdate = true;
    this.uniforms.uE.value = e;
    const [a, b] = rasterize(map, this.maskSize).map(c => {
      const t = new THREE.CanvasTexture(c);
      t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = 4;
      return t;
    });
    this.uniforms.uMaskA.value = a; this.uniforms.uMaskB.value = b;
    this.uniforms.uN.value = map.n; this.uniforms.uBase.value = map.base;
    const u = map.utm;
    this.uniforms.uUtmE.value.set(u.ex, u.ey, u.e0 % 100, 0);
    this.uniforms.uUtmN.value.set(u.nx, u.ny, u.n0 % 100, 0);
    this.clear();
  }

  clear() {
    this.trail.length = 0; this.flat.fill(0); this.flatCount = 0; this.volume = 0; this.healing = 0;
    const r = this.renderer, old = r.getRenderTarget(), c = r.getClearColor(new THREE.Color()), al = r.getClearAlpha();
    r.setRenderTarget(this.rt); r.setClearColor(0, 1); r.clear(); r.setRenderTarget(old); r.setClearColor(c, al);
  }

  heal() { this.healing = 0.9; this.trail.length = 0; this.flat.fill(0); this.flatCount = 0; this.volume = 0; }

  // Natural height above grade, in levels; 0 where the car has already been.
  load(x, y) {
    const { n, e, base } = this.map, i = Math.floor(x), j = Math.floor(y);
    if (i < 0 || j < 0 || i >= n || j >= n) return 0;
    return this.flat[(j >> 1) * 512 + (i >> 1)] ? 0 : e[j * n + i] - base;
  }
  elevation(x, y) {
    const { n, e } = this.map, c = v => Math.max(0, Math.min(n - 1, Math.floor(v)));
    return e[c(y) * n + c(x)] * this.map.interval;
  }

  // Record a sweep of the car body from one point to another.
  cut(x0, y0, x1, y1, age = 0) {
    this.trail.push({ x0, y0, x1, y1, age, trim: this.trim });
    this.mark(x0, y0, x1, y1);
  }
  mark(x0, y0, x1, y1) {
    const R = LANE_R - this.trim, c = 512, { n, e, base, meta } = this.map, cell = (2 * meta.mpu) ** 2;
    const ax = Math.max(0, Math.floor((Math.min(x0, x1) - R) / 2)), bx = Math.min(c - 1, Math.ceil((Math.max(x0, x1) + R) / 2));
    const ay = Math.max(0, Math.floor((Math.min(y0, y1) - R) / 2)), by = Math.min(c - 1, Math.ceil((Math.max(y0, y1) + R) / 2));
    const dx = x1 - x0, dy = y1 - y0, l = dx * dx + dy * dy || 1;
    for (let j = ay; j <= by; j++) for (let i = ax; i <= bx; i++) {
      const k = j * c + i;
      if (this.flat[k]) continue;
      const px = i * 2 + 1 - x0, py = j * 2 + 1 - y0, t = Math.max(0, Math.min(1, (px * dx + py * dy) / l));
      if ((px - t * dx) ** 2 + (py - t * dy) ** 2 > R * R) continue;
      this.flat[k] = 1; this.flatCount++;
      this.volume += (e[(j * 2) * n + i * 2] - base) * this.map.interval * .3048 * cell;    // cubic metres
    }
  }

  // body: [x0,y0,x1,y1] of the car right now; always kept flat.
  update(dt, body) {
    const r = this.renderer, old = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = false; r.setRenderTarget(this.rt);
    if (this.healing > 0) {
      this.healing -= dt;
      this.fade.value = this.healing > 0 ? Math.exp(-dt * 6) : 0;
      r.render(this.fadeScene, this.cam);
    }
    let i = 0;
    const put = (s, k, trim) => {
      const q = 1 - (1 - k) ** 2;
      this.aSeg.array.set(s, i * 4);
      this.aCut.array[i * 2] = CUT.r0 + (CUT.r1 - CUT.r0) * q - trim;
      this.aCut.array[i * 2 + 1] = CUT.w0 + (CUT.w1 - CUT.w0) * q;
      i++;
    };
    const flush = () => {
      if (!i) return;
      this.stampGeo.instanceCount = i; this.aSeg.needsUpdate = this.aCut.needsUpdate = true;
      r.render(this.stampScene, this.cam); i = 0;
    };
    put(body, 0, this.trim);
    for (const s of this.trail) {
      s.age += dt;
      put([s.x0, s.y0, s.x1, s.y1], Math.min(1, s.age / TRAIL_LIFE), s.trim);
      if (i === MAX_STAMPS) flush();
    }
    flush();
    this.trail = this.trail.filter(s => s.age < TRAIL_LIFE);
    r.setRenderTarget(old); r.autoClear = auto;
  }
}
