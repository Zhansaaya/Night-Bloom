import * as THREE from 'three'
import { mergeParts } from '../lanterns/geometry'

/**
 * Parts used by the hall shaders:
 * 0 = brass, 1 = crystal, 2 = wax candle sleeve, 3 = glowing bulb / flame / glass, 4 = dark socket,
 * 5 = filament, 6 = glass stem, 7 = cord
 */

export type ChandelierKind = 0 | 1 | 2

export interface ChandelierModel {
  geo: THREE.BufferGeometry
  candles: THREE.Vector3[] // local positions of the candle bulbs (for glow sprites)
  top: number // where the chain starts
  lightY: number // height of the ring of candles (light centre)
  radius: number
}

function tubeAlong(points: THREE.Vector3[], r: number, segs = 18, radial = 5) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), segs, r, radial, false)
}

/** Victorian brass chandelier: baluster column, curved arms with candles, hanging crystal drops. */
export function makeChandelier(kind: ChandelierKind): ChandelierModel {
  const conf = [
    { arms: 6, R: 0.85, tiers: 1 },
    { arms: 8, R: 1.15, tiers: 2 },
    { arms: 10, R: 1.45, tiers: 2 },
  ][kind]
  const parts: { geo: THREE.BufferGeometry; part: number }[] = []
  const candles: THREE.Vector3[] = []

  // central baluster column
  const prof = [
    [0.0, -0.62], [0.035, -0.58], [0.05, -0.45], [0.03, -0.36], [0.12, -0.25], [0.24, -0.08], [0.2, 0.0],
    [0.07, 0.06], [0.05, 0.2], [0.11, 0.38], [0.13, 0.48], [0.06, 0.6], [0.04, 0.78], [0.08, 0.9], [0.05, 0.98], [0.02, 1.02],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  parts.push({ geo: new THREE.LatheGeometry(prof, 16), part: 0 })

  const addTier = (n: number, R: number, y0: number, rot: number) => {
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a))
      const p = (r: number, y: number) => dir.clone().multiplyScalar(r).setY(y0 + y)
      // S-curved arm: out and down, then up to the candle cup
      parts.push({ geo: tubeAlong([p(0.12, 0.02), p(R * 0.45, -0.12), p(R * 0.85, -0.05), p(R, 0.12)], 0.022), part: 0 })
      // decorative curl under the arm
      parts.push({ geo: tubeAlong([p(R * 0.45, -0.12), p(R * 0.55, -0.25), p(R * 0.42, -0.3), p(R * 0.38, -0.22)], 0.012, 10, 4), part: 0 })
      const cupPos = p(R, 0.13)
      const cup = new THREE.CylinderGeometry(0.075, 0.045, 0.035, 12)
      cup.translate(cupPos.x, cupPos.y, cupPos.z)
      parts.push({ geo: cup, part: 0 })
      const sleeve = new THREE.CylinderGeometry(0.024, 0.026, 0.16, 8)
      sleeve.translate(cupPos.x, cupPos.y + 0.095, cupPos.z)
      parts.push({ geo: sleeve, part: 2 })
      // flame-shaped candle bulb
      const flame = new THREE.LatheGeometry(
        [[0.0, 0.0], [0.022, 0.012], [0.03, 0.04], [0.022, 0.075], [0.0, 0.11]].map(([r, y]) => new THREE.Vector2(r, y)),
        8,
      )
      flame.translate(cupPos.x, cupPos.y + 0.175, cupPos.z)
      parts.push({ geo: flame, part: 3 })
      candles.push(new THREE.Vector3(cupPos.x, cupPos.y + 0.23, cupPos.z))
      // crystal drops under each cup
      for (const k of [0, 1]) {
        const c = new THREE.OctahedronGeometry(0.03, 0)
        c.scale(1, 1.9, 1)
        const off = dir.clone().multiplyScalar(k === 0 ? 0 : -0.25)
        c.translate(cupPos.x + off.x, cupPos.y - 0.1 - k * 0.12, cupPos.z + off.z)
        parts.push({ geo: c, part: 1 })
      }
    }
  }
  addTier(conf.arms, conf.R, 0, 0)
  if (conf.tiers > 1) addTier(Math.round(conf.arms * 0.6), conf.R * 0.55, 0.42, 0.3)

  // ring of crystals around the bowl and a crystal swag between the arms
  const ringN = conf.arms * 3
  for (let i = 0; i < ringN; i++) {
    const a = (i / ringN) * Math.PI * 2
    const c = new THREE.OctahedronGeometry(0.026, 0)
    c.scale(1, 1.8, 1)
    c.translate(Math.cos(a) * 0.26, -0.16, Math.sin(a) * 0.26)
    parts.push({ geo: c, part: 1 })
    const sw = new THREE.OctahedronGeometry(0.018, 0)
    const sag = Math.sin(((i % 3) / 3) * Math.PI) * 0.12
    sw.translate(Math.cos(a) * conf.R * 0.75, -0.08 - sag, Math.sin(a) * conf.R * 0.75)
    parts.push({ geo: sw, part: 1 })
  }
  // big final drop
  const drop = new THREE.OctahedronGeometry(0.06, 0)
  drop.scale(1, 2, 1)
  drop.translate(0, -0.75, 0)
  parts.push({ geo: drop, part: 1 })

  return { geo: mergeParts(parts), candles, top: 1.02, lightY: 0.3, radius: conf.R }
}

