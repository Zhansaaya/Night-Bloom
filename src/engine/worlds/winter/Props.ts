import * as THREE from 'three'
import { NOISE } from '../../shaders/common'
import type { SharedUniforms } from '../../shaders/common'
import { makeSkyLantern } from '../lanterns/geometry'
import { WINTER_COMMON, TC, LC, FC, type WinterUniforms } from './common'
import { GOLD_HOOK, makeBareTree, makeBranchLantern, makeFir, makeFirFar, makeGoldenLanternPost, makeStreetLamp } from './geometry'

/**
 * Everything that stands in the snow: firs and bare trees (near and far rings), golden lanterns
 * on crook posts, street lamps with light shafts, lanterns hanging from the trees and floating
 * magical lanterns, plus a soft glow for every light. Each kind is ONE instanced draw call:
 * instance i is a grid cell around the camera, the shader decides what (if anything) is there.
 */

const GRID = /* glsl */ `
uniform float uN;
uniform float uHalfNear;
uniform vec2 uFadeFar;
ivec2 gridOff(int id) {
  int N = int(uN + 0.5);
  int h = N / 2;
  return ivec2(id % N - h, id / N - h);
}
bool inNear(ivec2 off) {
  return uHalfNear >= 0.0 && abs(off.x) <= int(uHalfNear) && abs(off.y) <= int(uHalfNear);
}
vec2 rot2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
`

const HIDE = /* glsl */ `gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`

// ---------------- trees ----------------
const TREE_VERT = /* glsl */ `
attribute float aSnow;
attribute float aPart;
uniform float uKind;
varying vec3 vW;
varying vec3 vN;
varying vec2 vUv;
varying float vSnow;
varying float vPart;
varying float vSeed;
varying float vAO;
varying vec3 vLight;
${NOISE}
${WINTER_COMMON}
${GRID}
void main() {
  ivec2 off = gridOff(gl_InstanceID);
  if (inNear(off)) { ${HIDE} return; }
  ivec2 c = ivec2(floor(uCamPos.xz / TC)) + off;
  Tree T = treeAt(c);
  if (T.on <= 0.0 || abs(T.kind - uKind) > 0.5) { ${HIDE} return; }
  float dist = distance(T.xz, uCamPos.xz);
  float vis = T.on * (1.0 - smoothstep(uFadeFar.x, uFadeFar.y, dist));
  if (vis <= 0.0) { ${HIDE} return; }
  float by = terrainH(T.xz);
  vec3 p = position;
  p.xz *= T.wf;
  p *= T.h;
  p.xz = rot2(p.xz, T.rot);
  p.xz += treeSway(position.y, T.h, T.seed);
  vec3 wp = vec3(T.xz.x, by - (1.0 - vis) * T.h * 1.05, T.xz.y) + p;
  vec3 n = normal;
  n.xz /= T.wf;
  n.xz = rot2(n.xz, T.rot);
  n = normalize(n);
  vW = wp;
  vN = n;
  vUv = uv;
  vSnow = aSnow;
  vPart = aPart;
  vSeed = T.seed;
  vAO = mix(0.5, 1.0, smoothstep(0.05, 0.85, position.y));
  if (aPart > 0.5 && aPart < 2.5) vAO *= mix(0.55, 1.0, uv.y);
  vec3 L = winterLights(wp, by, n, 1.0, false, false);
  if (uTreeLantern > 0.0) {
    for (int s = 0; s < 2; s++) {
      TL tl = treeLantern(c, T, s, by);
      if (tl.on <= 0.0) continue;
      vec3 dv = tl.center - wp;
      float d2 = dot(dv, dv);
      float d = sqrt(d2);
      float ndl = max(dot(n, dv / max(d, 1e-3)) * 0.8 + 0.2, 0.0);
      L += TREE_LIGHT * (2.2 * tl.size * tl.on * flick(tl.seed) * ndl * lwin(d, 5.45) / (1.0 + d2 * 0.4)) * uLanternBright;
    }
  }
  vLight = L;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`

