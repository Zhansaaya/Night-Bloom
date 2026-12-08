import * as THREE from 'three'
import { mulberry32 } from '../World'
import { NOISE } from '../../shaders/common'

/** Parameters that give every tree its own silhouette. */
export interface TreeSpec {
  seed: number
  origin: THREE.Vector3
  trunkHeight: number
  trunkRadius: number
  depth: number
  children: number[] // number of child branches per depth level
  spread: number // angle between parent and child (radians)
  lengthRatio: number
  radiusRatio: number
  upBias: number // how strongly branches grow upwards
  droop: number // how strongly thin branches bend down (weeping arcs)
  bend: number // random curvature
  trunkLean: THREE.Vector3
  childStart: number // children start this far along the parent (0..1)
  roots: number
  foliageFrom: number // foliage grows on branches of this depth and deeper
}

export interface Spot {
  pos: THREE.Vector3
  dir: THREE.Vector3
  depth: number
}

interface Branch {
  pts: THREE.Vector3[]
  radii: number[]
  along: number[] // distance from the root
  depth: number
}

export interface TreeData {
  branches: Branch[]
  spots: Spot[] // points along foliage-bearing branches
  crownCenter: THREE.Vector3
  crownRadius: number
}

const UP = new THREE.Vector3(0, 1, 0)

function randomUnit(rnd: () => number) {
  const z = rnd() * 2 - 1
  const a = rnd() * Math.PI * 2
  const r = Math.sqrt(1 - z * z)
  return new THREE.Vector3(Math.cos(a) * r, z, Math.sin(a) * r)
}

/** Recursive branching growth. */
export function growTree(spec: TreeSpec): TreeData {
  const rnd = mulberry32(spec.seed)
  const branches: Branch[] = []
  const spots: Spot[] = []

  const grow = (start: THREE.Vector3, dir0: THREE.Vector3, len: number, r0: number, depth: number, along0: number) => {
    // long branches of giant trees get longer segments, so big trees stay light
    const segs = Math.max(3, Math.round(len / Math.max(0.55, len / 9)))
    const step = len / segs
    const pts = [start.clone()]
    const radii = [r0]
    const along = [along0]
    const dir = dir0.clone().normalize()
    const r1 = r0 * spec.radiusRatio
    const p = start.clone()
    for (let i = 1; i <= segs; i++) {
      const t = i / segs
      dir.addScaledVector(randomUnit(rnd), spec.bend * 0.35)
      dir.addScaledVector(UP, spec.upBias * 0.12)
      if (depth >= 2) dir.y -= spec.droop * 0.1 * t * (depth / spec.depth)
      if (depth === 0) dir.add(spec.trunkLean.clone().multiplyScalar(0.08 * Math.sin(t * Math.PI * 1.5)))
      dir.normalize()
      p.addScaledVector(dir, step)
      pts.push(p.clone())
      radii.push(THREE.MathUtils.lerp(r0, r1, t))
      along.push(along0 + len * t)
      if (depth >= spec.foliageFrom) spots.push({ pos: p.clone(), dir: dir.clone(), depth })
    }
    branches.push({ pts, radii, along, depth })

    if (depth >= spec.depth) return
    const count = spec.children[depth] ?? 2
    for (let c = 0; c < count; c++) {
      const tStart = c === 0 && depth > 0 ? 1 : spec.childStart + (1 - spec.childStart) * rnd()
      const idx = Math.min(pts.length - 1, Math.max(1, Math.round(tStart * (pts.length - 1))))
      const from = pts[idx]
      const parentDir = pts[idx].clone().sub(pts[idx - 1]).normalize()
      // rotate the parent direction by the spread angle around a random perpendicular axis
      const axis = new THREE.Vector3().crossVectors(parentDir, randomUnit(rnd)).normalize()
      const ang = spec.spread * (0.6 + 0.6 * rnd())
      const nd = parentDir.clone().applyAxisAngle(axis, ang)
      // spread children evenly around the parent
      nd.applyAxisAngle(parentDir, (c / count) * Math.PI * 2 + rnd() * 0.8)
      const nlen = len * spec.lengthRatio * (0.75 + 0.45 * rnd())
      grow(from, nd, nlen, radii[idx] * 0.78, depth + 1, along[idx])
    }
  }

  const trunkDir = UP.clone().add(spec.trunkLean.clone().multiplyScalar(0.25)).normalize()
  grow(spec.origin.clone(), trunkDir, spec.trunkHeight, spec.trunkRadius, 0, 0)

  // roots: thin tendrils that fade into the dark (the trees float in space)
  for (let i = 0; i < spec.roots; i++) {
    const a = (i / spec.roots) * Math.PI * 2 + rnd()
    const d = new THREE.Vector3(Math.cos(a) * 0.8, -1, Math.sin(a) * 0.8).normalize()
    const pts: THREE.Vector3[] = []
    const radii: number[] = []
    const along: number[] = []
    const p = spec.origin.clone().add(new THREE.Vector3(0, 0.4, 0))
    const segs = 8
    for (let k = 0; k <= segs; k++) {
      pts.push(p.clone())
      radii.push(spec.trunkRadius * 0.55 * (1 - k / segs) + 0.01)
      along.push(-k * 0.5)
      d.addScaledVector(randomUnit(rnd), 0.25).normalize()
      d.y = Math.min(d.y, -0.3)
      p.addScaledVector(d, 0.45 + 0.1 * rnd())
    }
    branches.push({ pts, radii, along, depth: 1 })
  }

  const center = new THREE.Vector3()
  for (const s of spots) center.add(s.pos)
  center.divideScalar(Math.max(1, spots.length))
  let rad = 0
  for (const s of spots) rad = Math.max(rad, s.pos.distanceTo(center))
  return { branches, spots, crownCenter: center, crownRadius: rad }
}

