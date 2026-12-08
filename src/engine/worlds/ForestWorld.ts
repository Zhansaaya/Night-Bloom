import * as THREE from 'three'
import { World, mulberry32, type WorldContext } from './World'
import type { TreeSpec } from './forest/Tree'
import { SpriteSystem, SHAPE, attrs } from './forest/Sprites'
import { NEAR_PETAL_BODY } from './forest/Bodies'
import { SPECIES_BY_KEY } from './forest/Species'
import { TreeVisual } from './forest/TreeVisual'
import { InfiniteForest } from './forest/InfiniteForest'

/**
 * ENCHANTED FOREST
 * The three original trees (stardust, falling flowers, sakura) stand in the middle of an
 * endless procedural magic forest: tall, wide, many-branched trees in twelve colour
 * families, each with its own stream of falling light. Absolute darkness, no sky, no ground.
 */

type HeroDef = { spec: TreeSpec; species: string; foliage: number; sparkles: number; particles: number; clusters?: boolean }

const HEROES: HeroDef[] = [
  {
    // 1. Stardust tree
    species: 'gold', foliage: 6500, sparkles: 1700, particles: 4600, clusters: true,
    spec: {
      seed: 11, origin: new THREE.Vector3(-30, 0, 0), trunkHeight: 9.5, trunkRadius: 0.95, depth: 5,
      children: [6, 4, 3, 3, 2], spread: 0.8, lengthRatio: 0.76, radiusRatio: 0.55, upBias: 0.1, droop: 0.12,
      bend: 0.2, trunkLean: new THREE.Vector3(0.2, 0, 0.1), childStart: 0.5, roots: 7, foliageFrom: 3,
    },
  },
  {
    // 2. Tree of falling flowers
    species: 'blossom', foliage: 2800, sparkles: 0, particles: 420,
    spec: {
      seed: 23, origin: new THREE.Vector3(0, 0, -12), trunkHeight: 11.5, trunkRadius: 0.6, depth: 5,
      children: [5, 3, 3, 3, 2], spread: 0.85, lengthRatio: 0.78, radiusRatio: 0.5, upBias: 0.12, droop: 1.5,
      bend: 0.16, trunkLean: new THREE.Vector3(-0.5, 0, 0.3), childStart: 0.45, roots: 6, foliageFrom: 2,
    },
  },
  {
    // 3. Sakura
    species: 'sakura', foliage: 9500, sparkles: 0, particles: 4400,
    spec: {
      seed: 37, origin: new THREE.Vector3(31, 0, 1), trunkHeight: 6.2, trunkRadius: 1.05, depth: 6,
      children: [6, 4, 3, 3, 2, 2], spread: 1.1, lengthRatio: 0.8, radiusRatio: 0.55, upBias: 0.0, droop: 0.3,
      bend: 0.24, trunkLean: new THREE.Vector3(0.4, 0, -0.3), childStart: 0.6, roots: 7, foliageFrom: 3,
    },
  },
]

export class ForestWorld extends World {
  readonly id = 'forest' as const
  bloom = { strength: 1.15, radius: 0.55, threshold: 0.24 }
  start = {
    pos: new THREE.Vector3(0, 8, 46),
    yaw: 0,
    pitch: -0.02,
    introOffset: new THREE.Vector3(0, 4, 30),
  }
  bounds = { minY: -25, maxY: 90 }
  autopilot = { speed: 2.4, climb: 0, altitude: { base: 8, amp: 3.5, period: 80 }, wander: 0.75, pitch: -0.03 }
  moveSpeed = 5

  private heroes: TreeVisual[] = []
  private forest: InfiniteForest
  private near: SpriteSystem
  private nearU = { value: 0 }
  private density: number

  constructor(ctx: WorldContext) {
    super(ctx)
    this.density = ctx.density

    for (const h of HEROES) {
      const tv = new TreeVisual(this.shared, {
        spec: h.spec,
        species: SPECIES_BY_KEY[h.species],
        foliage: h.foliage,
        sparkles: h.sparkles,
        particles: h.particles,
        pollenClusters: h.clusters,
      }).build()
      tv.objects.forEach((o) => this.scene.add(o))
      this.heroes.push(tv)
    }

    // the procedural forest keeps clear of the three original trees and of the first view on them
    const heroXZ = HEROES.map((h) => h.spec.origin)
    this.forest = new InfiniteForest(this.shared, this.scene, (x, z) => {
      for (const o of heroXZ) if (Math.hypot(x - o.x, z - o.z) < 24) return true
      return Math.abs(x) < 14 && z > 12 && z < 75
    })
    this.forest.density = ctx.density
    this.forest.prewarm(this.start.pos, 110)

    // petals that fly right past the viewer near any sakura-like tree
    const rnd = mulberry32(4711)
    const r = (a: number, b: number) => a + (b - a) * rnd()
    const cols: [number, number, number][] = [[1.0, 0.5, 0.7], [1.0, 0.82, 0.9], [0.85, 0.55, 0.95], [1.0, 0.62, 0.78]]
    const Q = 320
    const q = attrs(Q)
    for (let i = 0; i < Q; i++) {
      q.A.set([r(-14, 14), r(-14, 14), r(-14, 14)], i * 3)
      q.B.set([rnd(), r(0.25, 0.5), r(0.4, 1.2), r(0.4, 1.0)], i * 4)
      q.C.set([r(0.4, 1.4), r(1.0, 3.0), r(0.05, 0.09), 0], i * 4)
      q.color.set(cols[Math.floor(rnd() * cols.length)], i * 3)
    }
    this.near = new SpriteSystem(this.shared, q, SHAPE.petal, NEAR_PETAL_BODY, 0, { uNear: this.nearU })
    this.scene.add(this.near.mesh)

    this.setDensity(ctx.density)
  }

  setDensity(d: number) {
    this.density = d
    this.forest.density = d
    this.near.setDensity(0.3 + 0.7 * d)
  }

  update(dt: number, time: number, camera: THREE.PerspectiveCamera) {
    super.update(dt, time, camera)
    const cam = camera.position
    // grow new trees ahead (about 4 ms per frame at most)
    this.forest.update(cam, 4)
    let nearest = Infinity
    for (const h of this.heroes) {
      const dist = cam.distanceTo(h.center)
      h.setLod(dist, this.density)
      if (h.species.particle === 'petal') nearest = Math.min(nearest, dist)
    }
    for (const t of this.forest.trees()) {
      if (t.species.particle === 'petal') nearest = Math.min(nearest, cam.distanceTo(t.center))
    }
    this.nearU.value = 1 - THREE.MathUtils.smoothstep(nearest, 16, 38)
  }

  dispose() {
    this.forest.dispose()
    this.heroes.forEach((h) => h.dispose())
    super.dispose()
  }
}
