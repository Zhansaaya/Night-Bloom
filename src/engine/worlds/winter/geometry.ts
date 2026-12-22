import * as THREE from 'three'
import { mulberry32 } from '../World'
import { growTree, buildBarkGeometry } from '../forest/Tree'
import { mergeParts } from '../lanterns/geometry'
import { FIR_R } from './common'

/**
 * Procedural winter models. Trees are built once at unit height (1) and scaled on the GPU,
 * so every tree of the endless forest shares one geometry.
 */

interface Acc {
  pos: number[]
  nor: number[]
  uv: number[]
  snow: number[]
  part: number[]
  idx: number[]
}
const acc = (): Acc => ({ pos: [], nor: [], uv: [], snow: [], part: [], idx: [] })

function finish(a: Acc): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(a.nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2))
  g.setAttribute('aSnow', new THREE.Float32BufferAttribute(a.snow, 1))
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(a.part, 1))
  g.setIndex(a.idx)
  return g
}

function addGeo(a: Acc, geo: THREE.BufferGeometry, part: number, snow: number) {
  const g = geo
  const p = g.getAttribute('position')
  const n = g.getAttribute('normal')
  const u = g.getAttribute('uv')
  const base = a.pos.length / 3
  for (let i = 0; i < p.count; i++) {
    a.pos.push(p.getX(i), p.getY(i), p.getZ(i))
    let nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i)
    const l = Math.hypot(nx, ny, nz)
    if (!(l > 1e-6)) { nx = 0; ny = 1; nz = 0 } else { nx /= l; ny /= l; nz /= l }
    a.nor.push(nx, ny, nz)
    a.uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0)
    a.snow.push(snow)
    a.part.push(part)
  }
  if (g.index) for (let i = 0; i < g.index.count; i++) a.idx.push(base + g.index.getX(i))
  else for (let i = 0; i < p.count; i++) a.idx.push(base + i)
  geo.dispose()
}

/** A strip surface (rows x cols) with smooth normals computed from the grid. */
function addGrid(a: Acc, P: THREE.Vector3[][], uv: [number, number][][], snow: number[][], part: number, flip: boolean) {
  const rows = P.length
  const cols = P[0].length
  const base = a.pos.length / 3
  const t1 = new THREE.Vector3()
  const t2 = new THREE.Vector3()
  const nn = new THREE.Vector3()
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = P[r][c]
      t1.subVectors(P[Math.min(rows - 1, r + 1)][c], P[Math.max(0, r - 1)][c])
      t2.subVectors(P[r][Math.min(cols - 1, c + 1)], P[r][Math.max(0, c - 1)])
      nn.crossVectors(t2, t1)
      if (flip) nn.negate()
      if (nn.lengthSq() < 1e-12) nn.set(0, flip ? -1 : 1, 0)
      nn.normalize()
      a.pos.push(p.x, p.y, p.z)
      a.nor.push(nn.x, nn.y, nn.z)
      a.uv.push(uv[r][c][0], uv[r][c][1])
      a.snow.push(snow[r][c])
      a.part.push(part)
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i0 = base + r * cols + c
      const i1 = i0 + 1
      const i2 = i0 + cols
      const i3 = i2 + 1
      if (flip) a.idx.push(i0, i2, i1, i1, i2, i3)
      else a.idx.push(i0, i1, i2, i1, i3, i2)
    }
  }
}

const FIR_Y0 = 0.16

function firRadius(y: number) {
  return FIR_R * Math.pow(Math.max(0, (1 - y) / (1 - FIR_Y0)), 0.9)
}

/**
 * Snow-covered spruce: a trunk and whorls of drooping branch fronds. The upper side of every
 * frond carries snow (aSnow), the lower side is dark needles. Returns 8 lantern anchors
 * under the lowest branches.
 */