const TREE_FRAG = /* glsl */ `
uniform float uSnowLight;
uniform float uFeather;
uniform float uKind;
varying vec3 vW;
varying vec3 vN;
varying vec2 vUv;
varying float vSnow;
varying float vPart;
varying float vSeed;
varying float vAO;
varying vec3 vLight;
${NOISE}
${WINTER_COMMON}
void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  if (uFeather > 0.5 && vPart > 0.5 && vPart < 2.5) {
    // feathery needle edges of the fronds
    float e = abs(vUv.x - 0.5) * 2.0;
    // spiky side shoots along the edge, small gaps between needle clumps
    float fingers = pow(abs(sin(vUv.y * 22.0 + vSeed * 31.0 + (vUv.x > 0.5 ? 1.3 : 0.0))), 0.6);
    float jag = vnoise2(vec2(vUv.y * 60.0 + vSeed * 17.0, vUv.x * 3.0 + vSeed * 5.0));
    if (e > 0.42 + 0.5 * fingers * (0.6 + 0.4 * jag) || vUv.y > 0.9 + 0.1 * jag) discard;
    if (e > 0.3 && vnoise2(vUv * vec2(9.0, 70.0) + vSeed * 13.0) < (e - 0.3) * 0.45) discard;
  }
  float nz = vnoise3(vW * 1.9 + vSeed * 10.0);
  float snow;
  vec3 base;
  if (vPart < 0.5 || vPart > 2.5) {
    // bark: snow only on the upper side of branches
    base = vec3(0.045, 0.036, 0.03) * (0.8 + 0.4 * nz);
    snow = smoothstep(0.28, 0.7, n.y + (nz - 0.5) * 0.35) * (vPart > 2.5 ? 1.0 : 0.6);
  } else {
    base = mix(vec3(0.012, 0.03, 0.026), vec3(0.03, 0.05, 0.04), nz);
    // needle streaks
    base *= 0.7 + 0.3 * sin(vUv.y * 95.0 + abs(vUv.x - 0.5) * 26.0 + vSeed * 40.0);
    float lump = vnoise3(vW * 4.3 + vSeed * 3.0);
    snow = smoothstep(0.25, 0.55, vSnow * (0.55 + 0.6 * nz + 0.35 * lump) - abs(vUv.x - 0.5) * 0.5) * smoothstep(0.05, 0.5, n.y);
    if (vPart > 1.5) snow = 0.0;
  }
  vec3 alb = mix(base, vec3(0.86, 0.89, 0.93), snow);
  vec3 col = moonLit(n, alb, vAO) * uSnowLight + alb * vLight * mix(0.7, 1.0, vAO);
  col = winterFog(col, vW);
  gl_FragColor = vec4(col, 1.0);
}
`

// ---------------- lanterns ----------------
const LAMP_VERT = /* glsl */ `
attribute float aPart;
attribute float aSwing;
uniform float uKind;
uniform vec3 uHook;
varying vec3 vW;
varying vec3 vN;
varying vec2 vUv;
varying float vPart;
varying float vSeed;
varying vec3 vLight;
varying float vOn;
${NOISE}
${WINTER_COMMON}
${GRID}
void main() {
  ivec2 off = gridOff(gl_InstanceID);
  ivec2 c = ivec2(floor(uCamPos.xz / LC)) + off;
  Lamp L = lampAt(c);
  if (L.on <= 0.0 || abs(L.kind - uKind) > 0.5) { ${HIDE} return; }
  float dist = distance(L.xz, uCamPos.xz);
  float vis = L.on * (1.0 - smoothstep(uFadeFar.x, uFadeFar.y, dist));
  if (vis <= 0.0) { ${HIDE} return; }
  float by = terrainH(L.xz);
  float r = L.seed * 6.2831853;
  vec3 p = position;
  vec3 n = normal;
  vec3 src;
  if (uKind < 0.5) {
    mat3 R = alignDown(hangDir(0.45, L.seed));
    if (aSwing > 0.5) { p = uHook + R * p; n = R * n; }
    src = uHook + R * vec3(0.0, -0.44, 0.0);
  } else {
    src = vec3(0.74, 4.8, 0.0);
  }
  p.xz = rot2(p.xz, r);
  n.xz = rot2(n.xz, r);
  src.xz = rot2(src.xz, r);
  vec3 base = vec3(L.xz.x, by - (1.0 - vis) * 5.5, L.xz.y);
  vec3 wp = base + p;
  src += base;
  vec3 dv = src - wp;
  float d2 = dot(dv, dv);
  float d = sqrt(d2);
  float ndl = max(dot(normalize(n), dv / max(d, 1e-3)) * 0.8 + 0.2, 0.0);
  vec3 lc = uKind < 0.5 ? GOLD_LIGHT * 1.6 : STREET_LIGHT * 2.0;
  float spot = uKind < 0.5 ? 1.0 : smoothstep(-0.1, 0.6, dv.y / max(d, 1e-3));
  vLight = lc * (ndl * spot * flick(L.seed) / (1.0 + d2 * 2.5)) * uLanternBright;
  vW = wp;
  vN = n;
  vUv = uv;
  vPart = aPart;
  vSeed = L.seed;
  vOn = L.on;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`

