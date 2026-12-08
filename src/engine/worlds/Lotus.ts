import * as THREE from 'three'
import { WRAP } from '../shaders/common'
import type { SharedUniforms } from '../shaders/common'
import { mulberry32 } from './World'

/** Procedural lotus flower: four rings of cupped, pointed petals around a golden seed pod. */
export function makeLotusGeometry(): THREE.BufferGeometry {
  const pos: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const base = new THREE.Color(0.96, 0.93, 0.86)
  const tip = new THREE.Color(0.95, 0.5, 0.68)

  const layers = [
    { n: 9, tilt: 1.22, len: 0.36, w: 0.13, rot: 0.0, cup: 0.5 },
    { n: 8, tilt: 0.86, len: 0.34, w: 0.125, rot: 0.33, cup: 0.6 },
    { n: 7, tilt: 0.5, len: 0.3, w: 0.11, rot: 0.15, cup: 0.7 },
    { n: 5, tilt: 0.22, len: 0.23, w: 0.09, rot: 0.5, cup: 0.8 },
  ]
  const SU = 8
  const SV = 6
  for (const L of layers) {
    for (let p = 0; p < L.n; p++) {
      const a = ((p + L.rot) / L.n) * Math.PI * 2
      const rDir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a))
      const tDir = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a))
      const start = pos.length / 3
      for (let i = 0; i <= SU; i++) {
        const u = i / SU
        const th = L.tilt - 0.35 * u * u // petal tips curl inward
        // integrate the centre line
        let rc = 0.035, yc = 0.0
        const steps = 6
        for (let s = 1; s <= steps; s++) {
          const uu = (u * s) / steps
          const tt = L.tilt - 0.35 * uu * uu
          rc += Math.sin(tt) * (L.len * u) / steps
          yc += Math.cos(tt) * (L.len * u) / steps
        }
        const width = L.w * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 0.85) + 0.004
        const nIn = new THREE.Vector2(-Math.cos(th), Math.sin(th))
        for (let j = 0; j <= SV; j++) {
          const v = (j / SV) * 2 - 1
          const cupOff = v * v * L.cup * width
          const r = rc + nIn.x * cupOff
          const y = yc + nIn.y * cupOff
          const P = new THREE.Vector3().addScaledVector(rDir, r).addScaledVector(tDir, v * width)
          P.y = y
          pos.push(P.x, P.y, P.z)
          const c = base.clone().lerp(tip, Math.pow(u, 1.6) * (0.85 + 0.15 * (1 - Math.abs(v))))
          col.push(c.r, c.g, c.b)
        }
      }
      for (let i = 0; i < SU; i++) {
        for (let j = 0; j < SV; j++) {
          const a0 = start + i * (SV + 1) + j
          const b0 = a0 + SV + 1
          idx.push(a0, b0, a0 + 1, b0, b0 + 1, a0 + 1)
        }
      }
    }
  }
  // seed pod
  const podStart = pos.length / 3
  const podR = 0.055
  const SEG = 14
  pos.push(0, 0.075, 0)
  col.push(0.95, 0.78, 0.3)
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * Math.PI * 2
    pos.push(Math.cos(a) * podR, 0.068, Math.sin(a) * podR)
    col.push(0.9, 0.72, 0.28)
    pos.push(Math.cos(a) * podR * 0.8, 0.0, Math.sin(a) * podR * 0.8)
    col.push(0.75, 0.62, 0.3)
  }
  for (let i = 0; i < SEG; i++) {
    const t0 = podStart + 1 + i * 2
    idx.push(podStart, t0 + 2, t0)
    idx.push(t0, t0 + 2, t0 + 1, t0 + 1, t0 + 2, t0 + 3)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** Lily pad: a round leaf with a notch and a slightly raised rim. */
export function makePadGeometry(): THREE.BufferGeometry {
  const pos: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const SEG = 30
  const RINGS = 4
  const gap = 0.32
  pos.push(0, 0.004, 0)
  col.push(0.03, 0.07, 0.035)
  for (let r = 1; r <= RINGS; r++) {
    const rr = r / RINGS
    for (let i = 0; i <= SEG; i++) {
      const a = gap / 2 + (i / SEG) * (Math.PI * 2 - gap)
      const y = 0.004 + Math.pow(rr, 6) * 0.03
      pos.push(Math.cos(a) * rr, y, Math.sin(a) * rr)
      const vein = 0.5 + 0.5 * Math.cos(a * 9)
      col.push(0.035 + 0.01 * vein, 0.075 + 0.02 * rr + 0.012 * vein, 0.035)
    }
  }
  for (let i = 0; i < SEG; i++) idx.push(0, 1 + i + 1, 1 + i)
  for (let r = 1; r < RINGS; r++) {
    const a0 = 1 + (r - 1) * (SEG + 1)
    const b0 = 1 + r * (SEG + 1)
    for (let i = 0; i < SEG; i++) {
      idx.push(a0 + i, b0 + i + 1, b0 + i, a0 + i, a0 + i + 1, b0 + i + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

const LOTUS_VERT = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform float uPeriod;
attribute vec3 color;
attribute vec4 aInst;  // x, z, scale, rotation
attribute vec4 aInst2; // phase, tint, open, lift
varying vec3 vN;
varying vec3 vColor;
varying vec3 vWorld;
${WRAP}
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
void main() {
  vec2 xz = wrapAround2(aInst.xy, uCamPos.xz, uPeriod);
  float ph = aInst2.x;
  float rot = aInst.w + 0.06 * sin(uTime * 0.11 + ph * 5.0);
  vec3 p = position;
  // closed buds: petals pulled to the axis
  float open = aInst2.z;
  p.xz *= mix(0.42, 1.0, open);
  p.y *= mix(1.35, 1.0, open);
  mat3 R = rotX(0.035 * sin(uTime * 0.7 + ph * 3.0)) * rotZ(0.035 * sin(uTime * 0.6 + ph * 5.0)) * rotY(rot);
  p = R * (p * aInst.z);
  p.y += aInst2.w + 0.012 * sin(uTime * 0.9 + ph * 7.0);
  vec3 wp = vec3(xz.x, 0.0, xz.y) + p;
  vN = R * normal;
  vColor = mix(color, vec3(dot(color, vec3(0.33))) * vec3(1.0, 0.98, 0.97), aInst2.y);
  vWorld = wp;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`

const LOTUS_FRAG = /* glsl */ `
uniform vec3 uCamPos;
uniform vec3 uMoonDir;
uniform vec3 uMoonLight;
uniform vec3 uSkyAmb;
uniform vec3 uHaze;
uniform float uFogStart;
uniform float uFogEnd;
uniform float uGloss;
uniform float uTrans;
uniform float uSelf;
uniform float uGlow;
varying vec3 vN;
varying vec3 vColor;
varying vec3 vWorld;
void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 V = normalize(uCamPos - vWorld);
  float ndl = dot(n, uMoonDir);
  float diff = max(ndl, 0.0);
  float trans = max(-ndl, 0.0) * uTrans;
  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  vec3 R = reflect(-uMoonDir, n);
  float spec = pow(max(dot(R, V), 0.0), 60.0) * uGloss;
  vec3 col = vColor * (uMoonLight * (diff + trans) + uSkyAmb + uMoonLight * rim * 0.25) + uMoonLight * spec;
  col += vColor * uSelf * uGlow;
  float dist = length(uCamPos - vWorld);
  col = mix(col, uHaze, smoothstep(uFogStart, uFogEnd, dist));
  gl_FragColor = vec4(col, 1.0);
}
`

export interface LotusLight {
  moonDir: THREE.Vector3
  moonLight: THREE.Color
  skyAmb: THREE.Color
  haze: THREE.Color
  fogStart: number
  fogEnd: number
}

/** Clusters of lily pads with lotus flowers and buds, wrapped around the camera like everything else. */
export class LotusField {
  readonly flowers: THREE.Mesh
  readonly pads: THREE.Mesh
  private flowerCount: number
  private padCount: number

  constructor(shared: SharedUniforms, light: LotusLight, period: number, clusters: number) {
    const rnd = mulberry32(2024)
    const padInst: number[] = []
    const padInst2: number[] = []
    const flInst: number[] = []
    const flInst2: number[] = []
    for (let c = 0; c < clusters; c++) {
      const cx = (rnd() - 0.5) * period
      const cz = (rnd() - 0.5) * period
      // keep the very start of the journey open water
      if (Math.hypot(cx, cz) < 5) continue
      const nPads = 4 + Math.floor(rnd() * 11)
      const spread = 1.5 + rnd() * 3.5
      const flowersHere = 1 + Math.floor(rnd() * 3.4)
      for (let i = 0; i < nPads; i++) {
        const a = rnd() * Math.PI * 2
        const d = Math.sqrt(rnd()) * spread
        const x = cx + Math.cos(a) * d
        const z = cz + Math.sin(a) * d
        const s = 0.22 + rnd() * 0.42
        padInst.push(x, z, s, rnd() * Math.PI * 2)
        padInst2.push(rnd() * 10, rnd(), 1, 0)
        if (i < flowersHere) {
          const open = rnd() < 0.2 ? 0.15 + rnd() * 0.3 : 0.75 + rnd() * 0.25
          flInst.push(x + (rnd() - 0.5) * 0.2, z + (rnd() - 0.5) * 0.2, 0.7 + rnd() * 0.8, rnd() * Math.PI * 2)
          flInst2.push(rnd() * 10, rnd() < 0.3 ? 0.85 : rnd() * 0.25, open, 0.02 + rnd() * 0.03)
        }
      }
    }
    this.padCount = padInst.length / 4
    this.flowerCount = flInst.length / 4

    const mk = (geo: THREE.BufferGeometry, a: number[], b: number[], u: Record<string, THREE.IUniform>) => {
      const ig = new THREE.InstancedBufferGeometry()
      ig.index = geo.index
      ig.setAttribute('position', geo.getAttribute('position'))
      ig.setAttribute('normal', geo.getAttribute('normal'))
      ig.setAttribute('color', geo.getAttribute('color'))
      ig.setAttribute('aInst', new THREE.InstancedBufferAttribute(new Float32Array(a), 4))
      ig.setAttribute('aInst2', new THREE.InstancedBufferAttribute(new Float32Array(b), 4))
      ig.instanceCount = a.length / 4
      const m = new THREE.ShaderMaterial({ uniforms: u, vertexShader: LOTUS_VERT, fragmentShader: LOTUS_FRAG, side: THREE.DoubleSide })
      const mesh = new THREE.Mesh(ig, m)
      mesh.frustumCulled = false
      return mesh
    }
    const common = {
      uTime: shared.uTime,
      uCamPos: shared.uCamPos,
      uGlow: shared.uGlow,
      uPeriod: { value: period },
      uMoonDir: { value: light.moonDir.clone().normalize() },
      uMoonLight: { value: light.moonLight },
      uSkyAmb: { value: light.skyAmb },
      uHaze: { value: light.haze },
      uFogStart: { value: light.fogStart },
      uFogEnd: { value: light.fogEnd },
    }
    this.pads = mk(makePadGeometry(), padInst, padInst2, { ...common, uGloss: { value: 0.35 }, uTrans: { value: 0.1 }, uSelf: { value: 0.0 } })
    this.flowers = mk(makeLotusGeometry(), flInst, flInst2, { ...common, uGloss: { value: 0.05 }, uTrans: { value: 0.45 }, uSelf: { value: 0.03 } })
  }

  setDensity(d: number) {
    const k = 0.35 + 0.65 * d
    ;(this.pads.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(this.padCount * k)
    ;(this.flowers.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(this.flowerCount * k)
  }
}