/** Old-fashioned C9 Christmas bulb hanging tip-down from a dark socket (local origin = socket top). */
export function makeRetroBulb(): THREE.BufferGeometry {
  const socket = new THREE.CylinderGeometry(0.03, 0.026, 0.07, 10)
  socket.translate(0, -0.035, 0)
  const glass = new THREE.LatheGeometry(
    [[0.0, -0.2], [0.012, -0.19], [0.03, -0.155], [0.043, -0.11], [0.04, -0.08], [0.026, -0.07]].map(([r, y]) => new THREE.Vector2(r, y)),
    12,
  )
  return mergeParts([
    { geo: socket, part: 4 },
    { geo: glass, part: 3 },
  ])
}

/** Festoon bulb: black socket and a clear round glass bulb (local origin = top of the socket). */
export function makeFestoonBulb(): THREE.BufferGeometry {
  const socket = new THREE.CylinderGeometry(0.03, 0.032, 0.085, 12)
  socket.translate(0, -0.0425, 0)
  const ring = new THREE.CylinderGeometry(0.034, 0.034, 0.012, 12)
  ring.translate(0, -0.075, 0)
  const glass = new THREE.SphereGeometry(0.052, 14, 10)
  glass.translate(0, -0.135, 0)
  return mergeParts([
    { geo: socket, part: 4 },
    { geo: ring, part: 4 },
    { geo: glass, part: 3 },
  ])
}

/** Tiny warm fairy light on a golden wire (local origin = wire). */
export function makeFairyBulb(): THREE.BufferGeometry {
  const socket = new THREE.CylinderGeometry(0.009, 0.011, 0.025, 8)
  socket.translate(0, -0.0125, 0)
  const glass = new THREE.SphereGeometry(0.022, 8, 6)
  glass.translate(0, -0.042, 0)
  return mergeParts([
    { geo: socket, part: 4 },
    { geo: glass, part: 3 },
  ])
}

export type EdisonShape = 0 | 1 | 2

/**
 * Vintage Edison filament bulb on a ribbed brass socket.
 * Parts: 0 brass socket, 3 clear glass, 5 glowing filament, 6 glass stem, 7 cord stub.
 * Shapes: 0 = slim teardrop with a "squirrel cage" filament, 1 = round bulb with a spiral filament,
 * 2 = large pear bulb with a tip and a tall cage filament. Local origin = top of the socket.
 */
