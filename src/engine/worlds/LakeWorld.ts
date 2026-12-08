import * as THREE from 'three'
import { World, type WorldContext } from './World'
import { Sky } from './Sky'
import { Water } from './Water'
import { Fireflies } from './Fireflies'
import { LotusField } from './Lotus'
import type { QualityProfile } from '../quality'

/**
 * FIREFLY LAKE
 * The moon is the only large light. Water reflects the sky, lotuses and fireflies;
 * the glitter path of the moon is computed from the wave normals.
 */
export class LakeWorld extends World {
  readonly id = 'lake' as const
  bloom = { strength: 1.1, radius: 0.6, threshold: 0.34 }
  start = {
    pos: new THREE.Vector3(0, 1.7, 0),
    yaw: 0,
    pitch: -0.02,
    introOffset: new THREE.Vector3(0, 5, 26),
  }
  bounds = { minY: 0.35, maxY: 45 }
  autopilot = { speed: 1.5, climb: 0, altitude: { base: 1.6, amp: 0.7, period: 80 }, wander: 0.65, pitch: -0.05 }
  moveSpeed = 3

  private sky: Sky
  private water: Water
  private fireflies: Fireflies
  private lotus: LotusField
  private nextRipple = 1
  private nextWake = 0
  private lastCam = new THREE.Vector3()
  private size = new THREE.Vector2(1, 1)

  constructor(ctx: WorldContext) {
    super(ctx)
    const moonDir = new THREE.Vector3(0.12, 0.2, -1).normalize()
    const haze = new THREE.Color(0.0035, 0.0055, 0.011)
    this.sky = new Sky(this.shared, {
      moonDir,
      moonSize: 0.034,
      moonBright: 1.0,
      zenith: new THREE.Color(0.0006, 0.0011, 0.003),
      horizon: new THREE.Color(0.004, 0.0065, 0.014),
      haze,
      nebula: 0.35,
      clouds: 0,
      stars: 3200,
      starBright: 0.8,
      octaves: ctx.quality.octaves,
    })
    this.scene.add(this.sky.group)

    this.water = new Water(this.shared, {
      reflectivity: 0.06,
      distortion: 0.05,
      waveAmp: 1.0,
      glitter: 1.0,
      base: new THREE.Color(0.0008, 0.0014, 0.0024),
      haze,
      fogStart: 40,
      fogEnd: 520,
      moonDir,
      moonColor: new THREE.Color(0.8, 0.86, 1.0),
      gustScale: 0.6,
    })
    this.water.gust = 0.5
    this.scene.add(this.water.mesh)

    this.lotus = new LotusField(
      this.shared,
      {
        moonDir,
        moonLight: new THREE.Color(0.2, 0.23, 0.32),
        skyAmb: new THREE.Color(0.006, 0.008, 0.014),
        haze,
        fogStart: 22,
        fogEnd: 88,
      },
      190,
      150,
    )
    this.scene.add(this.lotus.pads, this.lotus.flowers)

    this.fireflies = new Fireflies(this.shared, 900, 140)
    this.scene.add(this.fireflies.points)

    this.setDensity(ctx.density)
    this.setQuality(ctx.quality)
  }

  setDensity(d: number) {
    this.fireflies.setDensity(d)
    this.lotus.setDensity(d)
    this.sky.setDensity(d)
  }

  setQuality(q: QualityProfile) {
    this.sky.setOctaves(q.octaves)
    this.water.setScale(q.reflectionScale, this.size.x, this.size.y)
  }

  setRenderSize(w: number, h: number) {
    this.size.set(w, h)
    this.water.setScale(this.water.reflectionScale, w, h)
  }

  update(dt: number, time: number, camera: THREE.PerspectiveCamera) {
    super.update(dt, time, camera)
    this.sky.update(dt, camera.position)
    this.water.update(camera.position)

    // drops and small fish: soft rings appear here and there
    this.nextRipple -= dt
    if (this.nextRipple <= 0) {
      this.nextRipple = 1.2 + Math.random() * 2.6
      const fwd = new THREE.Vector3()
      camera.getWorldDirection(fwd)
      const ang = Math.atan2(fwd.x, fwd.z) + (Math.random() - 0.5) * 2.2
      const d = 4 + Math.random() * 30
      const x = camera.position.x + Math.sin(ang) * d
      const z = camera.position.z + Math.cos(ang) * d
      const s = 0.6 + Math.random() * 0.6
      this.water.addRipple(x, z, time, s)
      this.ctx.onRipple?.(x - camera.position.x, z - camera.position.z, s)
    }
    // flying very low leaves a gentle wake
    const speed = this.lastCam.distanceTo(camera.position) / Math.max(dt, 1e-4)
    this.lastCam.copy(camera.position)
    this.nextWake -= dt
    if (camera.position.y < 0.7 && speed > 0.4 && this.nextWake <= 0) {
      this.nextWake = 0.55
      this.water.addRipple(camera.position.x, camera.position.z, time, 0.5)
    }
  }

  beforeRender(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
    this.water.renderReflection(renderer, this.scene, camera, this.shared.uProjScale.value)
  }

  dispose() {
    this.water.dispose()
    super.dispose()
  }
}