/** Builds one low-poly tube mesh for all branches of a tree. */
export function buildBarkGeometry(tree: TreeData): THREE.BufferGeometry {
  const it = buildBarkSteps(tree)
  let r = it.next()
  while (!r.done) r = it.next()
  return r.value
}

/**
 * Same as buildBarkGeometry, but yields every few hundred branches so a giant tree
 * can be built over several frames.
 */
export function* buildBarkSteps(tree: TreeData, chunk = 220): Generator<void, THREE.BufferGeometry, void> {
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  // thick branches first: far away trees simply draw fewer indices (no thin twigs)
  const sorted = [...tree.branches].sort((a, b) => a.depth - b.depth)
  const depthEnds: number[] = []
  let nx = 0, ny = 0, nz = 0
  let done = 0
  for (const b of sorted) {
    while (depthEnds.length < b.depth) depthEnds.push(idx.length)
    const radial = b.depth === 0 ? 10 : b.depth === 1 ? 8 : b.depth === 2 ? 6 : b.depth === 3 ? 5 : b.depth === 4 ? 4 : 3
    const start = pos.length / 3
    const P = b.pts
    for (let i = 0; i < P.length; i++) {
      const p = P[i]
      const q0 = i < P.length - 1 ? p : P[i - 1]
      const q1 = i < P.length - 1 ? P[i + 1] : p
      let tx = q1.x - q0.x, ty = q1.y - q0.y, tz = q1.z - q0.z
      const tl = Math.hypot(tx, ty, tz) || 1
      tx /= tl; ty /= tl; tz /= tl
      if (i === 0) {
        // normal = t x (up or x-axis)
        if (Math.abs(ty) < 0.9) { nx = -tz; ny = 0; nz = tx } else { nx = 0; ny = tz; nz = -ty }
      } else {
        // parallel transport keeps the tube from twisting
        const d = nx * tx + ny * ty + nz * tz
        nx -= tx * d; ny -= ty * d; nz -= tz * d
      }
      const nl = Math.hypot(nx, ny, nz) || 1
      nx /= nl; ny /= nl; nz /= nl
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx
      const rad = b.radii[i]
      for (let j = 0; j <= radial; j++) {
        const a = (j / radial) * Math.PI * 2
        const ca = Math.cos(a), sa = Math.sin(a)
        const ox = nx * ca + bx * sa, oy = ny * ca + by * sa, oz = nz * ca + bz * sa
        pos.push(p.x + ox * rad, p.y + oy * rad, p.z + oz * rad)
        nor.push(ox, oy, oz)
        uv.push(j / radial, b.along[i])
      }
    }
    for (let i = 0; i < P.length - 1; i++) {
      for (let j = 0; j < radial; j++) {
        const a = start + i * (radial + 1) + j
        const c = a + radial + 1
        idx.push(a, c, a + 1, c, c + 1, a + 1)
      }
    }
    if (++done % chunk === 0) yield
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  while (depthEnds.length < 12) depthEnds.push(idx.length)
  // depthEnds[d] = index count of all branches with depth <= d
  g.userData.depthEnds = depthEnds
  return g
}

const BARK_VERT = /* glsl */ `
uniform float uTime;
uniform vec3 uSwayCenter;
varying vec3 vN;
varying vec3 vW;
varying vec2 vUV;
void main() {
  vec3 p = position;
  // the crown moves gently, the trunk stays still
  float h = max(0.0, p.y - uSwayCenter.y + 4.0);
  p.x += sin(uTime * 0.35 + p.y * 0.2) * 0.012 * h;
  p.z += sin(uTime * 0.3 + p.x * 0.2) * 0.01 * h;
  vN = normal;
  vW = p;
  vUV = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`

const BARK_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uLightPos;
uniform vec3 uLightColor;
uniform float uLightRange;
uniform vec3 uVeinColor;
uniform float uVein;
uniform float uBaseY;
uniform float uGlow;
uniform vec2 uFadeFar;
varying vec3 vN;
varying vec3 vW;
varying vec2 vUV;
${NOISE}
void main() {
  vec3 n = normalize(vN);
  vec3 V = normalize(uCamPos - vW);
  vec3 L = uLightPos - vW;
  float d = length(L);
  L /= d;
  // the only light comes from the glowing crown itself
  float fall = 1.0 / (1.0 + pow(d / uLightRange, 2.0));
  float wrapDiff = max(dot(n, L) * 0.6 + 0.4, 0.0);
  float barkNoise = 0.8 + 0.2 * vnoise3(vec3(vUV.x * 6.0, vUV.y * 1.5, 0.0));
  vec3 bark = vec3(0.05, 0.04, 0.035) * barkNoise;
  vec3 col = bark * uLightColor * wrapDiff * fall * 1.7 + bark * 0.06;
  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  col += uLightColor * rim * fall * 0.05;
  // thin glowing veins that pulse slowly upwards
  if (uVein > 0.0) {
    float x = vUV.x * 5.0 + 0.25 * sin(vUV.y * 1.3) + 0.3 * vnoise3(vec3(vUV.y * 0.8, vUV.x * 3.0, 1.0));
    float vein = exp(-pow((fract(x) - 0.5) * 18.0, 2.0));
    float pulse = 0.45 + 0.55 * (0.5 + 0.5 * sin(vUV.y * 0.9 - uTime * 0.8));
    col += uVeinColor * vein * pulse * uVein * uGlow;
  }
  col *= smoothstep(uBaseY - 3.5, uBaseY + 0.6, vW.y);
  col *= 1.0 - smoothstep(uFadeFar.x, uFadeFar.y, length(uCamPos - vW));
  gl_FragColor = vec4(col, 1.0);
}
`

export function makeBarkMaterial(
  shared: { uTime: THREE.IUniform; uCamPos: THREE.IUniform; uGlow: THREE.IUniform },
  o: { light: THREE.Vector3; lightColor: THREE.Color; range: number; veinColor: THREE.Color; vein: number; baseY: number; fade?: [number, number] },
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uCamPos: shared.uCamPos,
      uGlow: shared.uGlow,
      uSwayCenter: { value: o.light },
      uLightPos: { value: o.light },
      uLightColor: { value: o.lightColor },
      uLightRange: { value: o.range },
      uVeinColor: { value: o.veinColor },
      uVein: { value: o.vein },
      uBaseY: { value: o.baseY },
      uFadeFar: { value: new THREE.Vector2(...(o.fade ?? [1e5, 2e5])) },
    },
    vertexShader: BARK_VERT,
    fragmentShader: BARK_FRAG,
  })
}
