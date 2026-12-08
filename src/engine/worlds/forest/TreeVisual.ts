import * as THREE from 'three'
import type { SharedUniforms } from '../../shaders/common'
import { mulberry32 } from '../World'
import { growTree, buildBarkSteps, makeBarkMaterial, type TreeSpec, type TreeData } from './Tree'
import { SpriteSystem, SHAPE, attrs } from './Sprites'
import type { Species, C3, ParticleKind } from './Species'
import { STATIC_BODY, SPARKLE_BODY, HALO_BODY, POLLEN_BODY, FLOWER_FALL_BODY, PETAL_BODY, ORB_BODY, DUST_BODY } from './Bodies'

export interface TreeVisualOptions {
  spec: TreeSpec
  species: Species
  foliage: number
  sparkles: number
  particles: number
  pollenClusters?: boolean
  fade?: [number, number]
  leafScale?: number
}

const PARTICLE: Record<ParticleKind, { shape: number; body: string }> = {
  pollen: { shape: SHAPE.sparkle, body: POLLEN_BODY },
  flowerFall: { shape: SHAPE.flower, body: FLOWER_FALL_BODY },
  leafFall: { shape: SHAPE.leaf, body: FLOWER_FALL_BODY },
  petal: { shape: SHAPE.petal, body: PETAL_BODY },
  orb: { shape: SHAPE.orb, body: ORB_BODY },
  dust: { shape: SHAPE.sparkle, body: DUST_BODY },
}

/**
 * One complete magical tree: bark, glowing crown, twinkling points, its own stream of
 * falling particles and a soft halo. Detail drops automatically with distance (LOD).
 */
export class TreeVisual {
  readonly objects: THREE.Object3D[] = []
  tree!: TreeData
  readonly species: Species
  private bark!: THREE.Mesh
  private depthEnds: number[] = []
  private foliage!: SpriteSystem
  private sparkle?: SpriteSystem
  private particles?: SpriteSystem
  private halo!: SpriteSystem
  private lastLod = -1

  constructor(private shared: SharedUniforms, private o: TreeVisualOptions) {
    this.species = o.species
  }

  /** Build everything at once. */
  build(): this {
    const it = this.steps()
    while (!it.next().done) {
      /* run all steps */
    }
    return this
  }

