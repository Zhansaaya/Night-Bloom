import * as THREE from 'three'

/**
 * WINTER DREAMS places everything procedurally on endless grids of cells: trees, lantern posts,
 * street lamps and floating lanterns. A cell's content comes from an integer hash of its
 * coordinates, so the GPU can find every object (and every light!) near any point without
 * any lists, and the CPU can repeat exactly the same calculation (camera vs. tree trunks).
 */

export const TC = 9 // tree cell, metres
export const LC = 21 // lamp cell
export const FC = 16 // floating lantern cell
/** fir crown radius relative to the tree height */
export const FIR_R = 0.2
/** bare tree crown radius relative to the height */
export const BARE_R = 0.3

export interface WinterUniforms {
  [k: string]: THREE.IUniform
  uTreeProb: { value: number }
  uTreeScale: { value: number }
  uFirShare: { value: number }
  uTreeLantern: { value: number }
  uLampProb: { value: number }
  uFloatProb: { value: number }
  uLanternBright: { value: number }
  uSway: { value: number }
  uGust: { value: number }
  uWindVel: { value: THREE.Vector2 }
  uWindOff: { value: THREE.Vector2 }
  uMoonDir: { value: THREE.Vector3 }
  uMoonLight: { value: number }
  uSkyAmb: { value: THREE.Vector3 }
  uFogColor: { value: THREE.Vector3 }
  uFogDensity: { value: number }
  uFogWave: { value: number }
  uFirAnchors: { value: THREE.Vector3[] }
  uBareAnchors: { value: THREE.Vector3[] }
  uShadowSteps: { value: number }
}

// ---------------- the same hash and terrain on the CPU ----------------
export function ihash(x: number): number {
  x >>>= 0
  x ^= x >>> 16
  x = Math.imul(x, 0x7feb352d) >>> 0
  x ^= x >>> 15
  x = Math.imul(x, 0x846ca68b) >>> 0
  x ^= x >>> 16
  return x >>> 0
}
export function hcell(cx: number, cz: number, s: number): number {
  return ihash((Math.imul(cx, 0x8da6b343) ^ ihash((Math.imul(cz, 0xd8163841) ^ s) >>> 0)) >>> 0)
}
export function r01(cx: number, cz: number, s: number): number {
  return (hcell(cx, cz, s) >>> 8) / 16777216
}
function vnz(x: number, z: number, s: number): number {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  let fx = x - ix
  let fz = z - iz
  fx = fx * fx * (3 - 2 * fx)
  fz = fz * fz * (3 - 2 * fz)
  const a = r01(ix, iz, s)
  const b = r01(ix + 1, iz, s)
  const c = r01(ix, iz + 1, s)
  const d = r01(ix + 1, iz + 1, s)
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz
}
export function terrainH(x: number, z: number): number {
  return (vnz(x / 97, z / 97, 101) - 0.5) * 6 + (vnz(x / 33, z / 33, 102) - 0.5) * 2 + (vnz(x / 13, z / 13, 103) - 0.5) * 0.5
}


export interface Probs {
  trees: number
  treeScale: number
  firShare: number
  lamps: number
}

export interface TreeInfo {
  on: number
  x: number
  z: number
  h: number
  wf: number
  kind: number
}

export function lampOn(cx: number, cz: number, p: Probs): { on: number; x: number; z: number } {
  const e = r01(cx, cz, 31)
  return {
    on: p.lamps >= e ? 1 : 0,
    x: (cx + 0.2 + 0.6 * r01(cx, cz, 32)) * LC,
    z: (cz + 0.2 + 0.6 * r01(cx, cz, 33)) * LC,
  }
}

export function treeAt(cx: number, cz: number, p: Probs): TreeInfo {
  const e = r01(cx, cz, 21)
  const t: TreeInfo = {
    on: p.trees >= e ? 1 : 0,
    x: (cx + 0.2 + 0.6 * r01(cx, cz, 22)) * TC,
    z: (cz + 0.2 + 0.6 * r01(cx, cz, 23)) * TC,
    h: (9 + 8 * r01(cx, cz, 24)) * p.treeScale,
    wf: 0.85 + 0.3 * r01(cx, cz, 25),
    kind: r01(cx, cz, 27) >= p.firShare ? 1 : 0,
  }
  if (t.on > 0) {
    const l = lampOn(Math.floor(t.x / LC), Math.floor(t.z / LC), p)
    if (l.on > 0 && Math.hypot(l.x - t.x, l.z - t.z) < 4) t.on = 0
    // a clearing where the journey starts
    if (Math.hypot(t.x, t.z) < 7) t.on = 0
  }
  return t
}