export function makeFir(seed: number): { geo: THREE.BufferGeometry; anchors: THREE.Vector3[] } {
  const rnd = mulberry32(seed)
  const a = acc()
  // trunk
  const trunk = new THREE.CylinderGeometry(0.0025, 0.013, 1.05, 7, 3, false)
  trunk.translate(0, 0.475, 0)
  addGeo(a, trunk, 0, 0)

  const anchors: THREE.Vector3[] = []
  const NW = 20
  const ROWS = 6
  const up = new THREE.Vector3(0, 1, 0)
  for (let w = 0; w < NW; w++) {
    const y = FIR_Y0 + (0.975 - FIR_Y0) * Math.pow(w / (NW - 1), 0.92)
    const R = firRadius(y)
    const nb = w === 0 ? 8 : Math.round(8 - (3.5 * w) / NW)
    const a0 = w * 2.39996 + rnd() * 0.6
    for (let b = 0; b < nb; b++) {
      const ang = a0 + (b / nb) * Math.PI * 2 + (rnd() - 0.5) * 0.35
      const dir = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang))
      const side = new THREE.Vector3(-dir.z, 0, dir.x)
      const len = Math.max(0.012, R * (0.88 + 0.24 * rnd()))
      const droop = 0.85 + 0.5 * rnd()
      const lift = (rnd() - 0.3) * 0.12
      const P: THREE.Vector3[][] = []
      const PB: THREE.Vector3[][] = []
      const UV: [number, number][][] = []
      const S: number[][] = []
      const SB: number[][] = []
      const snowK = (0.7 + 0.3 * rnd()) * (w === NW - 1 ? 0.8 : 1)
      for (let r = 0; r < ROWS; r++) {
        const t = r / (ROWS - 1)
        const c = new THREE.Vector3().addScaledVector(dir, len * t)
        c.y = y + len * (droop * (0.06 * t - 0.55 * t * t + 0.3 * t * t * t) + lift * t)
        const W = len * 0.5 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * t))), 0.55) + 0.002
        const l = c.clone().addScaledVector(side, -W / 2).addScaledVector(up, -0.32 * W)
        const m = c.clone().addScaledVector(up, 0.1 * W)
        const rr = c.clone().addScaledVector(side, W / 2).addScaledVector(up, -0.32 * W)
        const mb = c.clone().addScaledVector(up, -0.14 * W)
        P.push([l, m, rr])
        PB.push([l.clone(), mb, rr.clone()])
        UV.push([[0, t], [0.5, t], [1, t]])
        S.push([0.5 * snowK, snowK, 0.5 * snowK])
        SB.push([0, 0, 0])
        if (w === 0 && r === 4) {
          const k = 0.62 + 0.16 * rnd()
          const ap = new THREE.Vector3().addScaledVector(dir, len * k)
          ap.y = y + len * (droop * (0.06 * k - 0.55 * k * k + 0.3 * k * k * k) + lift * k) - 0.08 * W
          anchors.push(ap)
        }
      }
      addGrid(a, P, UV, S, 1, false)
      addGrid(a, PB, UV, SB, 2, true)
    }
  }
  while (anchors.length < 8) anchors.push(anchors[anchors.length % Math.max(1, anchors.length)].clone())
  return { geo: finish(a), anchors: anchors.slice(0, 8) }
}

/** Far-away fir: a few stacked cones (about 150 vertices). */
export function makeFirFar(): THREE.BufferGeometry {
  const a = acc()
  const trunk = new THREE.CylinderGeometry(0.004, 0.013, 0.3, 5, 1, true)
  trunk.translate(0, 0.1, 0)
  addGeo(a, trunk, 0, 0)
  const K = 6
  for (let k = 0; k < K; k++) {
    const yb = FIR_Y0 - 0.03 + ((1 - FIR_Y0) * 0.92 * k) / K
    const yt = Math.min(1.0, yb + ((1 - FIR_Y0) / K) * 1.5)
    const rb = firRadius(yb + 0.03) * 1.02
    const cone = new THREE.CylinderGeometry(0.002, rb, yt - yb, 9, 1, true)
    cone.translate(0, (yb + yt) / 2, 0)
    addGeo(a, cone, 1, 0.9)
  }
  return finish(a)
}