const BRANCH_VERT = /* glsl */ `
attribute float aPart;
varying vec3 vW;
varying vec3 vN;
varying vec2 vUv;
varying float vPart;
varying float vSeed;
varying vec3 vLight;
varying float vOn;
${NOISE}
${WINTER_COMMON}
${GRID}
void main() {
  int cid = gl_InstanceID / 2;
  int slot = gl_InstanceID - cid * 2;
  ivec2 off = gridOff(cid);
  ivec2 c = ivec2(floor(uCamPos.xz / TC)) + off;
  Tree T = treeAt(c);
  if (T.on <= 0.0) { ${HIDE} return; }
  float dist = distance(T.xz, uCamPos.xz);
  float by = terrainH(T.xz);
  TL L = treeLantern(c, T, slot, by);
  float vis = L.on * (1.0 - smoothstep(uFadeFar.x, uFadeFar.y, dist));
  if (vis <= 0.0) { ${HIDE} return; }
  vec3 p = position;
  if (aPart > 4.5) p.y *= L.len;
  else { p *= L.size * vis; p.y -= L.len; }
  mat3 R = alignDown(L.dir);
  vec3 wp = L.anchor + R * p;
  vec3 n = R * normal;
  vec3 src = L.center;
  vec3 dv = src - wp;
  float d2 = dot(dv, dv);
  float d = sqrt(d2);
  float ndl = max(dot(normalize(n), dv / max(d, 1e-3)) * 0.8 + 0.2, 0.0);
  vLight = TREE_LIGHT * 1.4 * (ndl * flick(L.seed) / (1.0 + d2 * 8.0)) * uLanternBright;
  vW = wp;
  vN = n;
  vUv = uv;
  vPart = aPart;
  vSeed = L.seed;
  vOn = vis;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`

const FLOAT_VERT = /* glsl */ `
attribute float aPart;
varying vec3 vW;
varying vec3 vN;
varying vec2 vUv;
varying float vPart;
varying float vSeed;
varying vec3 vLight;
varying float vOn;
${NOISE}
${WINTER_COMMON}
${GRID}
void main() {
  ivec2 off = gridOff(gl_InstanceID);
  ivec2 c = ivec2(floor(uCamPos.xz / FC)) + off;
  vec2 xz = (vec2(c) + 0.2 + 0.6 * vec2(r01(c, 72u), r01(c, 73u))) * FC;
  Flo F = floatAt(c, terrainH(xz));
  float dist = distance(F.p.xz, uCamPos.xz);
  float vis = F.on * (1.0 - smoothstep(uFadeFar.x, uFadeFar.y, dist));
  if (vis <= 0.0) { ${HIDE} return; }
  vec3 p = position * F.size * vis;
  float tilt = sin(uTime * 0.4 + F.seed * 30.0) * 0.06;
  p.xy = rot2(p.xy, tilt);
  vec3 wp = F.p + p;
  vec3 n = normal;
  n.xy = rot2(n.xy, tilt);
  vLight = FLOAT_LIGHT * 1.2 * uLanternBright;
  vW = wp;
  vN = n;
  vUv = uv;
  vPart = aPart;
  vSeed = F.seed;
  vOn = vis;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`

