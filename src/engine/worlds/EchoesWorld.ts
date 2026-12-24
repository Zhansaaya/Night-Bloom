import * as THREE from 'three'
import { World, type WorldContext } from './World'
import { echoesStore, type EchoesSettings } from '../../state/echoes'
import { ContrailSystem } from '../echoes/ContrailSystem'
import { GhostOrbs, makeMist, makeTwinkles } from '../echoes/Lights'
import type { EchoesSound, Emotion, VoiceKind } from '../../audio/EchoesScape'
import type { QualityProfile } from '../quality'

/**
 * ECHOES / WHISPERING LIGHTS
 * Ghost lights of many sizes fly through an endless black space, each leaving a contrail like a
 * plane. Five characters: sprinters (fast arcs and loops), drifters (barely moving, far away),
 * crying lights (cold colours, sinking, trembling trails), laughing lights (warm colours,
 * bouncing, teasing orbits around the camera) and curious lights that fly right past you.
 * The nearest lights speak: a child, a woman or a man, crying, laughing, whispering, humming,
 * placed in 3D around the listener with a Doppler shift.
 */

type Arche = 'sprinter' | 'drifter' | 'crying' | 'laughing' | 'curious'

interface Ghost {
  active: boolean
  arche: Arche
  kind: VoiceKind
  emotion: Emotion
  pos: THREE.Vector3
  vel: THREE.Vector3
  axis: THREE.Vector3
  color: THREE.Color
  size: number
  speed: number
  width: number
  maxAge: number
  jitter: number
  interval: number
  seed: number
  age: number
  life: number
  fade: number // 0..1 fade in/out over the life
  vis: number
  mode: 'free' | 'flyby' | 'tease' | 'leave'
  modeT: number
  target: THREE.Vector3
  orbitA: number
  nextSpeak: number
  lastWhisper: number
}

const MAX = 180
const H = new THREE.Vector3(80, 40, 80) // half size of the box of space around the camera
const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]

const PALETTES: Record<Arche, string[]> = {
  sprinter: ['#e8f6ff', '#fff1c4', '#b8fff0', '#d9e4ff'],
  drifter: ['#b9b0ff', '#9fd9c6', '#f0c9a6', '#c7d4ff'],
  crying: ['#6aa8ff', '#9fe8f0', '#b9a6ff', '#7fd0ff', '#8fb4ff'],
  laughing: ['#ffb347', '#ff7eb6', '#c6ff5a', '#ff7f61', '#ffd84a'],
  curious: ['#ffd6f2', '#c8f0ff', '#fffac8', '#e0c8ff'],
}

export class EchoesWorld extends World {
  readonly id = 'echoes' as const
  bloom = { strength: 1.0, radius: 0.6, threshold: 0.35 }
  start = {
    pos: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    pitch: 0,
    introOffset: new THREE.Vector3(0, 4, 24),
  }
  bounds = { minY: -22, maxY: 200 }
  autopilot = { speed: 6, climb: 0, wander: 0.7, pitch: 0.02 }
  moveSpeed = 8

  private time = { value: 0 }
  private trails: ContrailSystem
  private orbs: GhostOrbs
  private ghosts: Ghost[] = []
  private mistFade = { value: 0 }
  private twinkleFade = { value: 1 }
  private layerY = { value: -30 }
  private api: EchoesSound | null = null
  private slotGhost: (Ghost | null)[] = [null, null, null, null, null]
  private audioT = 0
  private nextFlyby = 6
  private nextTease = 18
  private target = 110
  private P = new THREE.Vector3()
  private prevP = new THREE.Vector3()
  private camVel = new THREE.Vector3()
  private F = new THREE.Vector3()
  private inv = new THREE.Quaternion()
  private tmp = new THREE.Vector3()
  private first = true