export function makeEdison(shape: EdisonShape): { geo: THREE.BufferGeometry; center: number } {
  const parts: { geo: THREE.BufferGeometry; part: number }[] = []
  // ribbed brass socket
  const sp: [number, number][] = [[0.0, 0.0], [0.03, 0.0], [0.036, -0.012], [0.036, -0.03]]
  for (let k = 0; k < 8; k++) {
    const y = -0.035 - k * 0.012
    sp.push([0.04, y], [0.033, y - 0.006])
  }
  sp.push([0.04, -0.135], [0.043, -0.14], [0.043, -0.16], [0.036, -0.165], [0.02, -0.168])
  parts.push({ geo: new THREE.LatheGeometry(sp.map(([r, y]) => new THREE.Vector2(r, y)), 18), part: 0 })
  const stub = new THREE.CylinderGeometry(0.011, 0.014, 0.05, 8)
  stub.translate(0, 0.025, 0)
  parts.push({ geo: stub, part: 7 })

  const top = -0.165
  const prof = [
    [[0.02, 0], [0.026, -0.02], [0.04, -0.06], [0.05, -0.12], [0.049, -0.18], [0.037, -0.24], [0.016, -0.285], [0.005, -0.3], [0.0, -0.305]],
    [[0.022, 0], [0.03, -0.025], [0.058, -0.08], [0.073, -0.14], [0.07, -0.2], [0.052, -0.245], [0.022, -0.27], [0.0, -0.275]],
    [[0.024, 0], [0.036, -0.03], [0.078, -0.1], [0.098, -0.17], [0.094, -0.24], [0.07, -0.3], [0.032, -0.335], [0.012, -0.348], [0.005, -0.362], [0.0, -0.368]],
  ][shape]
  const glass = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, top + y)), 22)
  parts.push({ geo: glass, part: 3 })
  const depth = prof[prof.length - 1][1]
  const center = top + depth * 0.5

  // glass stem holding the filament
  const stem = new THREE.CylinderGeometry(0.004, 0.006, 0.07, 6)
  stem.translate(0, top - 0.035, 0)
  parts.push({ geo: stem, part: 6 })

  const wire = (pts: THREE.Vector3[], closed = false) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), Math.max(8, pts.length * 4), 0.0017, 4, closed)
  const yA = top - 0.07
  if (shape === 1) {
    // spiral filament
    const pts: THREE.Vector3[] = []
    const turns = 3.5
    for (let k = 0; k <= 70; k++) {
      const u = k / 70
      const a = u * turns * Math.PI * 2
      const r = 0.012 + 0.018 * Math.sin(Math.PI * u)
      pts.push(new THREE.Vector3(Math.cos(a) * r, yA - 0.005 - u * 0.075, Math.sin(a) * r))
    }
    parts.push({ geo: wire(pts), part: 5 })
    parts.push({ geo: wire([new THREE.Vector3(0, yA, 0), new THREE.Vector3(0.006, yA - 0.04, 0), new THREE.Vector3(0.012, yA - 0.08, 0)]), part: 5 })
  } else {
    // "squirrel cage": vertical zig-zag wires around the stem
    const n = shape === 0 ? 7 : 9
    const R = shape === 0 ? 0.017 : 0.026
    const len = shape === 0 ? 0.11 : 0.15
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2
      const pts: THREE.Vector3[] = []
      for (let q = 0; q <= 6; q++) {
        const u = q / 6
        const rr = R + (q % 2 === 0 ? 0 : 0.003)
        pts.push(new THREE.Vector3(Math.cos(a) * rr, yA - u * len, Math.sin(a) * rr))
      }
      parts.push({ geo: wire(pts), part: 5 })
    }
    if (shape === 2) {
      const ring: THREE.Vector3[] = []
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2
        ring.push(new THREE.Vector3(Math.cos(a) * R, yA - len * 0.5, Math.sin(a) * R))
      }
      parts.push({ geo: wire(ring, true), part: 5 })
    }
  }
  return { geo: mergeParts(parts), center }
}

/** Soft cone of light under a chandelier (open cylinder, faded in the shader). */
export function makeLightCone(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.5, 3.2, 7, 28, 1, true)
  g.translate(0, -3.5, 0)
  return g
}
