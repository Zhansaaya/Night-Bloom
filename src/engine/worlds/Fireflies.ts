import * as THREE from 'three'
import { WRAP, GLOW_SPRITE_FRAG } from '../shaders/common'
import type { SharedUniforms } from '../shaders/common'
import { mulberry32 } from './World'

const TRAIL = 10

const VERT = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform float uProjScale;
uniform float uPixelRatio;
uniform float uGlow;
uniform float uPeriod;
attribute vec4 aSeed;
attribute float aTrail;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
${WRAP}

vec3 drift(float t) {
  vec4 s = aSeed;
  vec3 p;
  p.x = 3.4 * sin(t * (0.10 + 0.08 * s.x) + s.y * 6.28) + 1.5 * sin(t * (0.29 + 0.2 * s.z) + s.x * 12.0);
  p.z = 3.4 * sin(t * (0.09 + 0.07 * s.y) + s.z * 6.28) + 1.5 * sin(t * (0.26 + 0.2 * s.x) + s.y * 9.0);
  float rise = pow(max(0.0, sin(t * 0.045 * (0.6 + s.z) + s.x * 20.0)), 6.0);
  p.y = 0.45 * sin(t * (0.4 + 0.3 * s.y) + s.z * 8.0) + 0.2 * sin(t * 1.2 * (0.5 + s.x)) + rise * (3.5 + 6.0 * s.y);
  return p;
}

void main() {
  float k = aTrail;
  vec3 head = drift(uTime);
  vec3 tail = drift(uTime - k * 0.045);
  vec3 hw;
  if (aSeed.w > 0.955) {
    // curious fireflies: from time to time they come close to the viewer
    float ph = uTime * (0.018 + 0.01 * aSeed.x) + aSeed.y * 6.28;
    float nearK = smoothstep(0.25, 0.9, 0.5 + 0.5 * sin(ph));
    float ang = uTime * (0.05 + 0.05 * aSeed.z) + aSeed.x * 40.0;
    vec3 off = vec3(sin(ang), 0.0, cos(ang)) * mix(20.0, 1.6 + aSeed.z * 1.5, nearK);
    off.y = mix(1.5, -0.25 + aSeed.y * 0.6, nearK) + head.y * 0.3;
    hw = uCamPos + off;
  } else {
    vec2 xz = wrapAround2(position.xz + head.xz, uCamPos.xz, uPeriod);
    hw = vec3(xz.x, position.y + head.y, xz.y);
  }
  hw.y = max(hw.y, 0.18);
  vec3 wp = hw + (tail - head);
  wp.y = max(wp.y, 0.14);

  vec4 mv = viewMatrix * vec4(wp, 1.0);
  float dist = length(wp - uCamPos);

  float b = 0.5 + 0.5 * sin(uTime * (0.55 + 0.9 * aSeed.z) + aSeed.y * 40.0);
  b = smoothstep(0.1, 1.0, b);
  b = 0.1 + 0.9 * b * b;

  float tk = 1.0 - k / float(${TRAIL});
  float trail = k < 0.5 ? 1.0 : 0.45 * tk * tk;
  float fade = 1.0 - smoothstep(uPeriod * 0.33, uPeriod * 0.48, dist);
  vColor = mix(vec3(0.62, 1.0, 0.28), vec3(1.0, 0.86, 0.35), aSeed.x * 0.5);

  float size = k < 0.5 ? 0.16 : 0.09 * tk + 0.03;
  float px = size * uProjScale / max(-mv.z, 0.05);
  float bokeh = 1.0 - smoothstep(0.5, 3.0, -mv.z);
  float grow = 1.0 + bokeh * 1.5;
  px *= grow;
  float a = b * trail * fade * uGlow * 1.25 / mix(1.0, grow * grow, 0.75);
  float minPx = 1.6 * uPixelRatio;
  if (px < minPx) { a *= px * px / (minPx * minPx); px = minPx; }
  vSoft = bokeh;
  vAlpha = a;
  gl_PointSize = min(px, 120.0 * uPixelRatio);
  gl_Position = projectionMatrix * mv;
  if (a < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`

/** Hundreds of fireflies with soft light trails; their motion is computed entirely on the GPU. */
export class Fireflies {
  readonly points: THREE.Points
  private count: number

  constructor(shared: SharedUniforms, count: number, period: number, seed = 5) {
    this.count = count
    const rnd = mulberry32(seed)
    const n = count * TRAIL
    const pos = new Float32Array(n * 3)
    const sd = new Float32Array(n * 4)
    const tr = new Float32Array(n)
    for (let i = 0; i < count; i++) {
      const x = (rnd() - 0.5) * period
      const z = (rnd() - 0.5) * period
      const y = 0.35 + Math.pow(rnd(), 1.8) * 4.5
      const s = [rnd(), rnd(), rnd(), rnd()]
      for (let k = 0; k < TRAIL; k++) {
        const j = i * TRAIL + k
        pos.set([x, y, z], j * 3)
        sd.set(s, j * 4)
        tr[j] = k
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 4))
    g.setAttribute('aTrail', new THREE.BufferAttribute(tr, 1))
    const m = new THREE.ShaderMaterial({
      uniforms: { ...shared, uPeriod: { value: period } },
      vertexShader: VERT,
      fragmentShader: GLOW_SPRITE_FRAG,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    })
    this.points = new THREE.Points(g, m)
    this.points.frustumCulled = false
    this.points.renderOrder = 5
  }

  setDensity(d: number) {
    this.points.geometry.setDrawRange(0, Math.round(this.count * d) * TRAIL)
  }
}