/** Bare winter tree (procedural branches); snow lies on the upper side of every branch. */
export function makeBareTree(seed: number): { geo: THREE.BufferGeometry; anchors: THREE.Vector3[] } {
  const spec = {
    seed, origin: new THREE.Vector3(0, 0, 0), trunkHeight: 5.2, trunkRadius: 0.3, depth: 4,
    children: [5, 3, 3, 2], spread: 0.78, lengthRatio: 0.7, radiusRatio: 0.5, upBias: 0.35, droop: 0.15,
    bend: 0.22, trunkLean: new THREE.Vector3(0.1, 0, -0.05), childStart: 0.4, roots: 0, foliageFrom: 9,
  }
  const tree = growTree(spec)
  let maxY = 0
  for (const b of tree.branches) for (const p of b.pts) maxY = Math.max(maxY, p.y)
  const s = 1 / maxY
  // lantern anchors on fairly horizontal branches, not too far from the trunk
  const rnd = mulberry32(seed + 99)
  const cand: THREE.Vector3[] = []
  for (const b of tree.branches) {
    if (b.depth < 2 || b.depth > 3) continue
    for (let i = 1; i < b.pts.length; i++) {
      const t = i / (b.pts.length - 1)
      if (t < 0.4 || t > 0.9) continue
      const p = b.pts[i].clone().multiplyScalar(s)
      const d = b.pts[i].clone().sub(b.pts[i - 1]).normalize()
      const hd = Math.hypot(p.x, p.z)
      if (Math.abs(d.y) < 0.5 && p.y > 0.3 && p.y < 0.75 && hd < 0.17 && hd > 0.05) {
        p.y -= b.radii[i] * s
        cand.push(p)
      }
    }
  }
  for (let i = cand.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[cand[i], cand[j]] = [cand[j], cand[i]]
  }
  const anchors: THREE.Vector3[] = []
  for (const c of cand) {
    if (anchors.every((a) => a.distanceTo(c) > 0.08)) anchors.push(c)
    if (anchors.length === 8) break
  }
  for (const c of cand) {
    if (anchors.length >= 8) break
    anchors.push(c)
  }
  while (anchors.length < 8) anchors.push(new THREE.Vector3(0.1 * Math.cos(anchors.length), 0.5, 0.1 * Math.sin(anchors.length)))

  const bark = buildBarkGeometry(tree)
  bark.scale(s, s, s)
  const a = acc()
  addGeo(a, bark, 3, 0)
  return { geo: finish(a), anchors }
}

// ---------------- lanterns ----------------
export const GOLD_HOOK = new THREE.Vector3(0.62, 3.05, 0)

/** Swinging parts are stored relative to their hook and flagged with aSwing = 1. */
function withSwing(geo: THREE.BufferGeometry, swing: number) {
  const n = geo.getAttribute('position').count
  geo.setAttribute('aSwing', new THREE.Float32BufferAttribute(new Float32Array(n).fill(swing), 1))
  return geo
}

function mergeSwing(fixed: THREE.BufferGeometry | null, swing: THREE.BufferGeometry): THREE.BufferGeometry {
  const parts = fixed ? [fixed, swing] : [swing]
  const out = new THREE.BufferGeometry()
  const names = ['position', 'normal', 'uv', 'aPart', 'aSwing']
  for (const nm of names) {
    const arrs = parts.map((p) => p.getAttribute(nm).array as Float32Array)
    const total = arrs.reduce((s, x) => s + x.length, 0)
    const merged = new Float32Array(total)
    let o = 0
    for (const x of arrs) {
      merged.set(x, o)
      o += x.length
    }
    out.setAttribute(nm, new THREE.BufferAttribute(merged, parts[0].getAttribute(nm).itemSize))
  }
  const idx: number[] = []
  let base = 0
  for (const p of parts) {
    const ix = p.index!
    for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i))
    base += p.getAttribute('position').count
  }
  out.setIndex(idx)
  parts.forEach((p) => p.dispose())
  return out
}

