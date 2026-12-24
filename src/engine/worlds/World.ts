import * as THREE from 'three'
import type { WorldId } from '../../state/store'
import type { QualityProfile } from '../quality'
import type { SharedUniforms } from '../shaders/common'

export interface AutopilotParams {
  speed: number
  climb: number
  altitude?: { base: number; amp: number; period: number }
  wander: number
  pitch: number
  /** circle around a point instead of flying ahead (the camera walks around the trees) */
  orbit?: { x: number; z: number; radius: number }
}

export interface WorldContext {
  renderer: THREE.WebGLRenderer
  camera: THREE.PerspectiveCamera
  quality: QualityProfile
  density: number
  glow: number
  onRipple?: (x: number, z: number, strength: number) => void
  onSignal?: (name: string) => void
  /** continuous weather values for the soundscape (WINTER DREAMS) */
  onWeather?: (w: WeatherSound) => void
  /** spatial sound of THE VOID (null while the sound is off) */
  voidSound?: () => import('../../audio/VoidScape').VoidSound | null
  /** sound of ARCANE ABYSS (null while the sound is off) */
  arcaneSound?: () => import('../../audio/ArcaneScape').ArcaneSound | null
  /** voices of ECHOES (null while the sound is off) */
  echoesSound?: () => import('../../audio/EchoesScape').EchoesSound | null
  /** sound of DEEP OCEAN (null while the sound is off) */
  oceanSound?: () => import('../../audio/OceanScape').OceanSound | null
  /** turns the camera (radians), for worlds where the mouse is busy */
  look?: (dYaw: number, dPitch: number) => void
}

export interface WeatherSound {
  wind: number
  gust: number
  hiss: number
  lantern: number
  calm: number
  volume: number
}

export abstract class World {
  abstract readonly id: WorldId
  readonly scene = new THREE.Scene()
  readonly shared: SharedUniforms = {
    uTime: { value: 0 },
    uCamPos: { value: new THREE.Vector3() },
    uProjScale: { value: 800 },
    uPixelRatio: { value: 1 },
    uGlow: { value: 1 },
  }

  abstract bloom: { strength: number; radius: number; threshold: number }
  abstract start: { pos: THREE.Vector3; yaw: number; pitch: number; introOffset: THREE.Vector3 }
  abstract bounds: { minY: number; maxY: number }
  abstract autopilot: AutopilotParams
  abstract moveSpeed: number
  /** a world that is never drawn: the engine only clears the screen to black */
  blackout = false
  /** the mouse is used by the world itself (no pointer lock, no mouse look) */
  readonly freeCursor: boolean = false
  /** a world that changes its bloom live increments this; the engine then re-applies it */
  bloomVersion = 0
  /** Extra things like a skybox or water that should not slow down the fade */
  exposure = 1

  constructor(protected ctx: WorldContext) {
    this.shared.uGlow.value = ctx.glow
    this.scene.background = new THREE.Color(0x000000)
  }

  update(dt: number, time: number, camera: THREE.PerspectiveCamera): void {
    this.shared.uTime.value = time
    this.shared.uCamPos.value.copy(camera.position)
    void dt
  }

  /** Called right before the main render (planar reflections are rendered here). */
  beforeRender(_renderer: THREE.WebGLRenderer, _camera: THREE.PerspectiveCamera): void {}

  setProjScale(v: number, pixelRatio: number) {
    this.shared.uProjScale.value = v
    this.shared.uPixelRatio.value = pixelRatio
  }

  setGlow(g: number) {
    this.shared.uGlow.value = g
  }

  abstract setDensity(d: number): void
  /** Worlds that support light writing implement this. */
  writeMessage?(text: string, camera: THREE.PerspectiveCamera): void
  /** Worlds with a ground: its height, so the camera never sinks into it. */
  groundAt?(x: number, z: number): number
  /** Worlds with solid objects push the camera out of them. */
  avoid?(p: THREE.Vector3): void
  setQuality(_q: QualityProfile): void {}
  setRenderSize(_w: number, _h: number): void {}

  dispose() {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.geometry) m.geometry.dispose()
      const mat = m.material as THREE.Material | THREE.Material[] | undefined
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
      else if (mat) mat.dispose()
    })
    this.scene.clear()
  }
}

/** Deterministic random numbers so every launch builds the same beautiful world. */
export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