const LANTERN_FRAG = /* glsl */ `
uniform float uSnowLight;
uniform float uType; // 0 golden post, 1 street lamp, 2 branch lantern, 3 floating
uniform float uGlow;
varying vec3 vW;
varying vec3 vN;
varying vec2 vUv;
varying float vPart;
varying float vSeed;
varying vec3 vLight;
varying float vOn;
${NOISE}
${WINTER_COMMON}
void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 V = normalize(uCamPos - vW);
  float fl = flick(vSeed);
  float bright = uLanternBright * uGlow;
  vec3 col;
  float snowCap = smoothstep(0.55, 0.85, n.y + (vnoise3(vW * 9.0) - 0.5) * 0.3) * (uType < 1.5 ? 1.0 : 0.0);
  if (uType > 2.5) {
    // floating paper lantern, glowing from its flame at the bottom
    if (vPart < 0.5) {
      float g = mix(2.4, 1.1, clamp(vUv.y, 0.0, 1.0));
      col = vec3(1.0, 0.5, 0.2) * g * fl * bright;
    } else if (vPart > 2.5) col = vec3(1.0, 0.78, 0.45) * 5.0 * fl * bright;
    else col = vec3(0.05) + vLight * 0.2;
  } else if (vPart > 4.5) {
    col = vec3(0.02) + moonLit(n, vec3(0.05), 1.0);
  } else if (vPart > 3.5) {
    // candle
    col = vec3(0.95, 0.86, 0.7) * (0.25 + vLight * 0.6);
  } else if (vPart > 2.5) {
    col = vec3(1.0, 0.78, 0.45) * 5.0 * fl * bright;
  } else if (vPart > 1.5) {
    // glass / diffuser: warm light with a soft gradient
    if (uType > 0.5 && uType < 1.5) col = vec3(1.0, 0.8, 0.56) * 3.4 * fl * bright;
    else {
      float g = 0.75 + 0.45 * sin(3.1416 * clamp(vUv.y, 0.0, 1.0));
      float rim = pow(1.0 - abs(dot(n, V)), 2.0);
      col = (uType > 1.5 ? vec3(1.0, 0.6, 0.26) : vec3(1.0, 0.62, 0.28)) * (1.7 * g + rim * 0.6) * fl * bright;
    }
  } else if (vPart > 0.5) {
    // gold / brass frame: lit by its own flame, a little moon sheen
    vec3 alb = vec3(0.78, 0.52, 0.2);
    vec3 Hm = normalize(uMoonDir + V);
    col = moonLit(n, alb * 0.5, 1.0) * uSnowLight + alb * vLight * 1.6 + vec3(0.6, 0.7, 0.9) * pow(max(dot(n, Hm), 0.0), 40.0) * 0.4 * uMoonLight;
    col = mix(col, moonLit(n, vec3(0.88, 0.9, 0.94), 1.0) * uSnowLight + vLight * 0.6, snowCap);
  } else {
    // dark iron
    vec3 alb = vec3(0.03, 0.03, 0.032);
    vec3 Hm = normalize(uMoonDir + V);
    col = moonLit(n, alb, 1.0) * uSnowLight + alb * vLight * 3.0 + vec3(0.5, 0.6, 0.8) * pow(max(dot(n, Hm), 0.0), 30.0) * 0.08 * uMoonLight;
    col = mix(col, moonLit(n, vec3(0.88, 0.9, 0.94), 1.0) * uSnowLight + vLight * 0.6, snowCap);
  }
  col = winterFog(col, vW);
  gl_FragColor = vec4(col, 1.0);
}
`

