import * as THREE from 'three'
import { mulberry32 } from '../World'
import { COMMON, PIVOT, SPRITE_HEAD, SPRITE_TAIL, SPRITE_FRAG, instanced, type Inst } from './lib'
import { makeEdison, type EdisonShape } from './geometry'

/**
 * Vintage Edison pendant lamps: ribbed brass socket on a black braided cord, clear glass
 * and a glowing filament inside. Three bulb shapes. The opaque parts and the glass are drawn
 * in two passes, so the filament is seen through the glass.
 */

const PERIOD = new THREE.Vector3(120, 120, 120)

const VERT = /* glsl */ `
${COMMON}
${PIVOT}
uniform float uCenter;
attribute float aPart;
varying float vPart;
varying float vInten;
varying float vFade;
varying float vSeed;
varying vec3 vN;
varying vec3 vW;
varying vec3 vC;
void main() {
  mat3 S = swayRot();
  mat3 Y = rotY(aP.w * uTime + aP.z * 4.0);
  vec3 piv = pivotW();
  vec3 wp = piv + S * (vec3(0.0, -aP.x, 0.0) + Y * (position * aP.y));
  vec3 c = piv + S * vec3(0.0, -aP.x + uCenter * aP.y, 0.0);
  vN = S * (Y * normal);
  vW = wp;
  vC = c;
  vPart = aPart;
  vSeed = aQ.w;
  vInten = lightFx(aQ.w, c, 1.2) * (0.75 + 0.4 * aQ.z);
  vFade = fadeOf(length(c - uCamPos), 38.0, 50.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  if (vFade <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`

