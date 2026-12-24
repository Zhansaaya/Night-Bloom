import * as THREE from 'three'
import { NOISE, WRAP } from '../shaders/common'
import { mulberry32 } from '../worlds/World'

/**
 * The endless space above the ocean: a sky dome with soft nebulae and a faint galactic band,
 * layers of twinkling stars and a few distant constellations, slowly drifting star dust,
 * rare large glowing beacon spheres and thin beams of light falling through the horizon.
 * SKY_FN is shared with the water shader, so the reflection and the sky always match.
 */

export interface OceanColors {
  [k: string]: THREE.IUniform
  uDeep: { value: THREE.Color }
  uWater: { value: THREE.Color }
  uSkyTop: { value: THREE.Color }
  uHorizon: { value: THREE.Color }
  uGlowCol: { value: THREE.Color }
  uNebA: { value: THREE.Color }
  uNebB: { value: THREE.Color }
  uStarCol: { value: THREE.Color }
  uBright: { value: number }
  uDensity: { value: number }
  uMoonCol: { value: THREE.Color }
  uMoonDir: { value: THREE.Vector3 }
}

export const SKY_FN = /* glsl */ `
uniform vec3 uDeep;
uniform vec3 uWater;
uniform vec3 uSkyTop;
uniform vec3 uHorizon;
uniform vec3 uGlowCol;
uniform vec3 uNebA;
uniform vec3 uNebB;
uniform vec3 uStarCol;
uniform float uBright;
uniform float uDensity;
uniform vec3 uMoonCol;
uniform vec3 uMoonDir;
const vec3 BAND_N = vec3(0.32, 0.55, -0.77);
vec3 skyColor(vec3 d, float t, int oct) {
  float el = d.y;
  float h = exp(-max(el, 0.0) * 6.5);
  vec3 c = mix(uSkyTop, uHorizon, h);
  // a soft glow over the horizon
  c += uHorizon * exp(-abs(el) * 40.0) * 0.6;
  float above = smoothstep(-0.04, 0.18, el);
  // nebulae drifting very slowly, brighter along the galactic band
  vec3 q = d * 2.3 + vec3(t * 0.004, 0.0, t * 0.003);
  float n1 = fbm3(q, oct);
  float n2 = fbm3(q * 1.8 + 5.3, oct);
  float band = exp(-pow(dot(d, normalize(BAND_N)), 2.0) * 9.0);
  c += uNebA * smoothstep(0.42, 0.85, n1) * (0.12 + 0.35 * band) * above;
  c += uNebB * smoothstep(0.5, 0.9, n2) * 0.28 * band * above;
  c += uStarCol * band * 0.025 * above * (0.5 + n1);
  // the moon (or a low warm sun) with its soft halo
  float ma = acos(clamp(dot(d, uMoonDir), -1.0, 1.0));
  c += uMoonCol * (smoothstep(0.03, 0.026, ma) * 2.2 + exp(-ma * 14.0) * 0.22 + exp(-ma * 3.5) * 0.06) * uBright * above;
  return c;
}
`