  constructor(ctx: WorldContext) {
    super(ctx)
    this.target = ctx.quality.level === 'low' ? 70 : ctx.quality.level === 'medium' ? 110 : 150
    this.trails = new ContrailSystem(MAX, this.shared, this.time)
    this.orbs = new GhostOrbs(MAX, this.shared, this.time)
    this.scene.add(
      makeTwinkles(500, this.shared, this.time, this.twinkleFade),
      makeMist(this.shared, this.time, this.mistFade, this.layerY),
      this.trails.mesh,
      this.orbs.points,
    )
    for (let i = 0; i < MAX; i++) {
      this.ghosts.push({
        active: false, arche: 'drifter', kind: 'woman', emotion: 'hum', pos: new THREE.Vector3(), vel: new THREE.Vector3(), axis: new THREE.Vector3(0, 1, 0),
        color: new THREE.Color(), size: 0.1, speed: 1, width: 0.08, maxAge: 1.5, jitter: 0, interval: 0.1, seed: Math.random(), age: 0, life: 60, fade: 0, vis: 0,
        mode: 'free', modeT: 0, target: new THREE.Vector3(), orbitA: 0, nextSpeak: 0, lastWhisper: -10,
      })
    }
    // test hook (counts only)
    ;(window as unknown as { __echoesState?: () => unknown }).__echoesState = () => {
      const a = this.ghosts.filter((g) => g.active)
      const by: Record<string, number> = {}
      a.forEach((g) => (by[g.arche] = (by[g.arche] ?? 0) + 1))
      return { active: a.length, by, voices: this.slotGhost.filter(Boolean).map((g) => `${g!.arche}:${g!.kind}:${Math.round(g!.pos.distanceTo(this.P))}m`), modes: a.filter((g) => g.mode !== 'free').map((g) => g.mode) }
    }
  }

  setDensity(_d: number) {}
  setQuality(q: QualityProfile) {
    this.target = q.level === 'low' ? 70 : q.level === 'medium' ? 110 : 150
  }
  setRenderSize(w: number, h: number) {
    this.trails.halfRes.value.set(w / 2, h / 2)
  }

  // ---------------- spawning ----------------
  private chooseArche(s: EchoesSettings): Arche {
    const w: [Arche, number][] = [
      ['sprinter', 0.08 + 0.32 * s.speedMix],
      ['curious', 0.1 + 0.12 * s.speedMix],
      ['drifter', 0.08 + 0.4 * (1 - s.speedMix)],
      ['crying', 0.42 * (1 - s.emotionMix) + 0.03],
      ['laughing', 0.42 * s.emotionMix + 0.03],
    ]
    let r = Math.random() * w.reduce((a, [, x]) => a + x, 0)
    for (const [k, x] of w) {
      r -= x
      if (r <= 0) return k
    }
    return 'drifter'
  }

  private spawn(g: Ghost, s: EchoesSettings, anywhere: boolean) {
    const a = this.chooseArche(s)
    g.active = true
    g.arche = a
    g.seed = Math.random()
    g.age = 0
    g.life = rnd(40, 120)
    g.fade = 0
    g.mode = 'free'
    g.modeT = 0
    g.lastWhisper = -10
    g.kind = a === 'laughing' ? pick(['child', 'child', 'woman', 'man']) : a === 'crying' ? pick(['child', 'woman', 'woman', 'man']) : pick(['child', 'woman', 'man'])
    g.emotion = a === 'crying' ? 'cry' : a === 'laughing' ? 'laugh' : a === 'drifter' ? 'hum' : 'whisper'
    g.color.set(pick(PALETTES[a])).offsetHSL(rnd(-0.02, 0.02), 0, rnd(-0.04, 0.04))
    // where: anywhere in the box at the start, otherwise far from the camera
    for (let tries = 0; tries < 8; tries++) {
      g.pos.set(rnd(-H.x, H.x), rnd(-H.y, H.y), rnd(-H.z, H.z))
      if (a === 'drifter') g.pos.y = rnd(-H.y, -4)
      if (anywhere || g.pos.length() > 35) break
    }
    g.pos.add(this.P)
    g.pos.y = Math.max(g.pos.y, this.layerY.value + 3)
    const dir = new THREE.Vector3(rnd(-1, 1), rnd(-0.3, 0.3), rnd(-1, 1)).normalize()
    let size: number
    switch (a) {
      case 'sprinter':
        g.speed = rnd(26, 40)
        size = rnd(0.05, 0.14)
        g.width = 0.08
        g.interval = 0.048
        g.maxAge = 2.2
        g.jitter = 0
        break
      case 'drifter':
        g.speed = rnd(0.4, 1.4)
        size = Math.random() < 0.15 ? rnd(0.6, 1.1) : rnd(0.15, 0.55)
        g.width = 0.14
        g.interval = 0.12
        g.maxAge = 1.6
        g.jitter = 0.15
        break
      case 'crying':
        g.speed = rnd(2, 4)
        size = rnd(0.08, 0.25)
        g.width = 0.07
        g.interval = 0.075
        g.maxAge = 2.6
        g.jitter = 1
        break
      case 'laughing':
        g.speed = rnd(6, 10)
        size = rnd(0.06, 0.2)
        g.width = 0.06
        g.interval = 0.055
        g.maxAge = 1.5
        g.jitter = 0.45
        break
      default:
        g.speed = rnd(9, 14)
        size = rnd(0.08, 0.2)
        g.width = 0.07
        g.interval = 0.048
        g.maxAge = 2.1
        g.jitter = 0
    }
    // size spread: 0 = everyone close to the average, 1 = from tiny sparks to big spheres
    g.size = THREE.MathUtils.lerp(0.16, size, s.sizeSpread)
    g.vel.copy(dir).multiplyScalar(g.speed)
    g.axis.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize()
    g.nextSpeak = this.time.value + rnd(1, 8)
    this.trails.reset(this.ghosts.indexOf(g), g.pos, this.time.value)
  }

