import * as THREE from 'three'
import { NOISE } from '../shaders/common'

/**
 * The ghost lights themselves (soft orbs from tiny sparks to large glowing spheres), the rare
 * far-away twinkles of the black background and the optional ghostly mist layer below.
 */

const ORB_VERT = /* glsl */ `
attribute vec3 aCol;
attribute vec4 aInfo; // size (world units), alpha, pulse speed, seed
uniform float uTime;
uniform float uProjScale;
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;
varying float vBig;
void main() {
  if (aInfo.y <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; vColor = vec3(0.0); vBig = 0.0; return; }
  vec4 mv = viewMatrix * vec4(position, 1.0);
  float pulse = 0.82 + 0.18 * sin(uTime * aInfo.z + aInfo.w * 40.0);
  // the halo is several times the size of the light itself
  float px = aInfo.x * 6.0 * pulse * uProjScale / max(-mv.z, 0.1);
  float a = aInfo.y;
  float minPx = 2.5 * max(uPixelRatio, 0.6);
  if (px < minPx) { a *= px * px / (minPx * minPx); px = minPx; }
  gl_PointSize = min(px, 420.0);
  gl_Position = projectionMatrix * mv;
  vColor = aCol;
  vAlpha = a * pulse;
  vBig = smoothstep(0.15, 0.6, aInfo.x);
}
`
const ORB_FRAG = /* glsl */ `
uniform float uGlow;
varying vec3 vColor;
varying float vAlpha;
varying float vBig;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  float core = exp(-r2 * mix(80.0, 34.0, vBig)) * 2.6;
  float body = exp(-r2 * 14.0) * 0.8;
  float halo = exp(-r2 * 3.2) * 0.22;
  vec3 col = vec3(1.0) * core * 0.6 + vColor * (core * 0.6 + body + halo);
  gl_FragColor = vec4(col * vAlpha * uGlow * (1.0 - smoothstep(0.75, 1.0, r2)), 1.0);
}
`

export class GhostOrbs {
  readonly points: THREE.Points
  private pos: Float32Array
  private col: Float32Array
  private info: Float32Array
  private geo: THREE.BufferGeometry

  constructor(readonly count: number, shared: { uProjScale: THREE.IUniform; uPixelRatio: THREE.IUniform; uGlow: THREE.IUniform }, time: THREE.IUniform) {
    this.pos = new Float32Array(count * 3)
    this.col = new Float32Array(count * 3)
    this.info = new Float32Array(count * 4)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aInfo', new THREE.BufferAttribute(this.info, 4).setUsage(THREE.DynamicDrawUsage))
    this.geo = g
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uTime: time, uProjScale: shared.uProjScale, uPixelRatio: shared.uPixelRatio, uGlow: shared.uGlow },
        vertexShader: ORB_VERT,
        fragmentShader: ORB_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    this.points.frustumCulled = false
    this.points.renderOrder = 6
  }

  set(i: number, p: THREE.Vector3, c: THREE.Color, size: number, alpha: number, pulse: number, seed: number) {
    this.pos.set([p.x, p.y, p.z], i * 3)
    this.col.set([c.r, c.g, c.b], i * 3)
    this.info.set([size, alpha, pulse, seed], i * 4)
  }

  hide(i: number) {
    this.info[i * 4 + 1] = 0
  }

  commit() {
    this.geo.getAttribute('position').needsUpdate = true
    this.geo.getAttribute('aCol').needsUpdate = true
    this.geo.getAttribute('aInfo').needsUpdate = true
  }
}

// ---------------- far twinkles ----------------
const TW_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform vec3 uCamPos;
uniform float uPixelRatio;
uniform float uFade;
varying float vA;
varying vec3 vC;
void main() {
  vec3 dir = normalize(aSeed.xyz * 2.0 - 1.0);
  vec4 mv = viewMatrix * vec4(uCamPos + dir * 1500.0, 1.0);
  // almost always invisible; now and then a far light flickers up and fades
  float f = pow(max(0.0, sin(uTime * (0.05 + aSeed.w * 0.12) + aSeed.w * 300.0)), 90.0);
  vA = (0.06 + f * 1.6) * uFade;
  vC = mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.85, 0.75), aSeed.w);
  gl_PointSize = (1.4 + f * 2.5) * max(uPixelRatio, 0.6);
  gl_Position = projectionMatrix * mv;
}
`
const TW_FRAG = /* glsl */ `
varying float vA;
varying vec3 vC;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(vC * exp(-r2 * 3.0) * vA, 1.0);
}
`

export function makeTwinkles(count: number, shared: { uCamPos: THREE.IUniform; uPixelRatio: THREE.IUniform }, time: THREE.IUniform, fade: THREE.IUniform) {
  const seeds = new Float32Array(count * 4)
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
  g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4))
  const pts = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      uniforms: { uTime: time, uCamPos: shared.uCamPos, uPixelRatio: shared.uPixelRatio, uFade: fade },
      vertexShader: TW_VERT,
      fragmentShader: TW_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  pts.frustumCulled = false
  pts.renderOrder = -5
  return pts
}

// ---------------- ghostly mist layer below ----------------
const MIST_VERT = /* glsl */ `
uniform vec3 uCamPos;
uniform float uLayerY;
varying vec3 vW;
void main() {
  vec3 p = position + vec3(uCamPos.x, uLayerY, uCamPos.z);
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`
const MIST_FRAG = /* glsl */ `
uniform vec3 uCamPos;
uniform float uTime;
uniform float uFade;
varying vec3 vW;
${NOISE}
void main() {
  vec2 p = vW.xz;
  float dist = length(vW - uCamPos);
  // slow looping waves of fog
  float n = fbm3(vec3(p * 0.012, uTime * 0.03), 4);
  float waves = smoothstep(0.35, 0.85, n) * (0.6 + 0.4 * sin(p.x * 0.02 + p.y * 0.015 + uTime * 0.2));
  // the faint silhouette of an endless plain: a thin grid
  vec2 g = abs(fract(p / 24.0) - 0.5) * 24.0;
  float aa = max(length(fwidth(p)) * 0.8, 0.02);
  float grid = (1.0 - smoothstep(0.0, 0.05 + aa, min(g.x, g.y))) * 0.35;
  float fade = exp(-dist * 0.004) * (1.0 - smoothstep(600.0, 900.0, dist));
  vec3 col = vec3(0.045, 0.05, 0.07) * waves + vec3(0.03, 0.035, 0.05) * grid;
  gl_FragColor = vec4(col * fade * uFade, 1.0);
}
`

export function makeMist(shared: { uCamPos: THREE.IUniform }, time: THREE.IUniform, fade: THREE.IUniform, layerY: THREE.IUniform) {
  const g = new THREE.PlaneGeometry(2000, 2000, 1, 1)
  g.rotateX(-Math.PI / 2)
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { uCamPos: shared.uCamPos, uTime: time, uFade: fade, uLayerY: layerY },
      vertexShader: MIST_VERT,
      fragmentShader: MIST_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  )
  m.frustumCulled = false
  m.renderOrder = -4
  return m
}
