import * as THREE from 'three'

/** Merge several indexed geometries into one, tagging every vertex with a part id (aPart). */
export function mergeParts(parts: { geo: THREE.BufferGeometry; part: number }[]): THREE.BufferGeometry {
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const pid: number[] = []
  const idx: number[] = []
  for (const { geo, part } of parts) {
    const g = geo.index ? geo : geo
    const p = g.getAttribute('position')
    const n = g.getAttribute('normal')
    const u = g.getAttribute('uv')
    const base = pos.length / 3
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i))
      // the pointed tip of a lathe (radius 0) has no valid normal: a zero or NaN normal turns into
      // NaN pixels that the bloom spreads into white discs, so replace it with the axis direction
      let nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i)
      const len = Math.hypot(nx, ny, nz)
      if (!(len > 1e-6)) {
        nx = 0
        ny = p.getY(i) >= 0 ? 1 : -1
        nz = 0
      } else {
        nx /= len
        ny /= len
        nz /= len
      }
      nor.push(nx, ny, nz)
      uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0)
      pid.push(part)
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i))
    else for (let i = 0; i < p.count; i++) idx.push(base + i)
    geo.dispose()
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  out.setAttribute('aPart', new THREE.Float32BufferAttribute(pid, 1))
  out.setIndex(idx)
  return out
}

export type HangShape = 'round' | 'oval' | 'tall'

/**
 * Traditional Chinese hanging lantern: paper body on bamboo ribs (part 0), gold rims and
 * hook (part 1), a gold knot and a long silk tassel (part 2).
 * The lantern centre is at the origin; returns the y of the top hook too.
 */
export function makeHangingLantern(shape: HangShape): { geo: THREE.BufferGeometry; top: number; bottom: number } {
  const dims = { round: { H: 0.95, R: 0.52, open: 0.42 }, oval: { H: 1.3, R: 0.48, open: 0.4 }, tall: { H: 1.45, R: 0.4, open: 0.62 } }[shape]
  const { H, R } = dims
  const rOpen = R * dims.open
  const pts: THREE.Vector2[] = []
  const N = 20
  for (let i = 0; i <= N; i++) {
    const t = i / N
    let r: number
    if (shape === 'tall') r = R * (0.84 + 0.16 * Math.pow(Math.sin(Math.PI * t), 0.5))
    else r = Math.max(rOpen, R * Math.pow(Math.sin(Math.PI * (0.06 + 0.88 * t)), 0.62))
    if (i === 0 || i === N) r = rOpen
    pts.push(new THREE.Vector2(r, t * H - H / 2))
  }
  const body = new THREE.LatheGeometry(pts, 36)
  const capH = 0.07 * H
  const capTop = new THREE.CylinderGeometry(rOpen * 1.12, rOpen * 1.05, capH, 28, 1)
  capTop.translate(0, H / 2 + capH / 2 - 0.01, 0)
  const capBot = new THREE.CylinderGeometry(rOpen * 1.05, rOpen * 1.12, capH, 28, 1)
  capBot.translate(0, -H / 2 - capH / 2 + 0.01, 0)
  const ringTop = new THREE.TorusGeometry(rOpen * 1.13, 0.012, 6, 28)
  ringTop.rotateX(Math.PI / 2)
  ringTop.translate(0, H / 2 + capH - 0.01, 0)
  const hook = new THREE.CylinderGeometry(0.025, 0.035, 0.12, 8)
  hook.translate(0, H / 2 + capH + 0.05, 0)
  const top = H / 2 + capH + 0.11

  const knot = new THREE.SphereGeometry(0.055, 10, 8)
  knot.translate(0, -H / 2 - capH - 0.06, 0)
  const tasselLen = shape === 'tall' ? 0.75 : 0.6
  const tassel = new THREE.CylinderGeometry(0.03, 0.1, tasselLen, 22, 5, true)
  tassel.translate(0, -H / 2 - capH - 0.1 - tasselLen / 2, 0)
  // uv.y of the tassel: 1 at the top, 0 at the tip (CylinderGeometry default)
  const bottom = -H / 2 - capH - 0.1 - tasselLen

  const geo = mergeParts([
    { geo: body, part: 0 },
    { geo: capTop, part: 1 },
    { geo: capBot, part: 1 },
    { geo: ringTop, part: 1 },
    { geo: hook, part: 1 },
    { geo: knot, part: 1 },
    { geo: tassel, part: 2 },
  ])
  return { geo, top, bottom }
}

/**
 * Paper sky lantern: tapered paper shell open at the bottom (part 0), a thin wire ring
 * and cross wires (part 1) and the burning fuel cell (part 3). Bottom at y = 0.
 */
export function makeSkyLantern(): THREE.BufferGeometry {
  const prof = [
    [0.25, 0.0], [0.28, 0.15], [0.32, 0.4], [0.35, 0.65], [0.36, 0.82], [0.33, 0.95], [0.24, 1.04], [0.12, 1.08], [0.0, 1.09],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const shell = new THREE.LatheGeometry(prof, 24)
  const ring = new THREE.TorusGeometry(0.25, 0.008, 5, 24)
  ring.rotateX(Math.PI / 2)
  const w1 = new THREE.BoxGeometry(0.5, 0.008, 0.008)
  const w2 = new THREE.BoxGeometry(0.008, 0.008, 0.5)
  const fuel = new THREE.CylinderGeometry(0.05, 0.05, 0.04, 10)
  fuel.translate(0, 0.01, 0)
  return mergeParts([
    { geo: shell, part: 0 },
    { geo: ring, part: 1 },
    { geo: w1, part: 1 },
    { geo: w2, part: 1 },
    { geo: fuel, part: 3 },
  ])
}
