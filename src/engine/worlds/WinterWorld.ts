import * as THREE from 'three'
import { World, type WorldContext } from './World'
import { Sky } from './Sky'
import type { QualityProfile } from '../quality'
import { winterStore, type WinterSettings, type WeatherMode } from '../../state/winter'
import { WEATHER, blendWeather, type Weather } from './winter/weather'
import { makeWinterUniforms, terrainH, treeAt, lampOn, TC, LC, FIR_R, type WinterUniforms, type Probs } from './winter/common'
import { SnowLayer } from './winter/Snow'
import { Ground } from './winter/Ground'
import { Props } from './winter/Props'

/**
 * WINTER DREAMS
 * An endless winter night: snow cover to the horizon, firs and bare trees, golden lanterns,
 * street lamps, lanterns in the branches and floating lanterns. Four weathers (snowy night,
 * blizzard, lantern forest, silent winter) blend smoothly into each other without a reload.
 */

const FOG_DOME_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * viewMatrix * (modelMatrix * vec4(position, 1.0));
}
`
const FOG_DOME_FRAG = /* glsl */ `
uniform vec3 uFogColor;
uniform vec3 uMoonDir;
uniform float uSkyFog;
uniform float uMoonHalo;
uniform float uMoonLight;
uniform float uMoonSize;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float el = d.y;
  float a = uSkyFog * (1.0 - 0.4 * smoothstep(0.0, 0.9, el));
  a = max(a, exp(-max(el, 0.0) * 10.0) * 0.9);
  a = max(a, smoothstep(0.0, -0.05, el));
  float md = dot(d, uMoonDir);
  float ang = acos(clamp(md, -1.0, 1.0));
  vec3 fogC = uFogColor * (1.0 + 0.9 * uMoonLight * pow(max(md, 0.0), 5.0));
  float s = max(uMoonSize, 0.02);
  vec3 halo = vec3(0.62, 0.7, 0.92) * uMoonLight * uMoonHalo * (exp(-ang * ang / (s * s * 10.0)) * 0.22 + exp(-ang * 3.5) * 0.05);
  gl_FragColor = vec4(fogC * a + halo, a);
}
`

const MOON_AZ = 0.38

export class WinterWorld extends World {
  readonly id = 'winter' as const
  bloom = { strength: 0.9, radius: 0.62, threshold: 1.05 }
  start: World['start']
  bounds = { minY: -60, maxY: 90 }
  autopilot = { speed: 2.3, climb: 0, altitude: { base: 2.7, amp: 1.3, period: 70 }, wander: 0.55, pitch: -0.025 }
  moveSpeed = 5

  readonly W: WinterUniforms = makeWinterUniforms()
  private extra = {
    uFallOff: { value: 0 },
    uFall: { value: 1 },
    uStreak: { value: 0.01 },
    uTurb: { value: 0.5 },
    uRes: { value: new THREE.Vector2(1280, 720) },
    uSnowLight: { value: 1 },
  }
  private sky: Sky
  private fogDome: THREE.Mesh
  private fogU = { uSkyFog: { value: 0.2 }, uMoonHalo: { value: 0.5 }, uMoonSize: { value: 0.05 } }
  private ground: Ground
  private props: Props
  private snowNear: SnowLayer
  private snowFar: SnowLayer
  private drift: SnowLayer
  private w: Weather
  private density: number
  private windT = 0
  private soundTimer = 0
  private probs: Probs = { trees: 0.3, treeScale: 1, firShare: 0.7, lamps: 0.6 }

  constructor(ctx: WorldContext) {
    super(ctx)
    this.density = ctx.density
    const ws = winterStore.get()
    this.w = { ...WEATHER[ws.mode] }
    const gy = terrainH(0, 0)
    this.start = {
      pos: new THREE.Vector3(0, gy + 2.6, 0),
      yaw: 0,
      pitch: -0.02,
      introOffset: new THREE.Vector3(0, 6, 22),
    }

    this.sky = new Sky(this.shared, {
      moonDir: new THREE.Vector3(0, 0.5, -1),
      moonSize: this.w.moonSize,
      moonBright: this.w.moonBright,
      zenith: new THREE.Color(0.004, 0.008, 0.025),
      horizon: new THREE.Color(0.03, 0.045, 0.085),
      haze: new THREE.Color(0.05, 0.07, 0.12),
      nebula: 0,
      clouds: this.w.clouds,
      stars: 2600,
      starBright: this.w.stars,
      octaves: ctx.quality.octaves,
    })
    this.scene.add(this.sky.group)

    this.fogDome = new THREE.Mesh(
      new THREE.SphereGeometry(1300, 48, 24),
      new THREE.ShaderMaterial({
        uniforms: { uFogColor: this.W.uFogColor, uMoonDir: this.W.uMoonDir, uMoonLight: this.W.uMoonLight, ...this.fogU },
        vertexShader: FOG_DOME_VERT,
        fragmentShader: FOG_DOME_FRAG,
        side: THREE.BackSide,
        depthTest: false,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    )
    this.fogDome.renderOrder = -7
    this.fogDome.frustumCulled = false
    this.scene.add(this.fogDome)

    this.ground = new Ground(this.shared, this.W, this.extra)
    this.scene.add(this.ground.mesh)

    const lowQ = ctx.quality.level === 'low'
    this.props = new Props(this.shared, this.W, this.extra, { nearTrees: lowQ ? 13 : 17, farTrees: lowQ ? 37 : 47 })
    this.props.firAnchors.forEach((a, i) => this.W.uFirAnchors.value[i].copy(a))
    this.props.bareAnchors.forEach((a, i) => this.W.uBareAnchors.value[i].copy(a))
    this.scene.add(this.props.group)

    const maxNear = ctx.quality.level === 'high' ? 56000 : ctx.quality.level === 'medium' ? 38000 : 20000
    this.snowNear = new SnowLayer(this.shared, this.W, this.extra, {
      max: maxNear, period: new THREE.Vector3(56, 30, 56), size: 1, alpha: 0.85, lightTrees: true, lightFloat: true, seed: 1,
    })
    this.snowFar = new SnowLayer(this.shared, this.W, this.extra, {
      max: Math.round(maxNear * 0.35), period: new THREE.Vector3(150, 56, 150), size: 2.2, alpha: 0.75, lightFloat: true, seed: 2,
    })
    this.drift = new SnowLayer(this.shared, this.W, this.extra, {
      max: Math.round(maxNear * 0.3), period: new THREE.Vector3(60, 8, 60), size: 0.8, alpha: 0.7, drift: true, windMul: 1.5, lightTrees: true, seed: 3,
    })
    this.scene.add(this.snowNear.mesh, this.snowFar.mesh, this.drift.mesh)

    this.setQuality(ctx.quality)
    this.applyWeather(0, ws, 1)
    // test hook: switch the weather instantly
    ;(window as unknown as { __winterSnap?: (m: WeatherMode) => void }).__winterSnap = (m) => {
      winterStore.set({ mode: m })
      Object.assign(this.w, WEATHER[m])
    }
  }

  // ---------------- camera helpers (used by the flight controls) ----------------
  groundAt(x: number, z: number): number {
    return terrainH(x, z)
  }

  /** Keeps the camera out of trunks, fir crowns and lantern posts. */
  avoid(p: THREE.Vector3) {
    const cx = Math.floor(p.x / TC)
    const cz = Math.floor(p.z / TC)
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const t = treeAt(cx + i, cz + j, this.probs)
        if (t.on < 0.5) continue
        const by = terrainH(t.x, t.z)
        const hn = (p.y - by) / t.h
        if (hn < -0.1 || hn > 1.02) continue
        let r: number
        if (t.kind === 0) r = hn < 0.12 ? 0.6 : Math.max(0.6, FIR_R * t.wf * t.h * Math.min(1, Math.max(0, (1 - hn) / 0.85)) * 0.95 + 0.35)
        else r = 0.75
        const dx = p.x - t.x
        const dz = p.z - t.z
        const d = Math.hypot(dx, dz)
        if (d < r) {
          const k = d > 1e-4 ? r / d : 0
          if (k > 0) {
            p.x = t.x + dx * k
            p.z = t.z + dz * k
          } else p.x = t.x + r
        }
      }
    }
    const lx = Math.floor(p.x / LC)
    const lz = Math.floor(p.z / LC)
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const l = lampOn(lx + i, lz + j, this.probs)
        if (l.on < 0.5) continue
        const dx = p.x - l.x
        const dz = p.z - l.z
        const d = Math.hypot(dx, dz)
        if (d < 0.7 && d > 1e-4 && p.y - terrainH(l.x, l.z) < 5.2) {
          p.x = l.x + (dx * 0.7) / d
          p.z = l.z + (dz * 0.7) / d
        }
      }
    }
  }

  // ---------------- weather ----------------
  private applyWeather(dt: number, ws: WinterSettings, k: number) {
    const w = this.w
    blendWeather(w, WEATHER[ws.mode], k)
    const W = this.W

    // wind: a mean direction from the settings, gusts that rise and fall
    this.windT += dt
    const t = this.windT
    const g0 = 0.5 + 0.5 * (0.55 * Math.sin(t * 0.21) + 0.3 * Math.sin(t * 0.57 + 1.3) + 0.15 * Math.sin(t * 1.37 + 4.1))
    const gust = w.gust * Math.pow(Math.max(0, g0), 1.6)
    const dirA = THREE.MathUtils.degToRad(ws.windDir) + gust * 0.35 * Math.sin(t * 0.33)
    const speed = w.wind * ws.wind * (0.55 + 1.25 * gust + 0.12 * Math.sin(t * 0.9))
    W.uWindVel.value.set(Math.sin(dirA) * speed, -Math.cos(dirA) * speed)
    W.uWindOff.value.addScaledVector(W.uWindVel.value, dt)
    // keep the offsets small (float precision); everything wraps anyway
    // (42000 * 0.1 is a multiple of all snow box sizes, see the speed steps in Snow.ts)
    W.uWindOff.value.x %= 42000
    W.uWindOff.value.y %= 42000
    W.uGust.value = gust
    this.extra.uFall.value = w.fall * ws.fall
    this.extra.uFallOff.value = (this.extra.uFallOff.value + this.extra.uFall.value * dt) % 16800
    this.extra.uStreak.value = w.streak * (0.6 + 0.6 * ws.wind)
    this.extra.uTurb.value = w.turb * (0.5 + 0.5 * ws.wind) * (1 + gust * 0.6)
    this.extra.uSnowLight.value = w.snowLight
    this.props.setCone(0.05 + 0.1 * w.snow * ws.snow + w.fog * 3.0 * ws.fog)

    // moon and sky
    const e = w.moonElev
    W.uMoonDir.value.set(Math.sin(MOON_AZ) * Math.cos(e), Math.sin(e), -Math.cos(MOON_AZ) * Math.cos(e)).normalize()
    const moonB = w.moonBright * ws.moon
    // a low moon lights the plain at a grazing angle: compensate a little so the snow stays white
    W.uMoonLight.value = moonB * 1.45 * Math.pow(0.46 / Math.max(0.15, Math.sin(e)), 0.45)
    const amb = 0.085 + 0.06 * w.skyFog
    W.uSkyAmb.value.set(amb * 1.0, amb * 1.12, amb * 1.6).multiplyScalar(0.6 + 0.4 * ws.moon)
    const fogK = 0.7 + 0.3 * ws.moon
    W.uFogColor.value.set(w.fogR, w.fogG, w.fogB).multiplyScalar(fogK)
    W.uFogDensity.value = w.fog * ws.fog * (1 + 0.9 * gust)
    W.uFogWave.value = w.fogWave
    const su = this.sky.uniforms
    ;(su.uMoonDir.value as THREE.Vector3).copy(W.uMoonDir.value)
    su.uMoonSize.value = w.moonSize
    su.uMoonBright.value = moonB * (1 - 0.55 * w.clouds)
    ;(su.uZenith.value as THREE.Color).setRGB(w.zenR, w.zenG, w.zenB)
    ;(su.uHorizon.value as THREE.Color).setRGB(w.fogR * 0.7, w.fogG * 0.7, w.fogB * 0.75)
    ;(su.uHaze.value as THREE.Color).setRGB(w.fogR * fogK, w.fogG * fogK, w.fogB * fogK)
    su.uClouds.value = w.clouds
    this.sky.starUniforms.uStarBright.value = w.stars * (1 - w.skyFog)
    this.fogU.uSkyFog.value = Math.min(0.92, w.skyFog * Math.min(1.6, ws.fog) * (1 + 0.25 * gust))
    this.fogU.uMoonHalo.value = w.moonHalo
    this.fogU.uMoonSize.value = w.moonSize

    // what stands in the snow
    const lq = ws.lanterns
    this.probs.trees = w.trees
    this.probs.treeScale = w.treeScale
    this.probs.firShare = w.firShare
    this.probs.lamps = Math.min(1, w.lamps * lq)
    W.uTreeProb.value = w.trees
    W.uTreeScale.value = w.treeScale
    W.uFirShare.value = w.firShare
    W.uLampProb.value = this.probs.lamps
    W.uTreeLantern.value = Math.min(1, w.treeLanterns * lq)
    W.uFloatProb.value = Math.min(1, w.floating * lq)
    W.uLanternBright.value = ws.lanternBright
    W.uSway.value = w.sway * (0.5 + 0.5 * ws.wind)

    // snow amounts
    const share = w.snow * ws.snow * (0.35 + 0.65 * this.density)
    this.snowNear.setCount(Math.min(1, share))
    this.snowFar.setCount(Math.min(1, share * 0.9))
    this.drift.setCount(Math.min(1, w.drift * Math.min(1.5, ws.wind) * (0.5 + 0.5 * this.density)))
    this.snowNear.u.uSize.value = w.flake
    this.snowFar.u.uSize.value = 2.2 * w.flake
    const rd = THREE.MathUtils.degToRad(ws.windDir)
    this.ground.u.uRippleDir.value.set(Math.sin(rd), -Math.cos(rd))

    // sound follows the weather (about 8 times per second)
    this.soundTimer -= dt
    if (this.soundTimer <= 0 && this.ctx.onWeather) {
      this.soundTimer = 0.12
      const windLevel = Math.min(1.2, (speed / 14) * (0.4 + 0.6 * w.sWind) + w.sWind * 0.15)
      this.ctx.onWeather({
        wind: windLevel,
        gust,
        hiss: w.sHiss * Math.min(1.5, ws.snow),
        lantern: w.sLantern * Math.min(1, lq + 0.2),
        calm: w.sCalm,
        volume: ws.ambience,
      })
    }
  }

  setDensity(d: number) {
    this.density = d
  }

  setQuality(q: QualityProfile) {
    this.sky.setOctaves(q.octaves)
    this.W.uShadowSteps.value = q.level === 'low' ? 8 : q.level === 'medium' ? 11 : 15
    this.ground.u.uDetail.value = q.level === 'low' ? 0 : 1
    this.props.setFeather(q.level !== 'low')
  }

  setRenderSize(w: number, h: number) {
    this.extra.uRes.value.set(w, h)
  }

  update(dt: number, time: number, camera: THREE.PerspectiveCamera) {
    super.update(dt, time, camera)
    const ws = winterStore.get()
    this.applyWeather(dt, ws, 1 - Math.exp(-dt * 0.55))
    this.sky.update(dt, camera.position)
    this.fogDome.position.copy(camera.position)
    this.ground.update(camera.position)
  }

  dispose() {
    delete (window as unknown as { __winterSnap?: unknown }).__winterSnap
    super.dispose()
  }
}