const DOME_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * p;
  gl_Position.z = gl_Position.w * 0.99999;
}
`
const DOME_FRAG = /* glsl */ `
uniform float uTime;
uniform int uOct;
varying vec3 vDir;
${NOISE}
${SKY_FN}
void main() {
  vec3 d = normalize(vDir);
  gl_FragColor = vec4(skyColor(d, uTime, uOct), 1.0);
}
`

const STAR_VERT = /* glsl */ `
attribute vec4 aStar; // direction (xyz), magnitude
uniform vec3 uCamPos;
uniform float uTime;
uniform float uPixelRatio;
uniform float uDensity;
uniform vec3 uStarCol;
uniform float uBright;
varying vec3 vC;
varying float vA;
void main() {
  // the density slider shows or hides the fainter stars
  float keep = step(fract(aStar.w * 137.17), min(1.0, 0.35 + 0.45 * uDensity));
  vec3 dir = normalize(aStar.xyz);
  vec4 mv = viewMatrix * vec4(uCamPos + dir * 1500.0, 1.0);
  float mag = aStar.w;
  float tw = 0.75 + 0.25 * sin(uTime * (0.6 + mag * 2.0) + aStar.x * 90.0);
  vA = keep * (0.25 + 0.75 * mag * mag) * tw * smoothstep(-0.02, 0.08, dir.y) * uBright;
  vC = mix(uStarCol, mix(vec3(1.0, 0.85, 0.7), vec3(0.75, 0.85, 1.0), fract(aStar.z * 31.0)), 0.35);
  gl_PointSize = (1.0 + mag * mag * 3.2) * max(uPixelRatio, 0.6);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w * 0.99998;
}
`
const STAR_FRAG = /* glsl */ `
varying vec3 vC;
varying float vA;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(vC * (exp(-r2 * 6.0) + exp(-r2 * 30.0)) * vA, 1.0);
}
`

const LINE_VERT = /* glsl */ `
uniform vec3 uCamPos;
uniform float uTime;
varying float vA;
void main() {
  vec3 dir = normalize(position);
  vA = 0.5 + 0.5 * sin(uTime * 0.05 + dir.x * 5.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(uCamPos + dir * 1490.0, 1.0);
  gl_Position.z = gl_Position.w * 0.99998;
}
`
const LINE_FRAG = /* glsl */ `
uniform vec3 uStarCol;
uniform float uBright;
varying float vA;
void main() {
  gl_FragColor = vec4(uStarCol * 0.045 * (0.5 + 0.5 * vA) * uBright, 1.0);
}
`

const DUST_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uProjScale;
uniform float uPixelRatio;
uniform float uDensity;
uniform vec3 uGlowCol;
uniform vec3 uStarCol;
uniform float uBright;
varying vec3 vC;
varying float vA;
${WRAP}
void main() {
  vec3 period = vec3(140.0, 50.0, 140.0);
  vec3 p = aSeed.xyz * period + vec3(uTime * 0.25, sin(uTime * 0.05 + aSeed.w * 20.0) * 2.0, uTime * 0.12);
  p = wrapAround(p, uCamPos + vec3(0.0, 8.0, 0.0), period);
  p.y = max(p.y, 0.6);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float px = (0.04 + 0.06 * aSeed.w) * uProjScale / max(-mv.z, 0.1);
  float keep = step(aSeed.w, 0.65 + 0.25 * uDensity);
  float edge = 1.0 - smoothstep(48.0, 68.0, length(p.xz - uCamPos.xz));
  float closeK = 1.0 + 1.5 * (1.0 - smoothstep(4.0, 30.0, -mv.z));
  float a = keep * edge * closeK * (0.4 + 0.6 * pow(0.5 + 0.5 * sin(uTime * (0.3 + aSeed.w) + aSeed.x * 50.0), 2.0)) * 0.8 * uBright;
  float minPx = 1.3 * max(uPixelRatio, 0.6);
  if (px < minPx) { a *= px * px / (minPx * minPx); px = minPx; }
  gl_PointSize = min(px, 24.0);
  gl_Position = projectionMatrix * mv;
  vC = mix(uStarCol, uGlowCol, aSeed.z) * 0.8;
  vA = a;
}
`

const BEACON_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uProjScale;
uniform vec3 uGlowCol;
uniform vec3 uStarCol;
uniform float uBright;
varying vec3 vC;
varying float vA;
${WRAP}
void main() {
  // a few large lights drifting high above the water, very slowly
  vec3 period = vec3(700.0, 1.0, 700.0);
  vec3 p = vec3(aSeed.x * period.x + uTime * (0.4 + aSeed.w), 0.0, aSeed.z * period.z + sin(uTime * 0.01 + aSeed.w * 9.0) * 30.0);
  p = wrapAround(p, uCamPos, period);
  p.y = 28.0 + aSeed.y * 70.0 + sin(uTime * 0.07 + aSeed.w * 30.0) * 3.0;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float dist = length(p.xz - uCamPos.xz);
  float size = 2.4 + aSeed.w * 3.0;
  gl_PointSize = clamp(size * 7.0 * uProjScale / max(-mv.z, 0.1), 2.0, 400.0);
  gl_Position = projectionMatrix * mv;
  vC = mix(uGlowCol, uStarCol, aSeed.y * 0.6);
  vA = (1.0 - smoothstep(260.0, 345.0, dist)) * (0.75 + 0.25 * sin(uTime * 0.3 + aSeed.w * 20.0)) * uBright;
}
`
const BEACON_FRAG = /* glsl */ `
varying vec3 vC;
varying float vA;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  float core = exp(-r2 * 60.0) * 2.2;
  float body = exp(-r2 * 18.0) * 0.7;
  float halo = exp(-r2 * 4.0) * 0.18;
  gl_FragColor = vec4((vec3(1.0) * core * 0.5 + vC * (core * 0.5 + body + halo)) * vA * (1.0 - smoothstep(0.7, 1.0, r2)), 1.0);
}
`

const RAY_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uCamPos;
uniform float uTime;
varying vec2 vUv;
varying float vA;
${WRAP}
void main() {
  // tall, thin beams of light from the sky through the horizon, turned to face the camera
  vec3 period = vec3(1600.0, 1.0, 1600.0);
  vec3 base = vec3(aSeed.x * period.x + uTime * 0.6, 0.0, aSeed.z * period.z);
  base = wrapAround(base, uCamPos, period);
  vec3 toCam = uCamPos - base;
  toCam.y = 0.0;
  vec3 side = normalize(vec3(-toCam.z, 0.0, toCam.x));
  float w = 3.0 + aSeed.w * 7.0;
  float hgt = 500.0;
  vec3 p = base + side * position.x * w + vec3(0.0, (position.y + 0.5) * hgt - 60.0, 0.0);
  vUv = position.xy + 0.5;
  float dist = length(toCam);
  vA = smoothstep(180.0, 340.0, dist) * (1.0 - smoothstep(650.0, 790.0, dist)) * pow(0.5 + 0.5 * sin(uTime * (0.03 + aSeed.y * 0.04) + aSeed.w * 30.0), 2.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`