/**
 * Traditional golden lantern hanging from a dark iron crook post.
 * parts: 0 iron, 1 gold frame, 2 glass, 3 flame. The lantern (aSwing = 1) is stored relative
 * to the hook (GOLD_HOOK) and swings in the wind.
 */
export function makeGoldenLanternPost(): THREE.BufferGeometry {
  const plinth = new THREE.CylinderGeometry(0.13, 0.17, 0.32, 10)
  plinth.translate(0, 0.16, 0)
  const ring = new THREE.CylinderGeometry(0.085, 0.085, 0.08, 10)
  ring.translate(0, 0.36, 0)
  const pole = new THREE.CylinderGeometry(0.045, 0.06, 2.75, 8)
  pole.translate(0, 0.32 + 1.375, 0)
  const collar = new THREE.CylinderGeometry(0.07, 0.07, 0.06, 10)
  collar.translate(0, 2.9, 0)
  const finial = new THREE.SphereGeometry(0.06, 10, 8)
  finial.translate(0, 3.12, 0)
  const arm = new THREE.TorusGeometry(0.31, 0.026, 6, 14, Math.PI)
  arm.translate(0.31, 3.05, 0)
  const scroll = new THREE.TorusGeometry(0.1, 0.016, 5, 10, Math.PI * 1.5)
  scroll.translate(0.2, 2.86, 0)
  const fixed = withSwing(mergeParts([
    { geo: plinth, part: 0 }, { geo: ring, part: 0 }, { geo: pole, part: 0 }, { geo: collar, part: 0 },
    { geo: finial, part: 0 }, { geo: arm, part: 0 }, { geo: scroll, part: 0 },
  ]), 0)

  const chain = new THREE.CylinderGeometry(0.009, 0.009, 0.12, 5)
  chain.translate(0, -0.06, 0)
  const loop = new THREE.TorusGeometry(0.03, 0.008, 5, 10)
  loop.translate(0, -0.12, 0)
  const roof = new THREE.ConeGeometry(0.21, 0.15, 6)
  roof.translate(0, -0.21, 0)
  const roofRim = new THREE.CylinderGeometry(0.2, 0.2, 0.025, 6)
  roofRim.translate(0, -0.29, 0)
  const glass = new THREE.CylinderGeometry(0.15, 0.125, 0.32, 6, 1, true)
  glass.translate(0, -0.45, 0)
  const base = new THREE.CylinderGeometry(0.15, 0.16, 0.05, 6)
  base.translate(0, -0.635, 0)
  const tip = new THREE.ConeGeometry(0.05, 0.09, 6)
  tip.rotateX(Math.PI)
  tip.translate(0, -0.7, 0)
  const bars: { geo: THREE.BufferGeometry; part: number }[] = []
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2
    const bar = new THREE.CylinderGeometry(0.01, 0.01, 0.34, 4)
    bar.rotateZ(Math.atan2(0.025, 0.32))
    bar.translate(0.1375, -0.45, 0)
    bar.rotateY(-ang)
    bars.push({ geo: bar, part: 1 })
  }
  const flame = new THREE.SphereGeometry(0.045, 10, 8)
  flame.scale(1, 1.7, 1)
  flame.translate(0, -0.44, 0)
  const candle = new THREE.CylinderGeometry(0.03, 0.03, 0.1, 8)
  candle.translate(0, -0.56, 0)
  const swing = withSwing(mergeParts([
    { geo: chain, part: 0 }, { geo: loop, part: 0 }, { geo: roof, part: 1 }, { geo: roofRim, part: 1 },
    { geo: glass, part: 2 }, { geo: base, part: 1 }, { geo: tip, part: 1 }, ...bars,
    { geo: flame, part: 3 }, { geo: candle, part: 4 },
  ]), 1)
  return mergeSwing(fixed, swing)
}

