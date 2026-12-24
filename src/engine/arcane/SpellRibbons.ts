import * as THREE from 'three'

/**
 * GPU light ribbons for the cursor and every spell. All ribbons of the world live in ONE buffer
 * geometry (one draw call). JS only pushes the newest head point of each active ribbon; the
 * vertex shader turns the polyline into a camera-facing ribbon with a soft glowing profile.
 */

export const PALETTE = /* glsl */ `
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uEnemy;
vec3 palette(float i) {
  return i < 0.5 ? uPrimary : i < 1.5 ? uSecondary : i < 2.5 ? uEnemy : vec3(1.0, 0.96, 0.9);
}
`

/** colour slots used by ribbons, sparks and cores */
export const COL = { primary: 0, secondary: 1, enemy: 2, white: 3 } as const

export interface ArcaneColors {
  [k: string]: THREE.IUniform
  uPrimary: { value: THREE.Color }
  uSecondary: { value: THREE.Color }
  uEnemy: { value: THREE.Color }
}

const VERT = /* glsl */ `
attribute vec3 aPrev;
attribute vec3 aNext;
attribute vec4 aInfo; // side, u (0 head .. 1 tail), width (world units), intensity
attribute float aCol;
uniform float uProjScale;
uniform vec2 uHalfRes;
varying float vX;
varying float vU;
varying float vI;
varying vec3 vC;
${PALETTE}
void main() {
  vec4 c = projectionMatrix * viewMatrix * vec4(position, 1.0);
  if (aInfo.w <= 0.0 || c.w < 0.05) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vI = 0.0; vX = 0.0; vU = 1.0; vC = vec3(0.0);
    return;
  }
  vec4 cp = projectionMatrix * viewMatrix * vec4(aPrev, 1.0);
  vec4 cn = projectionMatrix * viewMatrix * vec4(aNext, 1.0);
  vec2 sp = cp.xy / max(cp.w, 0.05) * uHalfRes;
  vec2 sn = cn.xy / max(cn.w, 0.05) * uHalfRes;
  vec2 d = sn - sp;
  d = length(d) < 1e-3 ? vec2(1.0, 0.0) : normalize(d);
  vec2 nrm = vec2(-d.y, d.x);
  float wpx = max(aInfo.z * uProjScale / c.w, 1.2);
  gl_Position = c + vec4(nrm * aInfo.x * wpx / uHalfRes * c.w, 0.0, 0.0);
  vX = aInfo.x;
  vU = aInfo.y;
  vI = aInfo.w * (wpx < 1.5 ? wpx / 1.5 : 1.0);
  vC = palette(aCol);
}
`

const FRAG = /* glsl */ `
uniform float uGlow;
varying float vX;
varying float vU;
varying float vI;
varying vec3 vC;
void main() {
  float x2 = vX * vX;
  float core = exp(-x2 * 9.0);
  float glow = exp(-x2 * 2.2) * 0.4;
  float along = pow(clamp(1.0 - vU, 0.0, 1.0), 1.5);
  vec3 col = vC * (glow + core * 0.9) + vec3(1.0) * core * core * 0.55 * (1.0 - vU);
  gl_FragColor = vec4(col * vI * along * uGlow, 1.0);
}
`

export interface Ribbon {
  pts: THREE.Vector3[]
  times: number[]
  maxAge: number
  count: number
  len: number
  color: number
  width: number
  intensity: number
  active: boolean
}

export class RibbonSet {
  readonly mesh: THREE.Mesh
  readonly ribbons: Ribbon[] = []
  private geo: THREE.BufferGeometry
  private pos: Float32Array
  private prev: Float32Array
  private next: Float32Array
  private info: Float32Array
  private col: Float32Array
  readonly halfRes = { value: new THREE.Vector2(640, 360) }

  constructor(count: number, readonly n: number, colors: ArcaneColors, shared: { uProjScale: THREE.IUniform; uGlow: THREE.IUniform }) {
    const verts = count * n * 2
    this.pos = new Float32Array(verts * 3)
    this.prev = new Float32Array(verts * 3)
    this.next = new Float32Array(verts * 3)
    this.info = new Float32Array(verts * 4)
    this.col = new Float32Array(verts)
    const idx: number[] = []
    for (let r = 0; r < count; r++) {
      for (let k = 0; k < n - 1; k++) {
        const a = (r * n + k) * 2
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
      this.ribbons.push({
        pts: Array.from({ length: n }, () => new THREE.Vector3()), times: new Array(n).fill(0), maxAge: 1, count: 0, len: n, color: 0, width: 0.1, intensity: 0, active: false,
      })
    }
    const g = new THREE.BufferGeometry()
    const dyn = (a: Float32Array, size: number) => new THREE.BufferAttribute(a, size).setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('position', dyn(this.pos, 3))
    g.setAttribute('aPrev', dyn(this.prev, 3))
    g.setAttribute('aNext', dyn(this.next, 3))
    g.setAttribute('aInfo', dyn(this.info, 4))
    g.setAttribute('aCol', dyn(this.col, 1))
    g.setIndex(idx)
    this.geo = g
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...colors, uProjScale: shared.uProjScale, uGlow: shared.uGlow, uHalfRes: this.halfRes },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 6
  }

  /** start a ribbon at a point */
  start(i: number, p: THREE.Vector3, color: number, width: number, intensity: number, maxAge: number, time: number) {
    const r = this.ribbons[i]
    r.active = true
    r.count = 1
    r.pts[0].copy(p)
    r.times[0] = time
    r.maxAge = maxAge
    r.color = color
    r.width = width
    r.intensity = intensity
    r.len = this.n
  }

  /** add the newest point (the head) */
  push(i: number, p: THREE.Vector3, time: number) {
    const r = this.ribbons[i]
    const last = r.pts[this.n - 1]
    for (let k = this.n - 1; k > 0; k--) {
      r.pts[k] = r.pts[k - 1]
      r.times[k] = r.times[k - 1]
    }
    r.pts[0] = last.copy(p)
    r.times[0] = time
    r.count = Math.min(this.n, r.count + 1)
  }

  stop(i: number) {
    this.ribbons[i].active = false
  }

  /** writes all ribbons into the GPU buffers; points older than a ribbon's maxAge are dropped */
  commit(time: number) {
    const n = this.n
    let v = 0
    for (const r of this.ribbons) {
      let valid = r.active ? Math.min(r.count, r.len) : 0
      while (valid > 2 && time - r.times[valid - 1] > r.maxAge) valid--
      for (let k = 0; k < n; k++) {
        const kk = Math.min(k, Math.max(0, valid - 1))
        const p = r.pts[kk]
        const pr = r.pts[Math.max(0, kk - 1)]
        const nx = r.pts[Math.min(Math.max(0, valid - 1), kk + 1)]
        const u = valid > 1 ? k / (valid - 1) : 1
        const on = k < valid && valid > 1 ? r.intensity : 0
        const w = r.width * (1 - 0.8 * Math.min(1, u))
        for (let s = 0; s < 2; s++) {
          this.pos.set([p.x, p.y, p.z], v * 3)
          // direction along the ribbon: from the newer point to the older one
          this.prev.set([pr.x, pr.y, pr.z], v * 3)
          this.next.set([nx.x, nx.y, nx.z], v * 3)
          this.info.set([s === 0 ? -1 : 1, u, w, on], v * 4)
          this.col[v] = r.color
          v++
        }
      }
    }
    for (const name of ['position', 'aPrev', 'aNext', 'aInfo', 'aCol']) this.geo.getAttribute(name).needsUpdate = true
  }
}