  // ---------------- motion of each character ----------------
  private steer(g: Ghost, dt: number) {
    const t = this.time.value
    const s = g.seed * 100
    if (g.mode === 'flyby') {
      // aim at a point right next to where the camera will be, then keep going
      const want = this.tmp.copy(g.target).sub(g.pos)
      if (want.dot(g.vel) < 0 || g.modeT > 8) {
        g.mode = 'leave'
        g.modeT = 0
      } else g.vel.lerp(want.normalize().multiplyScalar(g.speed), 1 - Math.exp(-dt * 3))
      g.target.addScaledVector(this.camVel, dt)
      return
    }
    if (g.mode === 'tease') {
      // a playful orbit around the camera
      g.orbitA += dt * 1.3
      const r = 5 + Math.sin(g.orbitA * 2.3) * 1.2
      const want = this.tmp.set(Math.cos(g.orbitA) * r, Math.sin(g.orbitA * 3) * 1.5, Math.sin(g.orbitA) * r).add(this.P).sub(g.pos)
      g.vel.lerp(want.multiplyScalar(2.5), 1 - Math.exp(-dt * 4))
      if (g.modeT > 6) {
        g.mode = 'leave'
        g.modeT = 0
      }
      return
    }
    if (g.mode === 'leave' && g.modeT > 3) g.mode = 'free'
    switch (g.arche) {
      case 'sprinter': {
        // sharp arcs and sudden loops
        const loop = Math.sin(t * 0.37 + s) > 0.86 ? 3.2 : 0
        const rate = Math.sin(t * 0.8 + s) * 1.3 + loop
        g.vel.applyAxisAngle(g.axis, rate * dt)
        g.axis.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.3).normalize()
        g.vel.y -= (g.pos.y - this.P.y) * 0.04 * dt * g.speed * 0.1
        g.vel.setLength(g.speed)
        break
      }
      case 'drifter': {
        const a = t * 0.05 + s
        g.vel.lerp(this.tmp.set(Math.cos(a), Math.sin(a * 1.3) * 0.2, Math.sin(a * 0.8)).multiplyScalar(g.speed), 1 - Math.exp(-dt * 0.3))
        // keeps its distance
        const d = g.pos.distanceTo(this.P)
        if (d < 16) g.vel.addScaledVector(this.tmp.copy(g.pos).sub(this.P).normalize(), dt * 2)
        break
      }
      case 'crying': {
        const a = t * 0.12 + s
        g.vel.x += (Math.cos(a) * g.speed - g.vel.x) * dt * 0.5
        g.vel.z += (Math.sin(a * 0.9) * g.speed - g.vel.z) * dt * 0.5
        // slow sinking sway
        g.vel.y = -0.55 + Math.sin(t * 1.1 + s) * 0.7
        break
      }
      case 'laughing': {
        const a = t * 0.3 + s
        g.vel.x += (Math.cos(a) * g.speed - g.vel.x) * dt
        g.vel.z += (Math.sin(a * 1.2) * g.speed - g.vel.z) * dt
        // bouncing hops
        g.vel.y = Math.cos(t * 3.2 + s) * g.speed * 0.7
        break
      }
      default: {
        const a = t * 0.15 + s
        g.vel.lerp(this.tmp.set(Math.cos(a), Math.sin(a * 0.7) * 0.3, Math.sin(a)).multiplyScalar(g.speed), 1 - Math.exp(-dt * 0.5))
      }
    }
  }

  private startFlyby(s: EchoesSettings) {
    // a light ahead of the camera turns to pass right next to it
    const cands = this.ghosts.filter((g) => {
      if (!g.active || g.mode !== 'free' || g.arche === 'drifter' || g.vis < 0.5) return false
      const rel = this.tmp.copy(g.pos).sub(this.P)
      const d = rel.length()
      return d > 25 && d < 75 && rel.normalize().dot(this.F) > 0.3
    })
    if (!cands.length) return
    const g = pick(cands)
    g.mode = 'flyby'
    g.modeT = 0
    g.speed = Math.max(g.speed, rnd(14, 24))
    const side = new THREE.Vector3(rnd(-1, 1), rnd(-0.5, 0.5), rnd(-1, 1)).cross(this.F).normalize()
    g.target.copy(this.P).addScaledVector(side, rnd(1.4, 3)).addScaledVector(this.camVel, g.pos.distanceTo(this.P) / g.speed)
    void s
  }

  private startTease() {
    const cands = this.ghosts.filter((g) => g.active && g.mode === 'free' && g.arche === 'laughing' && g.vis > 0.5 && g.pos.distanceTo(this.P) < 45)
    if (!cands.length) return
    const g = pick(cands)
    g.mode = 'tease'
    g.modeT = 0
    const rel = this.tmp.copy(g.pos).sub(this.P)
    g.orbitA = Math.atan2(rel.z, rel.x)
  }

  // ---------------- voices ----------------
  private camRel(p: THREE.Vector3) {
    return this.tmp.copy(p).sub(this.P).applyQuaternion(this.inv)
  }

  private updateVoices(dt: number) {
    const api = this.api
    if (!api) return
    this.audioT -= dt
    const t = this.time.value
    if (this.audioT <= 0) {
      this.audioT = 0.15
      // who gets a voice: the nearest visible lights (with a little stickiness)
      const near = this.ghosts
        .filter((g) => g.active && g.vis > 0.3)
        .map((g) => ({ g, d: g.pos.distanceTo(this.P) }))
        .filter((x) => x.d < 55)
        .sort((a, b) => a.d - b.d)
      const top = near.slice(0, 5).map((x) => x.g)
      const keep = new Set(near.slice(0, 7).map((x) => x.g))
      for (let i = 0; i < this.slotGhost.length; i++) {
        const cur = this.slotGhost[i]
        if (cur && (!keep.has(cur) || !cur.active)) {
          api.slots[i].silence()
          this.slotGhost[i] = null
        }
      }
      for (const g of top) {
        if (this.slotGhost.includes(g)) continue
        const free = this.slotGhost.indexOf(null)
        if (free < 0) break
        this.slotGhost[free] = g
      }
    }
    this.slotGhost.forEach((g, i) => {
      if (!g) return
      const slot = api.slots[i]
      slot.setPos(this.camRel(g.pos))
      // Doppler: the closing speed of the light, a little exaggerated so it can be heard
      const toCam = this.tmp.copy(this.P).sub(g.pos)
      const d = toCam.length()
      const vr = toCam.normalize().dot(new THREE.Vector3().copy(g.vel).sub(this.camVel))
      slot.setDoppler(343 / (343 - THREE.MathUtils.clamp(vr * 2.5, -200, 200)))
      const rel = g.vel.distanceTo(this.camVel)
      if (d < 7 && rel > 6 && t - g.lastWhisper > 4) {
        g.lastWhisper = t
        slot.speak(g.kind, 'whisper', 1)
      } else if (t >= g.nextSpeak && g.emotion !== 'whisper') {
        const dur = slot.speak(g.kind, g.emotion, Math.min(1, 0.6 + 8 / (d + 4)))
        g.nextSpeak = t + dur + (g.emotion === 'cry' ? rnd(4, 8) : g.emotion === 'laugh' ? rnd(5, 10) : rnd(8, 15))
      }
    })
  }

  // ---------------- frame ----------------
  update(dt: number, time: number, camera: THREE.PerspectiveCamera) {
    super.update(dt, time, camera)
    const s = echoesStore.get()
    this.time.value = time
    this.api = this.ctx.echoesSound?.() ?? null
    this.api?.volume(s.voices)

    this.P.copy(camera.position)
    camera.getWorldDirection(this.F)
    this.inv.copy(camera.quaternion).invert()
    if (this.first) {
      this.prevP.copy(this.P)
      this.first = false
      for (let i = 0; i < Math.round(this.target * s.density) && i < MAX; i++) this.spawn(this.ghosts[i], s, true)
      this.ghosts.forEach((g) => (g.fade = g.active ? rnd(0.3, 1) : 0))
    }
    if (dt > 0) this.camVel.lerp(this.tmp.copy(this.P).sub(this.prevP).divideScalar(dt), 1 - Math.exp(-dt * 4))
    this.prevP.copy(this.P)

    // background: full black with rare far twinkles, or the ghostly mist layer below
    const mist = s.background === 'mist' ? 1 : 0
    this.mistFade.value += (mist - this.mistFade.value) * (1 - Math.exp(-dt * 1.5))
    this.twinkleFade.value = 1 - 0.6 * this.mistFade.value

    // population follows the density setting (lights fade in and out, never pop)
    const want = Math.min(MAX, Math.round(this.target * s.density))
    let active = 0
    for (const g of this.ghosts) if (g.active) active++
    if (active < want) {
      const g = this.ghosts.find((x) => !x.active)
      if (g) this.spawn(g, s, false)
    }

    this.nextFlyby -= dt
    if (s.flybys > 0 && this.nextFlyby <= 0) {
      this.startFlyby(s)
      this.nextFlyby = rnd(8, 18) / s.flybys
    }
    this.nextTease -= dt
    if (s.flybys > 0 && this.nextTease <= 0) {
      this.startTease()
      this.nextTease = rnd(25, 45) / s.flybys
    }

    let surplus = Math.max(0, active - want)
    this.ghosts.forEach((g, i) => {
      if (!g.active) return
      g.age += dt
      g.modeT += dt
      // fade in at birth, fade out at the end of life (or when there are too many lights)
      const dying = g.age > g.life || (surplus > 0 && g.mode === 'free' && g.vis < 0.2)
      if (dying && surplus > 0) surplus--
      g.fade = THREE.MathUtils.clamp(g.fade + (dying ? -dt / 2 : dt / 2), 0, 1)
      if (dying && g.fade <= 0) {
        g.active = false
        this.trails.hide(i)
        this.orbs.hide(i)
        if (active <= want) this.spawn(g, s, false)
        return
      }
      this.steer(g, dt)
      g.pos.addScaledVector(g.vel, dt)
      if (g.pos.y < this.layerY.value + 2) {
        g.pos.y = this.layerY.value + 2
        if (g.vel.y < 0) g.vel.y *= -0.5
      }
      // the box of space travels with the camera; a light that leaves it on one side comes back
      // on the other (invisible at that moment: it fades out near the edges, and its trail restarts)
      const r = this.tmp.copy(g.pos).sub(this.P)
      let wrapped = false
      for (const ax of ['x', 'y', 'z'] as const) {
        const h = H[ax]
        if (r[ax] > h) { g.pos[ax] -= 2 * h; wrapped = true }
        else if (r[ax] < -h) { g.pos[ax] += 2 * h; wrapped = true }
      }
      if (wrapped) {
        if (g.mode !== 'free') g.mode = 'free'
        this.trails.reset(i, g.pos, this.time.value)
      }
      r.copy(g.pos).sub(this.P)
      const edge = Math.max(Math.abs(r.x) / H.x, Math.abs(r.y) / H.y, Math.abs(r.z) / H.z)
      g.vis = (1 - THREE.MathUtils.smoothstep(edge, 0.7, 0.95)) * g.fade
      const pulse = g.arche === 'drifter' ? 0.8 : g.arche === 'crying' ? 2.2 : 3.5
      const alpha = g.vis * (g.arche === 'drifter' ? 0.75 : 1)
      this.orbs.set(i, g.pos, g.color, g.size, alpha, pulse, g.seed)
      this.trails.update(i, g.pos, this.time.value, g.interval)
      this.trails.style(i, g.color, g.width * (0.7 + g.size * 2), g.maxAge, g.jitter, g.vis * (g.arche === 'sprinter' ? 1.2 : 0.9))
    })

    this.updateVoices(dt)
    this.trails.commit()
    this.orbs.commit()
  }

  dispose() {
    delete (window as unknown as { __echoesState?: unknown }).__echoesState
    this.api?.slots.forEach((sl) => sl.silence())
    this.trails.dispose()
    super.dispose()
  }
}