/** Minimalist street lamp: a slim pole, a flat head and a glowing diffuser underneath (part 2). */
export function makeStreetLamp(): THREE.BufferGeometry {
  const foot = new THREE.CylinderGeometry(0.09, 0.11, 0.25, 10)
  foot.translate(0, 0.125, 0)
  const pole = new THREE.CylinderGeometry(0.038, 0.055, 4.55, 10)
  pole.translate(0, 0.25 + 2.275, 0)
  const bend = new THREE.TorusGeometry(0.14, 0.036, 6, 10, Math.PI / 2)
  bend.rotateZ(Math.PI / 2)
  bend.translate(0.14, 4.8, 0)
  const arm = new THREE.BoxGeometry(0.5, 0.06, 0.06)
  arm.translate(0.39, 4.94, 0)
  const head = new THREE.BoxGeometry(0.56, 0.08, 0.24)
  head.translate(0.74, 4.9, 0)
  const diffuser = new THREE.BoxGeometry(0.46, 0.02, 0.17)
  diffuser.translate(0.74, 4.85, 0)
  return withSwing(mergeParts([
    { geo: foot, part: 0 }, { geo: pole, part: 0 }, { geo: bend, part: 0 }, { geo: arm, part: 0 },
    { geo: head, part: 0 }, { geo: diffuser, part: 2 },
  ]), 0)
}

/**
 * Small brass lantern that hangs from a tree branch on a thin string. The string (part 5)
 * has y from 0 to -1 and is stretched on the GPU; the lantern hangs below it (top at y = 0).
 * parts: 1 brass, 2 glass, 3 flame, 5 string.
 */
export function makeBranchLantern(): THREE.BufferGeometry {
  const str = new THREE.CylinderGeometry(0.006, 0.006, 1, 4, 1, true)
  str.translate(0, -0.5, 0)
  const ringG = new THREE.TorusGeometry(0.022, 0.006, 4, 8)
  ringG.translate(0, -0.02, 0)
  const cap = new THREE.SphereGeometry(0.085, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2)
  cap.translate(0, -0.1, 0)
  const prof = [[0.075, 0], [0.12, -0.05], [0.135, -0.13], [0.115, -0.21], [0.07, -0.27], [0.03, -0.3]].map(([r, y]) => new THREE.Vector2(r, y))
  const glass = new THREE.LatheGeometry(prof, 14)
  glass.translate(0, -0.1, 0)
  const bottom = new THREE.ConeGeometry(0.035, 0.07, 8)
  bottom.rotateX(Math.PI)
  bottom.translate(0, -0.43, 0)
  const flame = new THREE.SphereGeometry(0.04, 8, 6)
  flame.scale(1, 1.5, 1)
  flame.translate(0, -0.25, 0)
  const bands: { geo: THREE.BufferGeometry; part: number }[] = []
  for (let i = 0; i < 4; i++) {
    const band = new THREE.TorusGeometry(0.13, 0.006, 4, 16, Math.PI)
    band.rotateZ(Math.PI / 2)
    band.scale(1, 1.15, 1)
    band.translate(0, -0.235, 0)
    band.rotateY((i / 4) * Math.PI)
    bands.push({ geo: band, part: 1 })
  }
  return mergeParts([
    { geo: str, part: 5 }, { geo: ringG, part: 1 }, { geo: cap, part: 1 }, { geo: glass, part: 2 },
    { geo: bottom, part: 1 }, { geo: flame, part: 3 }, ...bands,
  ])
}

/** Ground grid: rings around the camera that get wider with distance (endless snow plain). */
export function makeGroundGrid(): THREE.BufferGeometry {
  const radii: number[] = [0]
  let r = 0
  while (r < 3200) {
    const step = r < 8 ? 0.45 : r * 0.05
    r += step
    radii.push(r)
  }
  const SEG = 200
  const pos: number[] = []
  for (const rad of radii) {
    for (let s = 0; s <= SEG; s++) {
      const a = (s / SEG) * Math.PI * 2
      pos.push(Math.cos(a) * rad, 0, Math.sin(a) * rad)
    }
  }
  const idx: number[] = []
  for (let i = 0; i < radii.length - 1; i++) {
    for (let s = 0; s < SEG; s++) {
      const a = i * (SEG + 1) + s
      const b = a + SEG + 1
      idx.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  return g
}
