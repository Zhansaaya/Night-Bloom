import * as THREE from 'three'
import type { SharedUniforms } from '../../shaders/common'
import { mulberry32 } from '../World'
import { TreeVisual } from './TreeVisual'
import { SPECIES, randomSpec } from './Species'

const CELL = 44 // one or two trees per 44 x 44 m cell
const LOAD_R = 185 // cells closer than this are grown
const DROP_R = 235 // cells further than this are removed (hysteresis avoids rebuilding)
export const FOREST_FADE: [number, number] = [120, 172]

function cellHash(cx: number, cz: number) {
  return ((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0) + 12345
}

/**
 * Endless procedural forest. Space is split into cells; every cell always grows the same
 * trees (seeded by its coordinates), so places look the same when you come back.
 * New cells are grown far away where they are still invisible in the darkness,
 * a few milliseconds per frame, so moving never stutters.
 */
export class InfiniteForest {
  private cells = new Map<string, TreeVisual[]>()
  private queue: { cx: number; cz: number; key: string; d: number }[] = []
  private queued = new Set<string>()
  // the cell that is currently being built step by step
  private job: { key: string; trees: TreeVisual[]; it: Generator<void, void, void> } | null = null
  density = 1

  constructor(
    private shared: SharedUniforms,
    private scene: THREE.Scene,
    private avoid: (x: number, z: number) => boolean,
  ) {}

  *trees(): Generator<TreeVisual> {
    for (const list of this.cells.values()) yield* list
  }

  /** Trees of a cell (not built yet). */
  private plan(cx: number, cz: number): TreeVisual[] {
    const rnd = mulberry32(cellHash(cx, cz))
    const two = rnd() < 0.3
    const out: TreeVisual[] = []
    const n = two ? 2 : 1
    for (let k = 0; k < n; k++) {
      // two trees share the cell diagonally so they never grow into each other's trunk
      const qx = two ? (k === 0 ? 0.08 : 0.55) : 0.2
      const qz = two ? (k === 0 ? 0.08 : 0.55) : 0.2
      const w = two ? 0.37 : 0.6
      const x = (cx + qx + w * rnd()) * CELL
      const z = (cz + qz + w * rnd()) * CELL
      const species = SPECIES[Math.floor(rnd() * SPECIES.length)]
      const giant = !two && rnd() < 0.22
      const baseY = (rnd() - 0.6) * 4
      const spec = randomSpec(rnd, species, giant, x, z, baseY)
      if (this.avoid(x, z)) continue
      out.push(new TreeVisual(this.shared, {
        spec,
        species,
        foliage: giant ? 7000 : 4000,
        sparkles: giant ? 1000 : 600,
        particles: giant ? 1400 : 800,
        pollenClusters: species.particle === 'pollen',
        fade: FOREST_FADE,
        leafScale: 1.2,
      }))
    }
    return out
  }

  private show(trees: TreeVisual[]) {
    for (const t of trees) for (const o of t.objects) this.scene.add(o)
  }

  private *buildCell(trees: TreeVisual[]): Generator<void, void, void> {
    for (const t of trees) yield* t.steps()
  }

  /** Grow everything near the camera at once (used while the screen is still black). */
  prewarm(cam: THREE.Vector3, radius: number) {
    this.update(cam, 0)
    this.queue = this.queue.filter((q) => {
      if (q.d > radius) return true
      const trees = this.plan(q.cx, q.cz).map((t) => t.build())
      this.show(trees)
      this.cells.set(q.key, trees)
      this.queued.delete(q.key)
      return false
    })
  }

  update(cam: THREE.Vector3, budgetMs: number) {
    const ccx = Math.floor(cam.x / CELL)
    const ccz = Math.floor(cam.z / CELL)
    const span = Math.ceil(LOAD_R / CELL) + 1
    let added = false
    for (let dx = -span; dx <= span; dx++) {
      for (let dz = -span; dz <= span; dz++) {
        const cx = ccx + dx
        const cz = ccz + dz
        const d = Math.hypot((cx + 0.5) * CELL - cam.x, (cz + 0.5) * CELL - cam.z)
        if (d > LOAD_R) continue
        const key = cx + ',' + cz
        if (this.cells.has(key) || this.queued.has(key) || this.job?.key === key) continue
        this.queue.push({ cx, cz, key, d })
        this.queued.add(key)
        added = true
      }
    }
    // remove far cells
    for (const [key, list] of this.cells) {
      const [cx, cz] = key.split(',').map(Number)
      const d = Math.hypot((cx + 0.5) * CELL - cam.x, (cz + 0.5) * CELL - cam.z)
      if (d > DROP_R) {
        list.forEach((t) => t.dispose())
        this.queued.delete(key)
        this.cells.delete(key)
      }
    }
    if (added || this.queue.length) {
      for (const q of this.queue) q.d = Math.hypot((q.cx + 0.5) * CELL - cam.x, (q.cz + 0.5) * CELL - cam.z)
      this.queue = this.queue.filter((q) => {
        if (q.d > DROP_R) {
          this.queued.delete(q.key)
          return false
        }
        return true
      })
      this.queue.sort((a, b) => a.d - b.d)
    }
    // grow trees step by step within the time budget of this frame
    const t0 = performance.now()
    while (budgetMs > 0 && performance.now() - t0 < budgetMs) {
      if (!this.job) {
        const q = this.queue.shift()
        if (!q) break
        this.queued.delete(q.key)
        const trees = this.plan(q.cx, q.cz)
        this.job = { key: q.key, trees, it: this.buildCell(trees) }
      }
      if (this.job.it.next().done) {
        this.show(this.job.trees)
        this.cells.set(this.job.key, this.job.trees)
        this.job = null
      }
    }
    // level of detail
    for (const list of this.cells.values()) {
      for (const t of list) {
        const c = t.center
        t.setLod(Math.hypot(c.x - cam.x, c.y - cam.y, c.z - cam.z), this.density)
      }
    }
  }

  dispose() {
    if (this.job) {
      this.job.trees.forEach((t) => t.dispose())
      this.job = null
    }
    for (const list of this.cells.values()) list.forEach((t) => t.dispose())
    this.cells.clear()
    this.queue = []
    this.queued.clear()
  }
}