const RAY_FRAG = /* glsl */ `
uniform vec3 uGlowCol;
uniform vec3 uStarCol;
uniform float uBright;
varying vec2 vUv;
varying float vA;
void main() {
  float x = abs(vUv.x - 0.5) * 2.0;
  float across = exp(-x * x * 6.0);
  float along = smoothstep(0.0, 0.15, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y));
  vec3 c = mix(uStarCol, uGlowCol, 0.5);
  gl_FragColor = vec4(c * across * along * vA * 0.09 * uBright, 1.0);
}
`

function seeded(count: number, seed: number) {
  const r = mulberry32(seed)
  const a = new Float32Array(count * 4)
  for (let i = 0; i < a.length; i++) a[i] = r()
  return a
}

export class CosmosDome {
  readonly group = new THREE.Group()
  private dome: THREE.Mesh
  private domeU = { uOct: { value: 4 } }

  constructor(colors: OceanColors, shared: { uCamPos: THREE.IUniform; uTime: THREE.IUniform; uProjScale: THREE.IUniform; uPixelRatio: THREE.IUniform }, stars: number) {
    const base = { ...colors, uCamPos: shared.uCamPos, uTime: shared.uTime }
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(1800, 64, 32),
      new THREE.ShaderMaterial({ uniforms: { ...base, ...this.domeU }, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide, depthWrite: false }),
    )
    this.dome.renderOrder = -10
    this.dome.frustumCulled = false
    this.group.add(this.dome)