  /**
   * Build in small steps (each a few milliseconds) so the endless forest can grow
   * new trees between frames without any stutter.
   */
  *steps(): Generator<void, void, void> {
    const shared = this.shared
    const o = this.o
    const sp = o.species
    const rnd = mulberry32(o.spec.seed + 17)
    const r = (a: number, b: number) => a + (b - a) * rnd()
    const tree = growTree(o.spec)
    this.tree = tree
    yield
    const scale = THREE.MathUtils.clamp(o.spec.trunkHeight / 7, 0.8, 2.6)
    const spread = 0.5 * Math.sqrt(scale)
    const leafScale = (o.leafScale ?? 1) * Math.sqrt(scale)
    const c = tree.crownCenter
    const R = Math.max(1, tree.crownRadius)
    const fade = o.fade ?? [1e5, 2e5]

    const colorAt = (y: number): C3 => {
      const t = THREE.MathUtils.clamp((y - (c.y - R * 0.8)) / (R * 1.6), 0, 1)
      if (sp.accent && rnd() < 0.15) return sp.accent
      const j = 0.9 + 0.2 * rnd()
      return [
        THREE.MathUtils.lerp(sp.low[0], sp.high[0], t) * j,
        THREE.MathUtils.lerp(sp.low[1], sp.high[1], t) * j,
        THREE.MathUtils.lerp(sp.low[2], sp.high[2], t) * j,
      ]
    }
    const spot = () => tree.spots[Math.floor(rnd() * tree.spots.length)]

    // bark
    const geo: THREE.BufferGeometry = yield* buildBarkSteps(tree)
    this.depthEnds = geo.userData.depthEnds as number[]
    this.bark = new THREE.Mesh(
      geo,
      makeBarkMaterial(shared, {
        light: c.clone(),
        lightColor: new THREE.Color(...sp.light),
        range: 4 + R * 0.6,
        veinColor: new THREE.Color(...sp.veinColor),
        vein: sp.vein,
        baseY: o.spec.origin.y,
        fade,
      }),
    )
    this.bark.frustumCulled = false
    this.objects.push(this.bark)
    yield

    // crown: leaves / flowers / blossoms with a colour gradient from bottom to top
    const N = Math.max(1, Math.min(o.foliage, tree.spots.length * sp.leafDensity))
    const a = attrs(N)
    for (let i = 0; i < N; i++) {
      const s = spot()
      const y = s.pos.y + r(-0.35, 0.55) * spread
      a.A.set([s.pos.x + r(-1, 1) * spread, y, s.pos.z + r(-1, 1) * spread], i * 3)
      a.B.set([r(sp.leafSize[0], sp.leafSize[1]) * leafScale, rnd() * 6.28, rnd(), r(sp.leafAlpha[0], sp.leafAlpha[1])], i * 4)
      a.color.set(colorAt(y), i * 3)
      if (i === N >> 1) yield
    }
    this.foliage = new SpriteSystem(shared, a, sp.foliage, STATIC_BODY, c.y)
    this.foliage.setFade(...fade)
    this.objects.push(this.foliage.mesh)
    yield

    if (sp.sparkles && o.sparkles > 0) {
      const D = o.sparkles
      const d = attrs(D)
      for (let i = 0; i < D; i++) {
        const s = spot()
        const y = s.pos.y + r(-0.6, 0.7) * spread * 1.4
        d.A.set([s.pos.x + r(-1.4, 1.4) * spread, y, s.pos.z + r(-1.4, 1.4) * spread], i * 3)
        d.B.set([r(0.07, 0.13) * leafScale, 0, rnd(), r(0.6, 1.3)], i * 4)
        d.color.set(colorAt(y), i * 3)
      }
      this.sparkle = new SpriteSystem(shared, d, SHAPE.sparkle, SPARKLE_BODY, c.y)
      this.sparkle.setFade(...fade)
      this.objects.push(this.sparkle.mesh)
    }

    // the tree's own stream of falling particles
    if (o.particles > 0) {
      const P = o.particles
      const p = attrs(P)
      const kind = sp.particle
      const clusterSize = 30
      const clusters = o.pollenClusters ? Math.floor(P * 0.13 / clusterSize) : 0
      for (let i = 0; i < P; i++) {
        const inCluster = kind === 'pollen' && i < clusters * clusterSize
        const rr = inCluster ? mulberry32(o.spec.seed + 900 + Math.floor(i / clusterSize)) : rnd
        const s = tree.spots[Math.floor(rr() * tree.spots.length)]
        const phase = rr()
        p.A.set([s.pos.x + r(-0.4, 0.4) * spread, s.pos.y + r(-0.3, 0.3), s.pos.z + r(-0.4, 0.4) * spread], i * 3)
        const sign = () => (rnd() < 0.5 ? -1 : 1)
        if (kind === 'pollen') {
          p.B.set([phase, inCluster ? 24 + rr() * 6 : r(14, 26), r(0.22, 0.5), r(0.15, 0.55)], i * 4)
          const dir = new THREE.Vector3(rnd() - 0.5, rnd() - 0.6, rnd() - 0.5).normalize()
          p.C.set([dir.x, dir.y, dir.z, inCluster ? 1 : 0], i * 4)
        } else if (kind === 'flowerFall' || kind === 'leafFall') {
          p.B.set([phase, r(14, 26), r(0.3, 0.75), r(0.2, 1.5)], i * 4)
          p.C.set([r(0.35, 1.3) * sign(), r(0.3, 1.2) * sign(), r(0.8, 2.6), kind === 'leafFall' ? r(0.1, 0.17) : r(0.15, 0.25)], i * 4)
        } else if (kind === 'petal') {
          p.B.set([phase, r(18, 34), r(0.22, 0.5), r(0.5, 1.6)], i * 4)
          p.C.set([r(0.4, 1.3), r(0.4, 1.6) * sign(), r(1.0, 3.0), r(0.06, 0.1)], i * 4)
        } else if (kind === 'orb') {
          p.B.set([phase, r(16, 28), r(0.15, 0.4), r(0.2, 0.8)], i * 4)
        } else {
          p.B.set([phase, r(12, 22), r(0.1, 0.3), r(0.3, 0.9)], i * 4)
        }
        p.color.set(colorAt(s.pos.y + r(-1, 1)), i * 3)
      }
      const pk = PARTICLE[kind]
      this.particles = new SpriteSystem(shared, p, pk.shape, pk.body, c.y)
      this.particles.setFade(...fade)
      this.objects.push(this.particles.mesh)
      yield
    }

    // soft light around the crown
    const H = 4
    const h = attrs(H)
    const offs = [[0, 0, 0], [0.3, 0.2, 0.1], [-0.3, -0.1, -0.2], [0, -0.35, 0.2]]
    const hc: C3 = [sp.light[0], sp.light[1] * 0.9, sp.light[2] * 0.9]
    for (let i = 0; i < H; i++) {
      h.A.set([c.x + offs[i][0] * R, c.y + offs[i][1] * R, c.z + offs[i][2] * R], i * 3)
      h.B.set([R * (i === 0 ? 1.25 : 0.85), 0, i * 0.3, sp.halo * (i === 0 ? 1 : 0.6)], i * 4)
      h.color.set(hc, i * 3)
    }
    this.halo = new SpriteSystem(shared, h, SHAPE.halo, HALO_BODY, 0)
    this.halo.mesh.renderOrder = 1
    this.halo.setFade(...fade)
    this.objects.push(this.halo.mesh)
  }

  get center() {
    return this.tree.crownCenter
  }

  get ready() {
    return !!this.halo
  }

  /** Level of detail: fewer leaves, thin twigs and particles on far away trees. */
  setLod(dist: number, density: number) {
    const level = dist < 50 ? 0 : dist < 95 ? 1 : 2
    const key = level * 1000 + Math.round(density * 100)
    if (key === this.lastLod) return
    this.lastLod = key
    const fol = [1, 0.45, 0.22][level]
    const k = (0.5 + 0.5 * density) * fol
    this.foliage.setDensity(k)
    this.foliage.alphaMul = Math.min(2.2, 1 / Math.sqrt(fol))
    if (this.sparkle) {
      this.sparkle.setDensity(k)
      this.sparkle.alphaMul = Math.min(2.2, 1 / Math.sqrt(fol))
    }
    if (this.particles) this.particles.setDensity([1, 0.3, 0][level] * (0.25 + 0.75 * density))
    const ends = this.depthEnds
    this.bark.geometry.setDrawRange(0, level === 0 ? Infinity : level === 1 ? ends[3] : ends[2])
  }

  dispose() {
    for (const o of this.objects) {
      const m = o as THREE.Mesh
      m.geometry.dispose()
      ;(m.material as THREE.Material).dispose()
      m.removeFromParent()
    }
  }
}