// ---------------- glows and light shafts ----------------
const GLOW_VERT = /* glsl */ `
uniform float uType; // 0 lamps, 1 tree lanterns, 2 floating
uniform float uSlots;
uniform vec3 uHook;
uniform float uProjScale;
uniform float uPixelRatio;
uniform float uGlow;
varying vec3 vColor;
varying float vAlpha;
${NOISE}
${WINTER_COMMON}
${GRID}
void hide() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; vColor = vec3(0.0); }
void main() {
  int slots = int(uSlots + 0.5);
  int cid = gl_VertexID / slots;
  int slot = gl_VertexID - cid * slots;
  ivec2 off = gridOff(cid);
  vec3 p;
  float on;
  float size;
  vec3 col;
  float seed;
  if (uType < 0.5) {
    ivec2 c = ivec2(floor(uCamPos.xz / LC)) + off;
    Lamp L = lampAt(c);
    on = L.on;
    if (on <= 0.0) { hide(); return; }
    float by = terrainH(L.xz);
    float r = L.seed * 6.2831853;
    vec3 lp;
    if (L.kind < 0.5) {
      lp = uHook + alignDown(hangDir(0.45, L.seed)) * vec3(0.0, -0.44, 0.0);
      size = 1.5;
      col = GOLD_LIGHT * 1.3;
    } else {
      lp = vec3(0.74, 4.82, 0.0);
      size = 2.0;
      col = STREET_LIGHT * 1.3;
    }
    lp.xz = rot2(lp.xz, r);
    p = vec3(L.xz.x, by, L.xz.y) + lp;
    seed = L.seed;
  } else if (uType < 1.5) {
    ivec2 c = ivec2(floor(uCamPos.xz / TC)) + off;
    Tree T = treeAt(c);
    if (T.on <= 0.0) { hide(); return; }
    float by = terrainH(T.xz);
    TL L = treeLantern(c, T, slot, by);
    on = L.on;
    if (on <= 0.0) { hide(); return; }
    p = L.center;
    size = 1.35 * L.size;
    col = TREE_LIGHT * 1.5;
    seed = L.seed;
  } else {
    ivec2 c = ivec2(floor(uCamPos.xz / FC)) + off;
    vec2 xz = (vec2(c) + 0.2 + 0.6 * vec2(r01(c, 72u), r01(c, 73u))) * FC;
    Flo F = floatAt(c, terrainH(xz));
    on = F.on;
    if (on <= 0.0) { hide(); return; }
    p = F.p + vec3(0.0, 0.45 * F.size, 0.0);
    size = 1.7 * F.size;
    col = FLOAT_LIGHT * 1.25;
    seed = F.seed;
  }
  float dist = distance(p, uCamPos);
  float far = 1.0 - smoothstep(uFadeFar.x, uFadeFar.y, dist);
  // in fog and falling snow the glow spreads wider and gets softer
  float fogT = exp(-pow(dist * uFogDensity, 1.25));
  size *= 1.0 + (1.0 - fogT) * 1.6 + uGust * 0.4;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  if (-mv.z < 0.2) { hide(); return; }
  float px = size * uProjScale / -mv.z;
  float a = on * far * pow(fogT, 0.6) * flick(seed) * uLanternBright * uGlow;
  float minPx = 2.5 * max(uPixelRatio, 0.6);
  if (px < minPx) { a *= px * px / (minPx * minPx); px = minPx; }
  px = min(px, 520.0);
  vColor = col;
  vAlpha = a;
  gl_PointSize = px;
  gl_Position = projectionMatrix * mv;
}
`