    // stars: many faint ones, few bright ones, more along the galactic band
    const r = mulberry32(31)
    const st = new Float32Array(stars * 4)
    const band = new THREE.Vector3(0.32, 0.55, -0.77).normalize()
    for (let i = 0; i < stars; i++) {
      let d = new THREE.Vector3()
      for (let k = 0; k < 4; k++) {
        d.set(r() * 2 - 1, r() * 1.05 - 0.05, r() * 2 - 1).normalize()
        if (Math.abs(d.dot(band)) < 0.25 || r() < 0.45) break
      }
      const mag = Math.pow(r(), 6)
      st.set([d.x, d.y, d.z, mag], i * 4)
    }
    const sg = new THREE.BufferGeometry()
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(stars * 3), 3))
    sg.setAttribute('aStar', new THREE.BufferAttribute(st, 4))
    const starPts = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: { ...base, uPixelRatio: shared.uPixelRatio }, vertexShader: STAR_VERT, fragmentShader: STAR_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }))
    starPts.renderOrder = -9
    starPts.frustumCulled = false
    this.group.add(starPts)

    // a few distant constellations: bright stars joined by very faint lines
    const cs: number[] = []
    const cStars: number[] = []
    for (let c = 0; c < 7; c++) {
      const center = new THREE.Vector3(r() * 2 - 1, 0.25 + r() * 0.7, r() * 2 - 1).normalize()
      const pts: THREE.Vector3[] = []
      const n = 4 + Math.floor(r() * 4)
      let p = center.clone()
      for (let k = 0; k < n; k++) {
        pts.push(p.clone())
        p = p.clone().add(new THREE.Vector3(r() - 0.5, (r() - 0.5) * 0.6, r() - 0.5).multiplyScalar(0.16)).normalize()
      }
      for (let k = 0; k < n - 1; k++) cs.push(pts[k].x, pts[k].y, pts[k].z, pts[k + 1].x, pts[k + 1].y, pts[k + 1].z)
      if (n > 4 && r() < 0.6) cs.push(pts[1].x, pts[1].y, pts[1].z, pts[n - 1].x, pts[n - 1].y, pts[n - 1].z)
      pts.forEach((q) => cStars.push(q.x, q.y, q.z, 0.75 + r() * 0.25))
    }
    const lg = new THREE.BufferGeometry()
    lg.setAttribute('position', new THREE.Float32BufferAttribute(cs, 3))
    const lines = new THREE.LineSegments(lg, new THREE.ShaderMaterial({
      uniforms: base, vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }))
    lines.renderOrder = -9
    lines.frustumCulled = false
    this.group.add(lines)
    const cg = new THREE.BufferGeometry()
    cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cStars.length / 4 * 3), 3))
    cg.setAttribute('aStar', new THREE.Float32BufferAttribute(cStars, 4))
    const cPts = new THREE.Points(cg, starPts.material)
    cPts.renderOrder = -9
    cPts.frustumCulled = false
    this.group.add(cPts)

    const pointsOf = (count: number, seed: number, vert: string, frag: string, order: number) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
      g.setAttribute('aSeed', new THREE.BufferAttribute(seeded(count, seed), 4))
      const m = new THREE.Points(g, new THREE.ShaderMaterial({
        uniforms: { ...base, uProjScale: shared.uProjScale, uPixelRatio: shared.uPixelRatio },
        vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }))
      m.renderOrder = order
      m.frustumCulled = false
      this.group.add(m)
    }
    pointsOf(2600, 41, DUST_VERT, STAR_FRAG, 5)
    pointsOf(16, 51, BEACON_VERT, BEACON_FRAG, 6)

    // light beams: instanced camera-facing quads
    const rq = new THREE.InstancedBufferGeometry()
    const plane = new THREE.PlaneGeometry(1, 1)
    rq.index = plane.index
    rq.setAttribute('position', plane.getAttribute('position'))
    rq.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeded(10, 61), 4))
    rq.instanceCount = 10
    const rays = new THREE.Mesh(rq, new THREE.ShaderMaterial({
      uniforms: base, vertexShader: RAY_VERT, fragmentShader: RAY_FRAG, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }))
    rays.renderOrder = -6
    rays.frustumCulled = false
    this.group.add(rays)
  }

  update(cam: THREE.Vector3) {
    this.dome.position.copy(cam)
  }

  setOctaves(o: number) {
    this.domeU.uOct.value = o
  }
}
