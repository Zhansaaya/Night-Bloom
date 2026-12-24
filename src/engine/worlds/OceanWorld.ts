import * as THREE from 'three'
import { World, type WorldContext } from './World'
import { OCEAN_PALETTES, oceanStore, type PaletteColors } from '../../state/ocean'
import { CosmosDome, type OceanColors } from '../ocean/CosmosDome'
import { DeepWater, waveHeight } from '../ocean/DeepWaterShader'
import type { OceanSound } from '../../audio/OceanScape'
import type { QualityProfile } from '../quality'

/**
 * DEEP OCEAN / INFINITE TIDE
 * Endless calm: a slow glide over a deep night ocean under an endless starry space. The water
 * reflects the sky, plankton glows under the surface, beacons drift high above and beams of
 * light fall through the horizon. No enemies, no sudden moves: only scale and silence.
 */

type ColorKey = Exclude<keyof PaletteColors, 'moonElev'>
const KEYS: ColorKey[] = ['deep', 'water', 'skyTop', 'horizon', 'glow', 'nebulaA', 'nebulaB', 'star', 'moon']
const UNIFORM: Record<ColorKey, keyof OceanColors> = {
  deep: 'uDeep', water: 'uWater', skyTop: 'uSkyTop', horizon: 'uHorizon', glow: 'uGlowCol', nebulaA: 'uNebA', nebulaB: 'uNebB', star: 'uStarCol', moon: 'uMoonCol',
}

export class OceanWorld extends World {
  readonly id = 'ocean' as const
  bloom = { strength: 0.9, radius: 0.65, threshold: 0.42 }
  start = {
    pos: new THREE.Vector3(0, 9, 0),
    yaw: 0,
    pitch: 0.04,
    introOffset: new THREE.Vector3(0, 14, 30),
  }
  bounds = { minY: -10, maxY: 160 }
  autopilot = { speed: 6, climb: 0, altitude: { base: 9, amp: 3.5, period: 80 }, wander: 0.45, pitch: 0.045 }
  moveSpeed = 18

  private colors: OceanColors
  private target: Record<string, THREE.Color> = {}
  private dome: CosmosDome
  private water: DeepWater
  private t = 0
  private api: OceanSound | null = null
  private soundT = 0
  private glowSet = -1
  private moonElev = 0.2

  constructor(ctx: WorldContext) {
    super(ctx)
    const p = OCEAN_PALETTES[oceanStore.get().palette]
    const c = (k: ColorKey) => new THREE.Color(p[k])
    this.colors = {
      uDeep: { value: c('deep') }, uWater: { value: c('water') }, uSkyTop: { value: c('skyTop') }, uHorizon: { value: c('horizon') },
      uGlowCol: { value: c('glow') }, uNebA: { value: c('nebulaA') }, uNebB: { value: c('nebulaB') }, uStarCol: { value: c('star') },
      uBright: { value: 1 }, uDensity: { value: 1 },
      uMoonCol: { value: c('moon') }, uMoonDir: { value: new THREE.Vector3() },
    }
    this.moonElev = p.moonElev
    this.setMoon()
    KEYS.forEach((k) => (this.target[k] = new THREE.Color(p[k])))
    const low = ctx.quality.level === 'low'
    this.dome = new CosmosDome(this.colors, this.shared, low ? 3500 : 7000)
    this.water = new DeepWater(this.colors, this.shared)
    this.scene.add(this.dome.group, this.water.mesh)
    this.setQuality(ctx.quality)
  }

  setDensity(_d: number) {}

  /** the moon hangs ahead of the starting view, so its path on the water is seen often */
  private setMoon() {
    const e = this.moonElev
    this.colors.uMoonDir.value.set(Math.sin(0.25) * Math.cos(e), Math.sin(e), -Math.cos(0.25) * Math.cos(e)).normalize()
  }

  setQuality(q: QualityProfile) {
    const o = q.level === 'low' ? 3 : q.level === 'medium' ? 4 : 5
    this.dome.setOctaves(o)
    this.water.u.uOct.value = Math.max(2, o - 1)
  }

  /** the camera rides above the swell, never in it */
  groundAt(x: number, z: number): number {
    return waveHeight(x, z, this.t, oceanStore.get().swell)
  }

  update(dt: number, time: number, camera: THREE.PerspectiveCamera) {
    super.update(dt, time, camera)
    this.t = time
    const s = oceanStore.get()

    // palettes blend in a fraction of a second
    const pal = OCEAN_PALETTES[s.palette]
    const k = 1 - Math.exp(-dt * 6)
    for (const key of KEYS) {
      this.target[key].set(pal[key])
      ;(this.colors[UNIFORM[key]].value as THREE.Color).lerp(this.target[key], k)
    }
    this.moonElev += (pal.moonElev - this.moonElev) * k
    this.setMoon()
    this.colors.uBright.value = s.glow
    this.colors.uDensity.value = s.density
    this.water.u.uSwell.value += (s.swell - this.water.u.uSwell.value) * (1 - Math.exp(-dt * 2))
    if (s.glow !== this.glowSet) {
      this.glowSet = s.glow
      this.bloom.strength = 0.9 * s.glow
      this.bloomVersion++
    }
    // flight height follows the slider
    this.autopilot.altitude.base += (s.altitude - this.autopilot.altitude.base) * (1 - Math.exp(-dt * 0.8))
    this.autopilot.altitude.amp = Math.min(3.5, s.altitude * 0.35)

    this.dome.update(camera.position)
    this.water.update(camera.position)

    this.api = this.ctx.oceanSound?.() ?? null
    this.soundT -= dt
    if (this.api && this.soundT <= 0) {
      this.soundT = 0.2
      const above = camera.position.y - waveHeight(camera.position.x, camera.position.z, time, s.swell)
      this.api.update(above, s.swell, s.oceanVolume, s.spaceVolume)
    }
  }
}