const GLOW_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  float core = exp(-r2 * 46.0);
  float halo = exp(-r2 * 7.0) * 0.32 + exp(-r2 * 2.2) * 0.1;
  float edge = 1.0 - smoothstep(0.65, 1.0, r2);
  gl_FragColor = vec4(vColor * (core * 1.3 + halo) * vAlpha * edge, 1.0);
}
`

const CONE_VERT = /* glsl */ `
varying vec3 vW;
varying vec3 vN;
varying float vT;
varying float vA;
${NOISE}
${WINTER_COMMON}
${GRID}
void main() {
  ivec2 off = gridOff(gl_InstanceID);
  ivec2 c = ivec2(floor(uCamPos.xz / LC)) + off;
  Lamp L = lampAt(c);
  if (L.on <= 0.0 || L.kind < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
  float dist = distance(L.xz, uCamPos.xz);
  float vis = L.on * (1.0 - smoothstep(uFadeFar.x, uFadeFar.y, dist));
  float by = terrainH(L.xz);
  float r = L.seed * 6.2831853;
  vec3 p = position;
  float H = 4.82;
  vec3 top = vec3(0.74, H, 0.0);
  vec3 lp = top + vec3(p.x, p.y * H, p.z);
  lp.xz = rot2(lp.xz, r);
  vec3 wp = vec3(L.xz.x, by, L.xz.y) + lp;
  vec3 n = normal;
  n.xz = rot2(n.xz, r);
  vW = wp;
  vN = n;
  vT = -p.y;
  vA = vis * flick(L.seed);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`

const CONE_FRAG = /* glsl */ `
uniform float uConeK;
uniform float uGlow;
varying vec3 vW;
varying vec3 vN;
varying float vT;
varying float vA;
${NOISE}
${WINTER_COMMON}
void main() {
  vec3 V = normalize(uCamPos - vW);
  vec3 n = normalize(vN);
  float f = abs(dot(n, V));
  float edge = pow(f, 2.2);
  float v = smoothstep(0.0, 0.08, vT) * mix(1.0, 0.25, vT);
  float shimmer = 0.75 + 0.25 * vnoise3(vec3(vW.x - uWindOff.x, vW.y * 1.5 + uTime * 1.2, vW.z - uWindOff.y) * 1.4);
  float dist = length(uCamPos - vW);
  float fogT = exp(-pow(dist * uFogDensity, 1.25));
  float a = uConeK * edge * v * vA * shimmer * fogT * uLanternBright * uGlow;
  gl_FragColor = vec4(STREET_LIGHT * a, 1.0);
}
`

function instanced(geo: THREE.BufferGeometry, count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry()
  g.index = geo.index
  for (const name of Object.keys(geo.attributes)) g.setAttribute(name, geo.getAttribute(name))
  g.instanceCount = count
  return g
}

function pointsGeo(count: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
  return g
}

export interface PropsOptions {
  nearTrees: number // grid side of the detailed tree ring
  farTrees: number // grid side of the far ring
}

export class Props {
  readonly group = new THREE.Group()
  readonly firAnchors: THREE.Vector3[]
  readonly bareAnchors: THREE.Vector3[]
  private feather = { value: 1 }
  private coneK = { value: 0.1 }
  private shadow = 0
  private meshes: THREE.Object3D[] = []

  constructor(shared: SharedUniforms, W: WinterUniforms, extra: Record<string, THREE.IUniform>, o: PropsOptions) {
    const fir = makeFir(4242)
    const bare = makeBareTree(1717)
    this.firAnchors = fir.anchors
    this.bareAnchors = bare.anchors
    const base = { uTime: shared.uTime, uCamPos: shared.uCamPos, ...W, ...extra }
    const grid = (n: number, halfNear: number, fade: [number, number]) => ({
      uN: { value: n },
      uHalfNear: { value: halfNear },
      uFadeFar: { value: new THREE.Vector2(fade[0], fade[1]) },
    })
    const nearR = ((o.nearTrees - 1) / 2) * TC
    const farR = ((o.farTrees - 1) / 2) * TC
    const nearHalf = (o.nearTrees - 1) / 2

    const tree = (geo: THREE.BufferGeometry, n: number, halfNear: number, fade: [number, number], kind: number, feather: boolean, side: THREE.Side) => {
      const m = new THREE.Mesh(
        instanced(geo, n * n),
        new THREE.ShaderMaterial({
          uniforms: { ...base, ...grid(n, halfNear, fade), uKind: { value: kind }, uFeather: feather ? this.feather : { value: 0 } },
          vertexShader: TREE_VERT,
          fragmentShader: TREE_FRAG,
          side,
        }),
      )
      m.frustumCulled = false
      this.add(m)
    }
    // near firs fade at the edge of the near ring only if there is no far ring behind them
    tree(fir.geo, o.nearTrees, -1, [nearR + 50, nearR + 60], 0, true, THREE.DoubleSide)
    tree(bare.geo, o.nearTrees, -1, [nearR - 8, nearR - 1], 1, false, THREE.FrontSide)
    tree(makeFirFar(), o.farTrees, nearHalf, [farR - 30, farR - 4], 0, false, THREE.DoubleSide)

    // golden lanterns on posts and street lamps
    const LN = 21
    const lampR = ((LN - 1) / 2) * LC
    const lamp = (geo: THREE.BufferGeometry, kind: number) => {
      const m = new THREE.Mesh(
        instanced(geo, LN * LN),
        new THREE.ShaderMaterial({
          uniforms: { ...base, ...grid(LN, -1, [lampR - 40, lampR - 8]), uKind: { value: kind }, uHook: { value: GOLD_HOOK }, uType: { value: kind }, uGlow: shared.uGlow },
          vertexShader: LAMP_VERT,
          fragmentShader: LANTERN_FRAG,
        }),
      )
      m.frustumCulled = false
      this.add(m)
    }
    lamp(makeGoldenLanternPost(), 0)
    lamp(makeStreetLamp(), 1)

    // lanterns hanging from the trees (near ring), floating lanterns
    const branch = new THREE.Mesh(
      instanced(makeBranchLantern(), o.nearTrees * o.nearTrees * 2),
      new THREE.ShaderMaterial({
        uniforms: { ...base, ...grid(o.nearTrees, -1, [nearR - 10, nearR - 2]), uType: { value: 2 }, uGlow: shared.uGlow },
        vertexShader: BRANCH_VERT,
        fragmentShader: LANTERN_FRAG,
        side: THREE.DoubleSide,
      }),
    )
    branch.frustumCulled = false
    this.add(branch)

    const FN = 27
    const floatR = ((FN - 1) / 2) * FC
    const sky = makeSkyLantern()
    const floating = new THREE.Mesh(
      instanced(sky, FN * FN),
      new THREE.ShaderMaterial({
        uniforms: { ...base, ...grid(FN, -1, [floatR - 40, floatR - 8]), uType: { value: 3 }, uGlow: shared.uGlow },
        vertexShader: FLOAT_VERT,
        fragmentShader: LANTERN_FRAG,
        side: THREE.DoubleSide,
      }),
    )
    floating.frustumCulled = false
    this.add(floating)

    // light shafts under the street lamps
    const coneGeo = new THREE.CylinderGeometry(0.18, 2.8, 1, 28, 1, true)
    coneGeo.translate(0, -0.5, 0)
    const cone = new THREE.Mesh(
      instanced(coneGeo, LN * LN),
      new THREE.ShaderMaterial({
        uniforms: { ...base, ...grid(LN, -1, [lampR * 0.5, lampR * 0.6]), uConeK: this.coneK, uGlow: shared.uGlow },
        vertexShader: CONE_VERT,
        fragmentShader: CONE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    )
    cone.frustumCulled = false
    cone.renderOrder = 4
    this.add(cone)

    // glows: lamps, tree lanterns (far ring, so the forest twinkles to the horizon), floating
    const glow = (type: number, n: number, slots: number, fade: [number, number]) => {
      const pts = new THREE.Points(
        pointsGeo(n * n * slots),
        new THREE.ShaderMaterial({
          uniforms: {
            ...base, ...grid(n, -1, fade), uType: { value: type }, uSlots: { value: slots }, uHook: { value: GOLD_HOOK },
            uProjScale: shared.uProjScale, uPixelRatio: shared.uPixelRatio, uGlow: shared.uGlow,
          },
          vertexShader: GLOW_VERT,
          fragmentShader: GLOW_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      )
      pts.frustumCulled = false
      pts.renderOrder = 6
      this.add(pts)
    }
    glow(0, LN, 1, [lampR - 40, lampR - 8])
    glow(1, o.farTrees, 2, [farR - 30, farR - 4])
    glow(2, FN, 1, [floatR - 40, floatR - 8])
    void this.shadow
  }

  private add(o: THREE.Object3D) {
    this.group.add(o)
    this.meshes.push(o)
  }

  setFeather(on: boolean) {
    this.feather.value = on ? 1 : 0
  }

  setCone(k: number) {
    this.coneK.value = k
  }
}