const SOLID_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform float uGlow;
varying float vPart;
varying float vInten;
varying float vFade;
varying float vSeed;
varying vec3 vN;
varying vec3 vW;
varying vec3 vC;
void main() {
  if (vPart > 2.5 && vPart < 3.5) discard; // glass is drawn in the second pass
  if (vFade < fract(vSeed * 5.31) * 0.9 + 0.05) discard;
  vec3 n = normalize(vN);
  vec3 V = normalize(uCamPos - vW);
  vec3 col;
  if (vPart < 0.5) {
    // aged brass, lit from below by its own bulb
    vec3 L = normalize(vC - vW);
    float diff = max(dot(n, L), 0.0) * 0.7 + 0.08;
    float spec = pow(max(dot(reflect(-L, n), V), 0.0), 28.0);
    col = vec3(0.5, 0.32, 0.12) * diff * vInten * 0.9 + vec3(1.0, 0.7, 0.35) * spec * vInten * 0.6 + vec3(0.02, 0.014, 0.006);
  } else if (vPart < 5.5) {
    // the hot filament
    col = vec3(1.0, 0.5, 0.16) * 3.4 * vInten;
  } else if (vPart < 6.5) {
    col = vec3(0.7, 0.42, 0.18) * 0.35 * vInten;
  } else {
    col = vec3(0.015);
  }
  gl_FragColor = vec4(col * uGlow, 1.0);
}
`

const GLASS_FRAG = /* glsl */ `
uniform vec3 uCamPos;
uniform float uGlow;
varying float vPart;
varying float vInten;
varying float vFade;
varying vec3 vN;
varying vec3 vW;
void main() {
  if (vPart < 2.5 || vPart > 3.5) discard;
  vec3 n = normalize(vN);
  vec3 V = normalize(uCamPos - vW);
  float ndv = abs(dot(n, V));
  // clear amber glass: almost invisible in the middle, glowing at the edges, with a soft highlight
  float fres = pow(1.0 - ndv, 2.5);
  float hl = pow(max(dot(reflect(-V, n), normalize(vec3(0.35, 1.0, 0.25))), 0.0), 60.0);
  vec3 col = vec3(1.0, 0.58, 0.25) * (0.03 + 0.45 * fres) * vInten + vec3(1.0, 0.85, 0.65) * hl * 0.35 * vInten;
  gl_FragColor = vec4(col * vFade * uGlow, 1.0);
}
`

const CORD_VERT = /* glsl */ `
${COMMON}
${PIVOT}
varying float vAlpha;
void main() {
  vec3 piv = pivotW();
  vec3 wp = position.x < 0.5 ? piv + swayRot() * vec3(0.0, -aP.x + 0.05 * aP.y, 0.0) : piv;
  vAlpha = fadeOf(length(piv + vec3(0.0, -aP.x, 0.0) - uCamPos), 10.0, 42.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`
const CORD_FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  if (vAlpha < 0.01) discard;
  gl_FragColor = vec4(vec3(0.025, 0.022, 0.02), vAlpha * 0.9);
}
`

const GLOW_VERT = /* glsl */ `
${SPRITE_HEAD}
${PIVOT}
uniform float uCenter;
void main() {
  vec3 center = pivotW() + swayRot() * vec3(0.0, -aP.x + uCenter * aP.y, 0.0);
  float d = length(center - uCamPos);
  float size = 0.42 * aP.y;
  float alpha = 0.3 * lightFx(aQ.w, center, 1.2) * (0.75 + 0.4 * aQ.z) * (1.0 - smoothstep(44.0, 55.0, d))
    * mix(0.6, 1.6, smoothstep(10.0, 40.0, d)) * smoothstep(1.5, 7.0, d);
  vColor = vec3(1.0, 0.55, 0.2);
${SPRITE_TAIL}
`

export class EdisonPendants {
  readonly objects: THREE.Object3D[] = []

  constructor(U: (extra?: Record<string, THREE.IUniform>) => Record<string, THREE.IUniform>, count: number, seed: number) {
    const rnd = mulberry32(seed)
    const r = (a: number, b: number) => a + (b - a) * rnd()
    const per: Inst[] = [0, 1, 2].map(() => ({ aPivot: { size: 3, data: [] }, aP: { size: 4, data: [] }, aQ: { size: 4, data: [] } }))
    for (let i = 0; i < count; i++) {
      const k = Math.floor(rnd() * 3)
      // pendants often hang in small clusters of two or three, like in a café
      const pv = [(rnd() - 0.5) * PERIOD.x, (rnd() - 0.5) * PERIOD.y, (rnd() - 0.5) * PERIOD.z]
      const group = rnd() < 0.45 ? 3 : 1
      for (let g = 0; g < group; g++) {
        const kk = group > 1 ? (k + g) % 3 : k
        per[kk].aPivot.data.push(pv[0] + (g ? r(-0.5, 0.5) : 0), pv[1], pv[2] + (g ? r(-0.5, 0.5) : 0))
        per[kk].aP.data.push(r(1.5, 9), r(1.6, 2.4), rnd() * 6.28, r(-0.04, 0.04))
        per[kk].aQ.data.push(r(0.01, 0.03), r(0.35, 0.7), rnd(), rnd())
      }
    }
    // test hook: the pendant closest to the start
    let best = Infinity
    for (const k of [0, 1, 2]) {
      const pv = per[k].aPivot.data
      for (let i = 0; i < pv.length / 3; i++) {
        const y = pv[i * 3 + 1] - per[k].aP.data[i * 4]
        const d = Math.hypot(pv[i * 3], y, pv[i * 3 + 2])
        if (d < best) {
          best = d
          ;(window as unknown as { __dreamsEdison?: number[] }).__dreamsEdison = [pv[i * 3], y, pv[i * 3 + 2]]
        }
      }
    }
    const line = new THREE.BufferGeometry()
    line.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3))
    const quad = new THREE.PlaneGeometry(1, 1)
    ;([0, 1, 2] as EdisonShape[]).forEach((k) => {
      const n = per[k].aP.data.length / 4
      if (!n) return
      const model = makeEdison(k)
      const geo = instanced(model.geo, per[k], n)
      const u = () => U({ uPeriod: { value: PERIOD }, uCenter: { value: model.center } })
      this.objects.push(new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: u(), vertexShader: VERT, fragmentShader: SOLID_FRAG })))
      const glass = new THREE.Mesh(
        geo,
        new THREE.ShaderMaterial({
          uniforms: u(),
          vertexShader: VERT,
          fragmentShader: GLASS_FRAG,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      )
      glass.renderOrder = 4
      this.objects.push(glass)
      this.objects.push(new THREE.LineSegments(instanced(line, per[k], n), new THREE.ShaderMaterial({ uniforms: u(), vertexShader: CORD_VERT, fragmentShader: CORD_FRAG, transparent: true, depthWrite: false })))
      const glow = new THREE.Mesh(
        instanced(quad, per[k], n),
        new THREE.ShaderMaterial({
          uniforms: { ...u(), uCore: { value: 0.5 } },
          vertexShader: GLOW_VERT,
          fragmentShader: SPRITE_FRAG,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false,
        }),
      )
      glow.renderOrder = 5
      this.objects.push(glow)
    })
  }
}
