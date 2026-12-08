import * as THREE from 'three'
import { World, mulberry32, type WorldContext } from './World'
import { NOISE, WRAP } from '../shaders/common'
import { makeHangingLantern, makeSkyLantern, type HangShape } from './lanterns/geometry'

/**
 * INFINITE LANTERNS
 * Two different kinds of lanterns in an endless black space:
 *  1. Chinese hanging lanterns — red paper on bamboo ribs, gold ornaments and rims, silk tassels,
 *     hanging on almost invisible threads, swaying in the wind and sometimes slowly turning.
 *  2. Floating sky lanterns — translucent red / orange / golden paper with a flame inside,
 *     thousands of them rising from below, endlessly.
 * Every lantern is a GPU instance; light is faked in the shaders (no real light sources).
 */

const H_PERIOD = new THREE.Vector3(180, 200, 180)


const COMMON = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform float uGlow;
${WRAP}
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
`

// ---------- hanging lanterns ----------
const HANG_CHUNK = /* glsl */ `
uniform vec3 uHPeriod;
attribute vec3 aPivot; // where the thread is tied (all lanterns of one thread share it)
attribute vec4 aP;     // distance below the pivot, scale, phase, spin speed
attribute vec4 aQ;     // sway amplitude, sway frequency, colour tone, gold tassel
attribute vec4 aR;     // ornament pattern, glow, spin phase, top of the lantern (scaled)
vec3 pivotW() { return wrapAround(aPivot, uCamPos, uHPeriod); }
mat3 swayRot() {
  float a1 = aQ.x * sin(uTime * aQ.y + aP.z);
  float a2 = aQ.x * 0.6 * sin(uTime * aQ.y * 0.83 + aP.z * 1.7);
  return rotX(a1) * rotZ(a2);
}
float hangFade(float d) { return 1.0 - smoothstep(72.0, 87.0, d); }
`

const HANG_VERT = /* glsl */ `
${COMMON}
${HANG_CHUNK}
attribute float aPart;
varying vec2 vUv;
varying float vPart;
varying vec3 vN;
varying vec3 vW;
varying vec3 vLocal;
varying vec3 vCenter;
varying vec4 vR;
varying vec4 vQ;
varying float vFade;
void main() {
  mat3 S = swayRot();
  mat3 Y = rotY(aP.w * uTime + aR.z);
  vec3 p = position;
  if (aPart > 1.5) {
    // the silk tassel lags behind the swing a little
    float k = 1.0 - uv.y;
    p.x += sin(uTime * aQ.y * 1.3 + aP.z + 1.1) * 0.06 * k * k;
    p.z += sin(uTime * aQ.y * 1.1 + aP.z + 2.3) * 0.05 * k * k;
  }
  vec3 piv = pivotW();
  vec3 local = vec3(0.0, -aP.x, 0.0) + Y * (p * aP.y);
  vec3 wp = piv + S * local;
  vCenter = piv + S * vec3(0.0, -aP.x, 0.0);
  vN = S * (Y * normal);
  vW = wp;
  vLocal = position;
  vUv = uv;
  vPart = aPart;
  vR = aR;
  vQ = aQ;
  float d = length(vCenter - uCamPos);
  vFade = hangFade(d);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  if (vFade <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`

const HANG_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform float uGlow;
varying vec2 vUv;
varying float vPart;
varying vec3 vN;
varying vec3 vW;
varying vec3 vLocal;
varying vec3 vCenter;
varying vec4 vR;
varying vec4 vQ;
varying float vFade;
${NOISE}
// the "回" meander: concentric squares in every cell (a classic Chinese border)
float meander(vec2 q) {
  vec2 c = fract(q) - 0.5;
  float d = max(abs(c.x), abs(c.y));
  float l = smoothstep(0.035, 0.0, abs(d - 0.38)) + smoothstep(0.035, 0.0, abs(d - 0.2));
  float gap = step(0.0, c.x) * step(abs(c.y), 0.06);
  return clamp(l, 0.0, 1.0) * (1.0 - gap * step(0.3, d));
}
// round medallion with an eight-petal flower
float medallion(vec2 q) {
  float r = length(q);
  float a = atan(q.y, q.x);
  float ring = smoothstep(0.03, 0.0, abs(r - 0.42)) + smoothstep(0.02, 0.0, abs(r - 0.35));
  float petals = smoothstep(0.02, -0.01, r - (0.12 + 0.13 * pow(abs(cos(4.0 * a)), 0.6)));
  float dot0 = smoothstep(0.05, 0.03, r);
  return clamp(ring + petals * (1.0 - dot0 * 0.0), 0.0, 1.0);
}
// auspicious cloud swirl
float cloud(vec2 q) {
  float r = length(q);
  float a = atan(q.y, q.x);
  float sp = fract((log(max(r, 0.001)) * 1.6 - a / 6.2832));
  return smoothstep(0.08, 0.0, abs(sp - 0.5) - 0.12) * smoothstep(0.45, 0.35, r);
}

void main() {
  // far lanterns appear whole (each at its own distance) while their soft glow fades in
  if (vFade < fract(vR.z * 7.13) * 0.9 + 0.05) discard;
  vec3 n = normalize(vN);
  vec3 V = normalize(uCamPos - vW);
  float ndv = abs(dot(n, V));
  float flick = 0.93 + 0.07 * sin(uTime * 1.7 + vR.z * 10.0) * sin(uTime * 2.3 + vR.z * 4.0);
  float glow = vR.y * flick * uGlow;
  vec3 col;
  if (vPart < 0.5) {
    // red paper lit from the inside: brightest in the middle, darker at the rims
    float u = vUv.x;
    float v = vUv.y;
    float bulge = sin(3.14159 * v);
    float light = 0.45 + 1.05 * pow(bulge, 1.4);
    float rib = smoothstep(0.43, 0.5, abs(fract(u * 18.0) - 0.5));
    light *= 1.0 - 0.45 * rib;
    float fiber = vnoise3(vLocal * 38.0) * 0.6 + vnoise3(vLocal * 9.0) * 0.4;
    light *= 0.86 + 0.24 * fiber;
    vec3 red = mix(vec3(1.0, 0.05, 0.025), vec3(1.0, 0.16, 0.035), vQ.z);
    col = red * light * 0.85;
    // where the paper faces the viewer the hidden flame shines through warmer
    col += vec3(1.0, 0.3, 0.06) * pow(ndv, 3.0) * light * 0.22;
    // gold ornaments
    float pat = vR.x;
    float m = 0.0;
    float band = step(0.1, v) * step(v, 0.2) + step(0.8, v) * step(v, 0.9);
    if (pat < 0.5) {
      m += band * meander(vec2(u * 40.0, (v - 0.1) * 10.0));
      vec2 q = vec2((fract(u * 4.0) - 0.5) * 1.55, (v - 0.5) * 2.4);
      m += medallion(q);
    } else if (pat < 1.5) {
      m += band * smoothstep(0.04, 0.0, abs(fract(u * 24.0 + v * 6.0) - 0.5) - 0.38);
      vec2 q = vec2((fract(u * 5.0) - 0.5) * 1.3, (v - 0.5) * 2.0);
      m += cloud(q);
    } else {
      // lattice of fine gold diamonds around the middle
      float diam = abs(fract(u * 22.0 + v * 9.0) - 0.5) + abs(fract(u * 22.0 - v * 9.0) - 0.5);
      m += smoothstep(0.06, 0.0, abs(diam - 0.5)) * step(0.3, v) * step(v, 0.7);
      m += band * meander(vec2(u * 36.0, (v - 0.1) * 10.0));
    }
    m = clamp(m, 0.0, 1.0);
    vec3 gold = vec3(1.0, 0.7, 0.22) * (0.3 + 0.42 * light);
    col = mix(col, gold, m * 0.9);
    // inside surface (seen through the openings) is the brightest
    if (!gl_FrontFacing) col *= 1.35;
    col *= glow;
  } else if (vPart < 1.5) {
    // gold metal rims and knot: lit by the lantern next to it
    vec3 toC = normalize(vCenter - vW);
    float lit = 0.3 + 0.7 * max(dot(n, toC), 0.0);
    float rim = pow(1.0 - ndv, 2.0);
    col = vec3(0.95, 0.6, 0.18) * (lit * 0.4 + rim * 0.35) * glow;
  } else {
    // silk tassel strands, lit from the lantern above
    float strands = 0.65 + 0.35 * sin(vUv.x * 140.0 + vnoise3(vec3(vUv * 30.0, 1.0)) * 4.0);
    vec3 silk = vQ.w > 0.5 ? vec3(1.0, 0.62, 0.18) : vec3(0.95, 0.06, 0.04);
    col = silk * strands * (0.1 + 0.45 * vUv.y) * glow;
  }
  gl_FragColor = vec4(col, 1.0);
}
`

const THREAD_VERT = /* glsl */ `
${COMMON}
${HANG_CHUNK}
varying float vAlpha;
void main() {
  float s = position.x; // 0 = lantern top, 1 = knot point, 2 = far above
  vec3 piv = pivotW();
  vec3 wp;
  if (s < 0.5) wp = piv + swayRot() * vec3(0.0, -aP.x + aR.w, 0.0);
  else if (s < 1.5) wp = piv;
  else wp = piv + vec3(0.0, 22.0, 0.0);
  float d = length(piv + vec3(0.0, -aP.x, 0.0) - uCamPos);
  vAlpha = hangFade(d) * (s > 1.5 ? 0.0 : 1.0) * (1.0 - smoothstep(10.0, 45.0, d));
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`

const THREAD_FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  if (vAlpha < 0.01) discard;
  gl_FragColor = vec4(vec3(0.16, 0.08, 0.03), vAlpha * 0.35);
}
`

// ---------- sky lanterns ----------
const SKY_CHUNK = /* glsl */ `
attribute vec3 aBase;
attribute vec4 aP; // rise speed, scale, phase, spin speed
attribute vec4 aQ; // colour tone, near-camera flag, wobble, unused
vec3 skyCenter() {
  float near = aQ.y;
  float P = near > 0.5 ? 44.0 : 360.0;
  float PY = near > 0.5 ? 44.0 : 260.0;
  float t = uTime;
  vec3 p = aBase + vec3(0.22 * t + 2.2 * sin(t * 0.09 * aQ.z + aP.z * 6.28), aP.x * t, 0.1 * t + 2.2 * cos(t * 0.07 * aQ.z + aP.z * 9.0));
  vec2 xz = wrapAround2(p.xz, uCamPos.xz, P);
  float y = uCamPos.y + mod(p.y - uCamPos.y + PY * 0.5, PY) - PY * 0.5;
  return vec3(xz.x, y, xz.y);
}
float skyFade(vec3 c) {
  vec3 d = c - uCamPos;
  if (aQ.y > 0.5) return 1.0 - smoothstep(13.0, 19.0, length(d));
  return (1.0 - smoothstep(150.0, 178.0, length(d.xz))) * (1.0 - smoothstep(100.0, 126.0, abs(d.y)));
}
mat3 skyRot() {
  float ph = aP.z * 6.28;
  return rotY(aP.w * uTime + ph * 3.0) * rotX(0.07 * sin(uTime * 0.5 * aQ.z + ph)) * rotZ(0.06 * sin(uTime * 0.43 + ph * 2.0));
}
vec3 skyTone(float t) {
  vec3 red = vec3(1.0, 0.1, 0.035);
  vec3 orange = vec3(1.0, 0.32, 0.05);
  vec3 gold = vec3(1.0, 0.6, 0.14);
  return t < 0.5 ? mix(red, orange, t * 2.0) : mix(orange, gold, t * 2.0 - 1.0);
}
`

const SKY_VERT = /* glsl */ `
${COMMON}
${SKY_CHUNK}
attribute float aPart;
varying vec3 vN;
varying vec3 vW;
varying vec3 vLocal;
varying vec2 vUv;
varying float vPart;
varying vec3 vTone;
varying float vFade;
varying float vPhase;
void main() {
  vec3 c = skyCenter();
  mat3 R = skyRot();
  // the lantern's centre of mass is half a metre above the opening
  vec3 wp = c + R * ((position - vec3(0.0, 0.5, 0.0)) * aP.y);
  float d = length(c - uCamPos);
  vFade = skyFade(c) * (1.0 - smoothstep(50.0, 82.0, d));
  vN = R * normal;
  vW = wp;
  vLocal = position;
  vUv = uv;
  vPart = aPart;
  vTone = skyTone(aQ.x);
  vPhase = aP.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  if (vFade <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`

const SKY_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform float uGlow;
varying vec3 vN;
varying vec3 vW;
varying vec3 vLocal;
varying vec2 vUv;
varying float vPart;
varying vec3 vTone;
varying float vFade;
varying float vPhase;
${NOISE}
void main() {
  float flick = 0.88 + 0.12 * sin(uTime * 7.3 + vPhase * 40.0) * sin(uTime * 11.1 + vPhase * 13.0);
  vec3 col;
  if (vPart < 0.5) {
    // translucent paper: the flame near the opening lights the lower part most
    float d = length(vLocal - vec3(0.0, 0.08, 0.0));
    float light = 1.25 / (1.0 + d * d * 7.0) + 0.3;
    float seam = smoothstep(0.44, 0.5, abs(fract(vUv.x * 8.0) - 0.5));
    light *= 1.0 - 0.35 * seam;
    float fiber = vnoise3(vLocal * 45.0) * 0.5 + vnoise3(vLocal * 12.0) * 0.5;
    light *= 0.82 + 0.3 * fiber;
    vec3 n = normalize(vN);
    float ndv = abs(dot(n, normalize(uCamPos - vW)));
    col = vTone * light * 0.8 + vec3(1.0, 0.5, 0.15) * pow(ndv, 4.0) * light * 0.18;
    // both paper walls add up, so each one is a little dimmer
    col *= (gl_FrontFacing ? 0.62 : 0.5) * flick;
  } else if (vPart < 1.5) {
    col = vec3(0.02, 0.012, 0.006);
  } else {
    col = vec3(3.2, 1.5, 0.45) * flick;
  }
  gl_FragColor = vec4(col * uGlow * vFade, 1.0);
}
`

// ---------- glow sprites (halos, flames, far-away points) ----------
const GLOW_PREFIX = /* glsl */ `
${COMMON}
uniform float uProjScale;
uniform float uPixelRatio;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vCore;
uniform float uCore;
`
const GLOW_END = /* glsl */ `
  vec4 mv = viewMatrix * vec4(center, 1.0);
  float z = max(-mv.z, 0.05);
  float px = size * uProjScale / z;
  float minPx = 1.8 * uPixelRatio;
  if (px < minPx) { alpha *= px * px / (minPx * minPx); size = minPx * z / uProjScale; }
  alpha *= smoothstep(0.2, 1.2, z);
  vUv = position.xy * 2.0;
  mv.xy += position.xy * 2.0 * size;
  vAlpha = alpha * uGlow;
  gl_Position = projectionMatrix * mv;
  if (vAlpha < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`
const GLOW_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vCore;
void main() {
  float r2 = dot(vUv, vUv);
  if (r2 > 1.0) discard;
  float g = exp(-r2 * 3.2) * 0.45 + exp(-r2 * 22.0) * vCore;
  gl_FragColor = vec4(vColor * g * vAlpha * (1.0 - smoothstep(0.8, 1.0, r2)), 1.0);
}
`

const HANG_HALO_VERT = /* glsl */ `
${GLOW_PREFIX}
${HANG_CHUNK}
void main() {
  vec3 center = pivotW() + swayRot() * vec3(0.0, -aP.x, 0.0);
  float d = length(center - uCamPos);
  float size = 1.5 * aP.y;
  float alpha = 0.35 * aR.y * hangFade(d) * (0.93 + 0.07 * sin(uTime * 1.7 + aR.z * 10.0));
  vColor = mix(vec3(1.0, 0.18, 0.04), vec3(1.0, 0.35, 0.08), aQ.z);
  vCore = uCore;
${GLOW_END}
`

const SKY_HALO_VERT = /* glsl */ `
${GLOW_PREFIX}
${SKY_CHUNK}
void main() {
  vec3 center = skyCenter();
  float d = length(center - uCamPos);
  float size = 1.15 * aP.y;
  // far away the lantern becomes a bright little point of light
  float alpha = skyFade(center) * mix(0.3, 2.4, smoothstep(30.0, 120.0, d));
  alpha *= 0.9 + 0.1 * sin(uTime * 7.3 + aP.z * 40.0);
  vColor = mix(skyTone(aQ.x), vec3(1.0, 0.55, 0.2), 0.45);
  // close up the paper itself is visible, far away only a bright point remains
  vCore = uCore * smoothstep(20.0, 70.0, d);
  alpha *= mix(0.5, 1.0, smoothstep(10.0, 40.0, d));
${GLOW_END}
`

const SKY_FLAME_VERT = /* glsl */ `
${GLOW_PREFIX}
${SKY_CHUNK}
void main() {
  vec3 c = skyCenter();
  vec3 center = c + skyRot() * (vec3(0.0, 0.1 - 0.5, 0.0) * aP.y);
  float d = length(c - uCamPos);
  float size = 0.11 * aP.y * (0.9 + 0.15 * sin(uTime * 9.0 + aP.z * 30.0));
  float alpha = skyFade(c) * (1.0 - smoothstep(40.0, 70.0, d)) * 1.4;
  vColor = vec3(1.0, 0.7, 0.3);
  vCore = uCore;
${GLOW_END}
`

type Inst = Record<string, { size: number; data: number[] }>

function instanced(base: THREE.BufferGeometry, attrs: Inst, count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry()
  g.index = base.index
  for (const name of Object.keys(base.attributes)) g.setAttribute(name, base.getAttribute(name))
  for (const [name, a] of Object.entries(attrs)) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(a.data), a.size))
  g.instanceCount = count
  return g
}

export class LanternWorld extends World {
  readonly id = 'lanterns' as const
  bloom = { strength: 1.15, radius: 0.7, threshold: 0.32 }
  start = {
    pos: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    pitch: 0.06,
    introOffset: new THREE.Vector3(0, -8, 30),
  }
  bounds = { minY: -Infinity, maxY: Infinity }
  autopilot = { speed: 1.6, climb: 0, altitude: { base: 0, amp: 3, period: 90 }, wander: 0.55, pitch: 0.1 }
  moveSpeed = 4

  private scaled: { geo: THREE.InstancedBufferGeometry; count: number; min: number }[] = []

  constructor(ctx: WorldContext) {
    super(ctx)
    const rnd = mulberry32(2025)
    const r = (a: number, b: number) => a + (b - a) * rnd()
    const sharedU = { ...this.shared }

    // ---------------- 1. Chinese hanging lanterns ----------------
    const shapes: HangShape[] = ['round', 'oval', 'tall']
    const models = shapes.map((s) => makeHangingLantern(s))
    const per: Inst[] = shapes.map(() => ({
      aPivot: { size: 3, data: [] }, aP: { size: 4, data: [] }, aQ: { size: 4, data: [] }, aR: { size: 4, data: [] },
    }))
    const threads: Inst = { aPivot: { size: 3, data: [] }, aP: { size: 4, data: [] }, aQ: { size: 4, data: [] }, aR: { size: 4, data: [] } }
    let threadCount = 0
    const STRINGS = 470
    for (let s = 0; s < STRINGS; s++) {
      const pivot = [(rnd() - 0.5) * H_PERIOD.x, (rnd() - 0.5) * H_PERIOD.y, (rnd() - 0.5) * H_PERIOD.z]
      // keep the very first view open
      if (Math.hypot(pivot[0], pivot[2] + 10) < 7 && Math.abs(pivot[1] - 6) < 12) continue
      const k = rnd() < 0.55 ? 1 : rnd() < 0.65 ? 2 : 3
      const phase = rnd() * 6.28
      const amp = r(0.02, 0.07)
      const freq = r(0.35, 0.7)
      let L = r(4, 14)
      for (let i = 0; i < k; i++) {
        const si = Math.floor(rnd() * 3)
        const m = models[si]
        const scale = r(0.7, 1.6)
        L += m.top * scale
        const spin = rnd() < 0.3 ? r(0.05, 0.18) * (rnd() < 0.5 ? -1 : 1) : 0
        const rec = per[si]
        const P = [L, scale, phase, spin]
        const Q = [amp, freq, rnd(), rnd() < 0.4 ? 1 : 0]
        const R = [Math.floor(rnd() * 3), r(0.85, 1.15), rnd() * 6.28, m.top * scale]
        rec.aPivot.data.push(...pivot)
        rec.aP.data.push(...P)
        rec.aQ.data.push(...Q)
        rec.aR.data.push(...R)
        threads.aPivot.data.push(...pivot)
        threads.aP.data.push(...P)
        threads.aQ.data.push(...Q)
        threads.aR.data.push(...R)
        threadCount++
        L += -m.bottom * scale + r(0.3, 1.0)
      }
    }
    const hangMat = new THREE.ShaderMaterial({
      uniforms: { ...sharedU, uHPeriod: { value: H_PERIOD } },
      vertexShader: HANG_VERT,
      fragmentShader: HANG_FRAG,
      side: THREE.DoubleSide,
    })
    shapes.forEach((_, i) => {
      const count = per[i].aP.data.length / 4
      const geo = instanced(models[i].geo, per[i], count)
      const mesh = new THREE.Mesh(geo, i === 0 ? hangMat : hangMat.clone())
      mesh.frustumCulled = false
      this.scene.add(mesh)
    })
    // the threads: one short line from each lantern up to its knot
    const tbase = new THREE.BufferGeometry()
    tbase.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3))
    const tgeo = instanced(tbase, threads, threadCount)
    const tlines = new THREE.LineSegments(
      tgeo,
      new THREE.ShaderMaterial({
        uniforms: { ...sharedU, uHPeriod: { value: H_PERIOD } },
        vertexShader: THREAD_VERT,
        fragmentShader: THREAD_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    )
    tlines.frustumCulled = false
    this.scene.add(tlines)

    // soft warm halos around the hanging lanterns
    const quad = new THREE.PlaneGeometry(1, 1)
    const hhalo = instanced(quad, threads, threadCount)
    this.addGlow(hhalo, HANG_HALO_VERT, 0.0, { uHPeriod: { value: H_PERIOD } }, true)

    // ---------------- 2. Floating sky lanterns ----------------
    const SKY = 3600
    const NEAR = 60
    const sky: Inst = { aBase: { size: 3, data: [] }, aP: { size: 4, data: [] }, aQ: { size: 4, data: [] } }
    for (let i = 0; i < SKY + NEAR; i++) {
      const near = i >= SKY
      const P = near ? 44 : 360
      const PY = near ? 44 : 260
      sky.aBase.data.push((rnd() - 0.5) * P, (rnd() - 0.5) * PY, (rnd() - 0.5) * P)
      sky.aP.data.push(r(0.45, 1.1), r(0.8, 1.3), rnd(), r(-0.25, 0.25))
      const tone = rnd()
      sky.aQ.data.push(tone < 0.45 ? r(0, 0.3) : tone < 0.8 ? r(0.35, 0.65) : r(0.7, 1), near ? 1 : 0, r(0.5, 1.5), 0)
    }
    // near-camera lanterns go first in the list so lowering the particle amount keeps them
    const reorder = (a: { size: number; data: number[] }) => {
      const n = a.size
      const head = a.data.slice(SKY * n)
      a.data = head.concat(a.data.slice(0, SKY * n))
    }
    reorder(sky.aBase)
    reorder(sky.aP)
    reorder(sky.aQ)
    const skyGeo = instanced(makeSkyLantern(), sky, SKY + NEAR)
    const skyMesh = new THREE.Mesh(
      skyGeo,
      // glowing translucent paper: additive, so lanterns fade smoothly and light adds up
      new THREE.ShaderMaterial({
        uniforms: sharedU,
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    )
    skyMesh.frustumCulled = false
    this.scene.add(skyMesh)
    this.scaled.push({ geo: skyGeo, count: SKY + NEAR, min: 0.3 })

    const shalo = instanced(new THREE.PlaneGeometry(1, 1), sky, SKY + NEAR)
    this.addGlow(shalo, SKY_HALO_VERT, 0.9, {}, true)
    this.scaled.push({ geo: shalo, count: SKY + NEAR, min: 0.3 })
    const sflame = instanced(new THREE.PlaneGeometry(1, 1), sky, SKY + NEAR)
    this.addGlow(sflame, SKY_FLAME_VERT, 1.6, {}, true)
    this.scaled.push({ geo: sflame, count: SKY + NEAR, min: 0.3 })

    // test hook: the hanging lantern nearest to the start
    let best = Infinity
    let bestPos = [0, 0, 0]
    for (let i = 0; i < threads.aPivot.data.length / 3; i++) {
      const x = threads.aPivot.data[i * 3], y = threads.aPivot.data[i * 3 + 1] - threads.aP.data[i * 4], z = threads.aPivot.data[i * 3 + 2]
      const d = Math.hypot(x, y, z)
      if (d < best) { best = d; bestPos = [x, y, z] }
    }
    ;(window as unknown as { __dreamsLantern?: number[] }).__dreamsLantern = bestPos

    this.setDensity(ctx.density)
  }

  private addGlow(geo: THREE.InstancedBufferGeometry, vert: string, core: number, extra: Record<string, THREE.IUniform>, depthTest: boolean) {
    const m = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: { ...this.shared, uCore: { value: core }, ...extra },
        vertexShader: vert,
        fragmentShader: GLOW_FRAG,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        depthTest,
      }),
    )
    m.frustumCulled = false
    m.renderOrder = 3
    this.scene.add(m)
  }

  setDensity(d: number) {
    for (const s of this.scaled) s.geo.instanceCount = Math.max(1, Math.round(s.count * (s.min + (1 - s.min) * d)))
  }
}
