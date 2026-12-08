import * as THREE from 'three'
import { World, mulberry32, type WorldContext } from './World'
import { Sky } from './Sky'
import { Water } from './Water'
import { WRAP, GLOW_SPRITE_FRAG } from '../shaders/common'
import type { QualityProfile } from '../quality'

const MOTE_VERT = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform float uProjScale;
uniform float uPixelRatio;
uniform float uGlow;
attribute vec4 aSeed;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
${WRAP}
void main() {
  vec3 p = position;
  p.x += sin(uTime * (0.03 + aSeed.x * 0.05) + aSeed.y * 30.0) * 2.0;
  p.z += sin(uTime * (0.025 + aSeed.z * 0.05) + aSeed.x * 30.0) * 2.0;
  p.y += sin(uTime * (0.05 + aSeed.y * 0.05) + aSeed.z * 30.0) * 0.3;
  vec2 xz = wrapAround2(p.xz, uCamPos.xz, 60.0);
  vec3 wp = vec3(xz.x, p.y, xz.y);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  float d = length(wp - uCamPos);
  float fade = smoothstep(0.8, 3.0, d) * (1.0 - smoothstep(16.0, 28.0, d));
  vColor = mix(vec3(0.6, 0.75, 1.0), vec3(0.85, 0.8, 1.0), aSeed.w);
  float px = 0.045 * uProjScale / max(-mv.z, 0.05);
  float a = fade * 0.3 * uGlow * (0.55 + 0.45 * sin(uTime * 0.4 + aSeed.x * 50.0));
  float minPx = 1.5 * uPixelRatio;
  if (px < minPx) { a *= px * px / (minPx * minPx); px = minPx; }
  vSoft = 0.5;
  vAlpha = a;
  gl_PointSize = min(px, 24.0 * uPixelRatio);
  gl_Position = projectionMatrix * mv;
}
`

/**
 * MIRROR UNIVERSE
 * A calm lake that reflects the night sky almost perfectly: stars, moon, nebulae and clouds
 * above and below. Rare gusts and drops break the reflection for a moment.
 */
export class MirrorWorld extends World {
  readonly id = 'mirror' as const
  bloom = { strength: 1.0, radius: 0.7, threshold: 0.42 }
  start = {
    pos: new THREE.Vector3(0, 1.1, 0),
    yaw: 0.4,
    pitch: 0.12,
    introOffset: new THREE.Vector3(0, 7, 20),
  }
  bounds = { minY: 0.18, maxY: 60 }
  autopilot = { speed: 2.1, climb: 0, altitude: { base: 1.0, amp: 0.55, period: 95 }, wander: 0.5, pitch: 0.06 }
  moveSpeed = 4

  private sky: Sky
  private water: Water
  private motes: THREE.Points
  private nextRipple = 3
  private gustT = 0
  private gustDur = 0
  private nextGust = 10
  private nextWake = 0
  private lastCam = new THREE.Vector3()
  private size = new THREE.Vector2(1, 1)

  constructor(ctx: WorldContext) {
    super(ctx)
    const moonDir = new THREE.Vector3(-0.55, 0.42, -1).normalize()
    const haze = new THREE.Color(0.006, 0.009, 0.02)
    this.sky = new Sky(
      this.shared,
      {
        moonDir,
        moonSize: 0.05,
        moonBright: 1.1,
        zenith: new THREE.Color(0.0005, 0.0009, 0.0035),
        horizon: new THREE.Color(0.005, 0.008, 0.02),
        haze,
        nebula: 1.0,
        clouds: 0.85,
        stars: 7500,
        starBright: 1.0,
        octaves: ctx.quality.octaves,
      },
      true,
    )
    this.scene.add(this.sky.group)

    this.water = new Water(this.shared, {
      reflectivity: 0.82,
      distortion: 0.02,
      waveAmp: 0.08,
      glitter: 0.35,
      base: new THREE.Color(0.0004, 0.0007, 0.0016),
      haze,
      fogStart: 120,
      fogEnd: 900,
      moonDir,
      moonColor: new THREE.Color(0.8, 0.86, 1.0),
      gustScale: 7,
    })
    this.scene.add(this.water.mesh)

    const N = 500
    const rnd = mulberry32(31)
    const pos = new Float32Array(N * 3)
    const seed = new Float32Array(N * 4)
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (rnd() - 0.5) * 60
      pos[i * 3 + 1] = 0.15 + Math.pow(rnd(), 2) * 6
      pos[i * 3 + 2] = (rnd() - 0.5) * 60
      for (let k = 0; k < 4; k++) seed[i * 4 + k] = rnd()
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4))
    this.motes = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...this.shared },
        vertexShader: MOTE_VERT,
        fragmentShader: GLOW_SPRITE_FRAG,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    )
    this.motes.frustumCulled = false
    this.motes.renderOrder = 5
    this.scene.add(this.motes)

    this.setDensity(ctx.density)
    this.setQuality(ctx.quality)
  }

  setDensity(d: number) {
    this.sky.setDensity(d)
    this.motes.geometry.setDrawRange(0, Math.round(500 * d))
  }

  setQuality(q: QualityProfile) {
    this.sky.setOctaves(q.octaves)
    this.water.setScale(Math.min(1, q.reflectionScale + 0.3), this.size.x, this.size.y)
  }

  setRenderSize(w: number, h: number) {
    this.size.set(w, h)
    this.water.setScale(this.water.reflectionScale, w, h)
  }

  update(dt: number, time: number, camera: THREE.PerspectiveCamera) {
    super.update(dt, time, camera)
    this.sky.update(dt, camera.position)
    this.water.update(camera.position)

    // rare gusts of wind ruffle the mirror for a few seconds, then it calms again
    if (this.gustDur > 0) {
      this.gustT += dt
      const k = this.gustT / this.gustDur
      this.water.gust = Math.sin(Math.min(1, k) * Math.PI) ** 2
      if (k >= 1) {
        this.gustDur = 0
        this.water.gust = 0
        this.nextGust = 14 + Math.random() * 22
      }
    } else {
      this.nextGust -= dt
      if (this.nextGust <= 0) {
        this.gustT = 0
        this.gustDur = 7 + Math.random() * 6
      }
    }

    this.nextRipple -= dt
    if (this.nextRipple <= 0) {
      this.nextRipple = 4 + Math.random() * 7
      const fwd = new THREE.Vector3()
      camera.getWorldDirection(fwd)
      const ang = Math.atan2(fwd.x, fwd.z) + (Math.random() - 0.5) * 1.6
      const d = 3 + Math.random() * 22
      const x = camera.position.x + Math.sin(ang) * d
      const z = camera.position.z + Math.cos(ang) * d
      const s = 0.5 + Math.random() * 0.5
      this.water.addRipple(x, z, time, s)
      this.ctx.onRipple?.(x - camera.position.x, z - camera.position.z, s * 0.7)
    }

    const speed = this.lastCam.distanceTo(camera.position) / Math.max(dt, 1e-4)
    this.lastCam.copy(camera.position)
    this.nextWake -= dt
    if (camera.position.y < 0.55 && speed > 0.4 && this.nextWake <= 0) {
      this.nextWake = 0.5
      this.water.addRipple(camera.position.x, camera.position.z, time, 0.45)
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