// ---------------- GLSL ----------------
export const WINTER_COMMON = /* glsl */ `
#define TC ${TC.toFixed(1)}
#define LC ${LC.toFixed(1)}
#define FC ${FC.toFixed(1)}
#define FIR_R ${FIR_R.toFixed(3)}
#define BARE_R ${BARE_R.toFixed(3)}
uniform float uTime;
uniform vec3 uCamPos;
uniform float uTreeProb;
uniform float uTreeScale;
uniform float uFirShare;
uniform float uTreeLantern;
uniform float uLampProb;
uniform float uFloatProb;
uniform float uLanternBright;
uniform float uSway;
uniform float uGust;
uniform vec2 uWindVel;
uniform vec2 uWindOff;
uniform vec3 uMoonDir;
uniform float uMoonLight;
uniform vec3 uSkyAmb;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFogWave;
uniform vec3 uFirAnchors[8];
uniform vec3 uBareAnchors[8];
uniform float uShadowSteps;

uint ihash(uint x) {
  x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u;
  return x;
}
uint hcell(ivec2 c, uint s) {
  return ihash((uint(c.x) * 0x8da6b343u) ^ ihash((uint(c.y) * 0xd8163841u) ^ s));
}
float r01(ivec2 c, uint s) { return float(hcell(c, s) >> 8u) * (1.0 / 16777216.0); }
float vnz(vec2 p, uint s) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  ivec2 c = ivec2(i);
  float a = r01(c, s);
  float b = r01(c + ivec2(1, 0), s);
  float cc = r01(c + ivec2(0, 1), s);
  float d = r01(c + ivec2(1, 1), s);
  return a + (b - a) * f.x + (cc - a) * f.y + (a - b - cc + d) * f.x * f.y;
}
float terrainH(vec2 p) {
  return (vnz(p * (1.0 / 97.0), 101u) - 0.5) * 6.0 + (vnz(p * (1.0 / 33.0), 102u) - 0.5) * 2.0 + (vnz(p * (1.0 / 13.0), 103u) - 0.5) * 0.5;
}

struct Lamp { float on; vec2 xz; float kind; float seed; };
Lamp lampAt(ivec2 c) {
  Lamp L;
  float e = r01(c, 31u);
  L.on = step(e, uLampProb);
  L.xz = (vec2(c) + 0.2 + 0.6 * vec2(r01(c, 32u), r01(c, 33u))) * LC;
  L.kind = step(0.55, r01(c, 34u)); // 0 golden lantern on a crook post, 1 street lamp
  L.seed = r01(c, 35u);
  return L;
}

struct Tree { float on; vec2 xz; float h; float wf; float rot; float kind; float seed; };
Tree treeAt(ivec2 c) {
  Tree T;
  float e = r01(c, 21u);
  T.on = step(e, uTreeProb);
  if (T.on <= 0.0) return T;
  T.xz = (vec2(c) + 0.2 + 0.6 * vec2(r01(c, 22u), r01(c, 23u))) * TC;
  Lamp l = lampAt(ivec2(floor(T.xz / LC)));
  if ((l.on > 0.0 && distance(l.xz, T.xz) < 4.0) || length(T.xz) < 7.0) { T.on = 0.0; return T; }
  T.h = mix(9.0, 17.0, r01(c, 24u)) * uTreeScale;
  T.wf = mix(0.85, 1.15, r01(c, 25u));
  T.rot = r01(c, 26u) * 6.2831853;
  T.kind = step(uFirShare, r01(c, 27u));
  T.seed = r01(c, 28u);
  return T;
}

/** wind bends the crowns, the trunk stays still */
vec2 treeSway(float hn, float H, float seed) {
  float w = length(uWindVel);
  vec2 d = w > 0.01 ? uWindVel / w : vec2(0.0);
  float osc = sin(uTime * (0.8 + seed * 0.5) + seed * 30.0) * 0.6 + sin(uTime * (1.9 + seed) + seed * 11.0) * 0.4;
  float amp = H * hn * hn * (0.002 * w + 0.0015 * w * osc * (0.4 + uGust));
  return d * amp + vec2(-d.y, d.x) * amp * 0.2 * osc;
}

/** direction of a hanging lantern's string: leaning with the wind and swinging */
vec3 hangDir(float len, float seed) {
  vec2 lean = uWindVel * 0.011 * (1.0 + uGust * 0.8);
  float om = sqrt(9.8 / max(len, 0.2));
  float a = uSway * (0.05 + 0.2 * uGust);
  vec2 sw = vec2(sin(uTime * om + seed * 40.0), sin(uTime * om * 0.93 + seed * 17.0 + 1.3)) * a;
  vec2 t = clamp(lean + sw, vec2(-0.9), vec2(0.9));
  return normalize(vec3(t.x, -1.0, t.y));
}

/** rotation that turns (0,-1,0) into d */
mat3 alignDown(vec3 d) {
  vec3 v = vec3(-d.z, 0.0, d.x);
  float k = 1.0 / (1.0 - d.y);
  mat3 vx = mat3(0.0, v.z, -v.y, -v.z, 0.0, v.x, v.y, -v.x, 0.0);
  return mat3(1.0) + vx + vx * vx * k;
}

struct TL { float on; vec3 anchor; vec3 center; vec3 dir; float len; float seed; float size; };
TL treeLantern(ivec2 c, Tree T, int slot, float baseY) {
  TL L;
  float e = r01(c, 51u + uint(slot));
  float p = uTreeLantern * (slot == 0 ? 1.0 : 0.7);
  L.on = T.on * step(e, p);
  uint hk = hcell(c, 41u);
  int k = slot == 0 ? int(hk & 7u) : (int((hk & 7u) + 1u + ((hk >> 3u) % 7u)) & 7);
  vec3 a = T.kind < 0.5 ? uFirAnchors[k] : uBareAnchors[k];
  a.xz *= T.wf;
  a *= T.h;
  float cs = cos(T.rot), sn = sin(T.rot);
  a.xz = vec2(cs * a.x - sn * a.z, sn * a.x + cs * a.z);
  L.anchor = vec3(T.xz.x + a.x, baseY + a.y, T.xz.y + a.z);
  L.anchor.xz += treeSway(a.y / T.h, T.h, T.seed);
  L.seed = r01(c, 61u + uint(slot));
  L.len = T.kind < 0.5 ? mix(0.3, 0.65, L.seed) : mix(0.4, 1.3, L.seed);
  L.size = mix(0.85, 1.25, r01(c, 63u + uint(slot)));
  L.dir = hangDir(L.len, L.seed);
  L.center = L.anchor + L.dir * (L.len + 0.2 * L.size);
  return L;
}

struct Flo { float on; vec3 p; float seed; float size; };
Flo floatAt(ivec2 c, float gy) {
  Flo F;
  float e = r01(c, 71u);
  F.on = step(e, uFloatProb);
  vec2 xz = (vec2(c) + 0.2 + 0.6 * vec2(r01(c, 72u), r01(c, 73u))) * FC;
  F.seed = r01(c, 74u);
  float h = 3.5 + 24.0 * pow(r01(c, 75u), 1.6);
  float s = F.seed;
  F.p = vec3(xz.x, gy + h, xz.y) + vec3(sin(uTime * 0.05 + s * 20.0) * 2.5, sin(uTime * 0.23 + s * 9.0) * 0.7, cos(uTime * 0.043 + s * 13.0) * 2.5);
  F.size = mix(0.6, 1.0, r01(c, 76u));
  return F;
}

float lwin(float d, float R) { float x = clamp(1.0 - (d * d) / (R * R), 0.0, 1.0); return x * x; }
float flick(float s) { return 0.9 + 0.06 * sin(uTime * (8.0 + s * 6.0) + s * 50.0) + 0.04 * sin(uTime * (3.1 + s * 2.0) + s * 20.0); }

const vec3 GOLD_LIGHT = vec3(1.0, 0.6, 0.26);
const vec3 STREET_LIGHT = vec3(1.0, 0.75, 0.47);
const vec3 TREE_LIGHT = vec3(1.0, 0.57, 0.23);
const vec3 FLOAT_LIGHT = vec3(1.0, 0.5, 0.2);

vec3 lampLightPos(Lamp L, float gy) {
  float r = L.seed * 6.2831853;
  vec2 arm = vec2(cos(r), sin(r)) * (L.kind < 0.5 ? 0.62 : 0.74);
  return vec3(L.xz.x + arm.x, gy + (L.kind < 0.5 ? 2.6 : 4.5), L.xz.y + arm.y);
}

/**
 * Warm light of every lantern near p. gy = ground height under p (all lights are placed
 * relative to it), n = surface normal, nW = how much the normal matters (0 for snowflakes).
 */
vec3 winterLights(vec3 p, float gy, vec3 n, float nW, bool trees, bool floating) {
  vec3 sum = vec3(0.0);
  if (uLampProb > 0.0) {
    ivec2 lc = ivec2(floor(p.xz / LC));
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        Lamp L = lampAt(lc + ivec2(i, j));
        if (L.on <= 0.0) continue;
        vec3 dv = lampLightPos(L, gy) - p;
        float d2 = dot(dv, dv);
        float R = L.kind < 0.5 ? 12.0 : 16.0;
        if (d2 > R * R) continue;
        float d = sqrt(d2);
        vec3 l = dv / max(d, 1e-3);
        float ndl = mix(1.0, max(dot(n, l) * 0.85 + 0.15, 0.0), nW);
        float spot = L.kind < 0.5 ? 1.0 : mix(0.1, 1.0, smoothstep(0.2, 0.8, l.y));
        vec3 col = L.kind < 0.5 ? GOLD_LIGHT * 2.6 : STREET_LIGHT * 3.2;
        sum += col * (L.on * flick(L.seed) * ndl * spot * lwin(d, R) / (1.0 + d2 * 0.16));
      }
    }
  }
  if (trees && uTreeLantern > 0.0 && uTreeProb > 0.0) {
    ivec2 tc = ivec2(floor(p.xz / TC));
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        ivec2 c = tc + ivec2(i, j);
        Tree T = treeAt(c);
        if (T.on <= 0.0) continue;
        for (int s = 0; s < 2; s++) {
          TL L = treeLantern(c, T, s, gy);
          if (L.on <= 0.0) continue;
          vec3 dv = L.center - p;
          float d2 = dot(dv, dv);
          if (d2 > 30.0) continue;
          float d = sqrt(d2);
          float ndl = mix(1.0, max(dot(n, dv / max(d, 1e-3)) * 0.85 + 0.15, 0.0), nW);
          sum += TREE_LIGHT * (2.2 * L.size * L.on * flick(L.seed) * ndl * lwin(d, 5.45) / (1.0 + d2 * 0.45));
        }
      }
    }
  }
  if (floating && uFloatProb > 0.0) {
    ivec2 fc = ivec2(floor(p.xz / FC));
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        Flo F = floatAt(fc + ivec2(i, j), gy);
        if (F.on <= 0.0) continue;
        vec3 dv = F.p - p;
        float d2 = dot(dv, dv);
        if (d2 > 49.0) continue;
        float d = sqrt(d2);
        float ndl = mix(1.0, max(dot(n, dv / max(d, 1e-3)) * 0.85 + 0.15, 0.0), nW);
        sum += FLOAT_LIGHT * (1.6 * F.size * F.on * flick(F.seed) * ndl * lwin(d, 7.0) / (1.0 + d2 * 0.3));
      }
    }
  }
  return sum * uLanternBright;
}

/** shadow of one tree at p (cone for firs, thin trunk + light crown for bare trees) */
float shadeBy(ivec2 c, vec3 p, vec2 L, vec2 P, float tanE) {
  Tree T = treeAt(c);
  if (T.on <= 0.0) return 0.0;
  vec2 d = p.xz - T.xz;
  float along = -dot(d, L);
  if (along <= -0.5) return 0.0;
  float across = abs(dot(d, P));
  float hn = max(along, 0.0) * tanE / T.h;
  if (hn > 1.0) return 0.0;
  float r;
  float strength = 1.0;
  if (T.kind < 0.5) {
    r = mix(0.22 * T.h / 13.0, FIR_R * T.wf * T.h * clamp((1.0 - hn) / 0.85, 0.0, 1.0), smoothstep(0.08, 0.2, hn));
  } else {
    float k = smoothstep(0.3, 0.45, hn);
    r = mix(0.2 * T.h / 13.0, BARE_R * T.wf * T.h * sin(3.1416 * clamp((hn - 0.3) / 0.7, 0.0, 1.0)), k);
    strength = mix(1.0, 0.35, k);
  }
  // the penumbra widens with distance; a thin part of the tree can't cast a full shadow
  float pen = 0.25 + along * 0.03;
  float cover = clamp(r / pen, 0.0, 1.0);
  return smoothstep(r + pen, r - pen, across) * cover * T.on * strength;
}

/**
 * Long moon shadows of the trees on the snow (analytic cones, no shadow maps).
 * Walks the tree cells from p towards the moon (2D DDA) and checks each visited cell and its
 * two side neighbours, so every tree that can shade p is found.
 */
float treeShadow(vec3 p) {
  if (uTreeProb <= 0.0 || uShadowSteps < 0.5) return 1.0;
  vec3 md = uMoonDir;
  float hl = length(md.xz);
  if (hl < 1e-3) return 1.0;
  vec2 L = md.xz / hl;
  vec2 P = vec2(-L.y, L.x);
  float tanE = md.y / hl;
  float maxLen = 21.0 * uTreeScale / max(tanE, 0.1) + 4.0;
  vec2 g = p.xz / TC;
  ivec2 cell = ivec2(floor(g));
  ivec2 stepC = ivec2(L.x >= 0.0 ? 1 : -1, L.y >= 0.0 ? 1 : -1);
  vec2 inv = vec2(abs(L.x) > 1e-5 ? 1.0 / abs(L.x) : 1e9, abs(L.y) > 1e-5 ? 1.0 / abs(L.y) : 1e9);
  vec2 fr = g - floor(g);
  vec2 tMax = vec2(L.x >= 0.0 ? 1.0 - fr.x : fr.x, L.y >= 0.0 ? 1.0 - fr.y : fr.y) * inv;
  vec2 tDelta = inv;
  ivec2 side = abs(L.x) > abs(L.y) ? ivec2(0, 1) : ivec2(1, 0);
  float lim = maxLen / TC;
  int maxCells = int(uShadowSteps) * 2;
  float lit = 1.0;
  float t = 0.0;
  for (int i = 0; i < 40; i++) {
    if (i >= maxCells || t > lim) break;
    lit = min(lit, 1.0 - shadeBy(cell, p, L, P, tanE));
    lit = min(lit, 1.0 - shadeBy(cell + side, p, L, P, tanE));
    lit = min(lit, 1.0 - shadeBy(cell - side, p, L, P, tanE));
    if (tMax.x < tMax.y) { t = tMax.x; tMax.x += tDelta.x; cell.x += stepC.x; }
    else { t = tMax.y; tMax.y += tDelta.y; cell.y += stepC.y; }
  }
  return lit;
}

/** moonlight + sky light on a surface */
vec3 moonLit(vec3 n, vec3 albedo, float shadow) {
  float ndl = max(dot(n, uMoonDir), 0.0);
  vec3 moonC = vec3(0.8, 0.87, 1.0) * uMoonLight;
  vec3 amb = uSkyAmb * (0.55 + 0.45 * clamp(n.y, 0.0, 1.0));
  return albedo * (moonC * ndl * shadow + amb);
}

/** fog that moves with the wind: drifting waves of snow */
vec3 winterFog(vec3 col, vec3 wp) {
  vec3 v = wp - uCamPos;
  float d = length(v);
  float dens = uFogDensity;
  if (uFogWave > 0.0) {
    float wave = vnoise3(vec3(wp.x - uWindOff.x, wp.y * 2.0, wp.z - uWindOff.y) * 0.028 + vec3(0.0, uTime * 0.04, 0.0));
    dens *= 1.0 + uFogWave * (wave * 1.7 - 0.7);
  }
  float f = 1.0 - exp(-pow(max(d * dens, 0.0), 1.25));
  vec3 vd = v / max(d, 1e-3);
  float mg = pow(max(dot(vd, uMoonDir), 0.0), 5.0);
  vec3 fc = uFogColor * (1.0 + mg * 0.9 * uMoonLight);
  return mix(col, fc, f);
}
`

/** All uniforms with default values; WinterWorld fills them every frame. */
export function makeWinterUniforms(): WinterUniforms {
  return {
    uTreeProb: { value: 0.3 },
    uTreeScale: { value: 1 },
    uFirShare: { value: 0.7 },
    uTreeLantern: { value: 0.3 },
    uLampProb: { value: 0.6 },
    uFloatProb: { value: 0.1 },
    uLanternBright: { value: 1 },
    uSway: { value: 0.3 },
    uGust: { value: 0 },
    uWindVel: { value: new THREE.Vector2() },
    uWindOff: { value: new THREE.Vector2() },
    uMoonDir: { value: new THREE.Vector3(0, 0.5, -1).normalize() },
    uMoonLight: { value: 1 },
    uSkyAmb: { value: new THREE.Vector3(0.1, 0.12, 0.18) },
    uFogColor: { value: new THREE.Vector3(0.05, 0.07, 0.12) },
    uFogDensity: { value: 0.01 },
    uFogWave: { value: 0.2 },
    uFirAnchors: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
    uBareAnchors: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
    uShadowSteps: { value: 10 },
  }
}
