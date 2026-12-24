import * as THREE from 'three'
import { World, type WorldContext } from './World'
import { arcaneStore } from '../../state/arcane'
import { appStore } from '../../state/store'
import { SpellGestureTracker } from '../arcane/SpellGestureTracker'
import { RibbonSet, COL, type ArcaneColors } from '../arcane/SpellRibbons'
import { SparkPool, CorePoints, Swarm } from '../arcane/Sparks'
import { WardShield, SHIELD_RADIUS } from '../arcane/WardShield'
import { Floor, MAX_LIGHTS } from '../arcane/Floor'
import type { ArcaneSound, IncomingVoice } from '../../audio/ArcaneScape'
import type { QualityProfile } from '../quality'

/**
 * ARCANE ABYSS
 * The camera glides over an endless obsidian abyss with rune circles. The mouse is a wand: a
 * light ribbon and a swarm of sparks follow the cursor, a sharp swing (or a click) casts a
 * spell. A rare director sends hostile spells towards the camera: parry them with a spell of
 * your own, or hold R / the right mouse button to raise the ward. The view turns when the
 * cursor rests near an edge of the screen; WASD, Space and C fly as in every world.
 */

interface Spell {
  alive: boolean
  enemy: boolean
  pos: THREE.Vector3
  vel: THREE.Vector3
  speed: number
  dist: number
  maxDist: number
  age: number
  ribbon: number
  core: number
  target: Spell | null
  voice: IncomingVoice | null
  fade: number // > 0: dying, the trail fades out
  spin: number
}

const PLAYER_SPELLS = 14
const ENEMY_SPELLS = 4
const rnd = (a: number, b: number) => a + Math.random() * (b - a)

export class ArcaneWorld extends World {
  readonly id = 'arcane' as const
  bloom = { strength: 1.05, radius: 0.6, threshold: 0.55 }
  start = {
    pos: new THREE.Vector3(0, 5.5, 0),
    yaw: 0,
    pitch: -0.12,
    introOffset: new THREE.Vector3(0, 6, 26),
  }
  bounds = { minY: 1.5, maxY: 40 }
  autopilot = { speed: 9, climb: 0, altitude: { base: 5.5, amp: 1.4, period: 45 }, wander: 0.5, pitch: -0.12 }
  moveSpeed = 9
  /** the mouse casts spells here: the cursor stays free (no pointer lock, no mouse look) */
  readonly freeCursor = true

  private colors: ArcaneColors = {
    uPrimary: { value: new THREE.Color() },
    uSecondary: { value: new THREE.Color() },
    uEnemy: { value: new THREE.Color() },
  }
  private sim = { value: 0 }
  private timeScale = 1
  private hitstop = 0
  private floor: Floor
  private ribbons: RibbonSet
  private sparks: SparkPool
  private cores: CorePoints
  private swarm: Swarm
  private shield: WardShield
  private tracker: SpellGestureTracker
  private spells: Spell[] = []
  private nextEnemy = 7
  private api: ArcaneSound | null = null
  private shieldKey = false
  private shieldMouse = false
  private shieldSound = false
  private colorKey = ''
  private P = new THREE.Vector3()
  private F = new THREE.Vector3()
  private R = new THREE.Vector3()
  private U = new THREE.Vector3()
  private cursor = new THREE.Vector3()
  private lag = new THREE.Vector3()
  private inv = new THREE.Quaternion()
  private tmp = new THREE.Vector3()
  private tmp2 = new THREE.Vector3()
  private first = true
  private trailLocal: THREE.Vector3[] = []
  private el: HTMLElement
  private stats = { casts: 0, blooms: 0, enemies: 0, parries: 0, blocks: 0, hits: 0 }

  constructor(ctx: WorldContext) {
    super(ctx)
    this.el = ctx.renderer.domElement
    this.applyColors()
    const low = ctx.quality.level === 'low'
    this.floor = new Floor(this.colors, this.sim, this.shared, low ? 900 : 2200)
    this.ribbons = new RibbonSet(1 + PLAYER_SPELLS + ENEMY_SPELLS, 36, this.colors, this.shared)
    this.sparks = new SparkPool(low ? 5000 : 9000, this.colors, this.shared, this.sim)
    this.cores = new CorePoints(1 + PLAYER_SPELLS + ENEMY_SPELLS, this.colors, this.shared, this.sim)
    this.swarm = new Swarm(low ? 120 : 260, this.colors, this.shared, this.sim)
    this.shield = new WardShield(this.colors, this.sim, this.shared)
    this.scene.add(this.floor.mesh, this.floor.motes, this.ribbons.mesh, this.sparks.points, this.cores.points, this.swarm.points, this.shield.mesh, this.shield.flash)

    for (let i = 0; i < PLAYER_SPELLS + ENEMY_SPELLS; i++) {
      this.spells.push({
        alive: false, enemy: i >= PLAYER_SPELLS, pos: new THREE.Vector3(), vel: new THREE.Vector3(), speed: 0, dist: 0, maxDist: 0,
        age: 0, ribbon: 1 + i, core: 1 + i, target: null, voice: null, fade: 0, spin: 0,
      })
    }

    this.tracker = new SpellGestureTracker(this.el)
    // the glowing wand point replaces the system cursor over the scene
    this.el.style.cursor = 'none'
    // test hook (counters only)
    ;(window as unknown as { __arcaneState?: () => unknown }).__arcaneState = () => ({ ...this.stats, alive: this.spells.filter((x) => x.alive).map((x) => (x.enemy ? 'E' : 'P')).join('') })
    this.el.addEventListener('pointerdown', this.onDown)
    window.addEventListener('pointerup', this.onUp)
    this.el.addEventListener('contextmenu', this.onContext)
    window.addEventListener('keydown', this.onKey)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
  }

  // ---------------- input ----------------
  private onDown = (e: PointerEvent) => {
    if (e.button === 0) this.tracker.click()
    if (e.button === 2) this.shieldMouse = true
  }
  private onUp = (e: PointerEvent) => {
    if (e.button === 2) this.shieldMouse = false
  }
  private onContext = (e: Event) => e.preventDefault()
  private onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return
    if (e.code === 'KeyR') this.shieldKey = true
  }
  private onKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'KeyR') this.shieldKey = false
  }
  private onBlur = () => {
    this.shieldKey = false
    this.shieldMouse = false
  }

  setDensity(_d: number) {}
  setQuality(_q: QualityProfile) {}

  setRenderSize(w: number, h: number) {
    this.ribbons.halfRes.value.set(w / 2, h / 2)
  }

  // ---------------- colours ----------------
  private applyColors() {
    const s = arcaneStore.get()
    const key = s.primary + s.secondary
    if (key === this.colorKey) return
    this.colorKey = key
    this.colors.uPrimary.value.set(s.primary)
    this.colors.uSecondary.value.set(s.secondary)
    // hostile spells always contrast with the player's colour: crimson, or a cold white against red magic
    const hsl = { h: 0, s: 0, l: 0 }
    this.colors.uPrimary.value.getHSL(hsl)
    const reddish = hsl.s > 0.3 && (hsl.h < 0.07 || hsl.h > 0.92)
    this.colors.uEnemy.value.set(reddish ? '#d6e8ff' : '#ff2340')
  }

  // ---------------- spells ----------------
  private camRel(p: THREE.Vector3) {
    return this.tmp2.copy(p).sub(this.P).applyQuaternion(this.inv)
  }

  private burst(at: THREE.Vector3, count: number, speed: number, color: number, life = 0.9, size = 0.09) {
    const t = this.sim.value
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize().multiplyScalar(speed * rnd(0.3, 1))
      this.sparks.emit(at, v, t, life * rnd(0.6, 1.2), size * rnd(0.6, 1.3), Math.random() < 0.25 ? COL.white : color)
    }
  }

  private ring(at: THREE.Vector3, dir: THREE.Vector3, count: number, speed: number, color: number) {
    const t = this.sim.value
    const t1 = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize()
    const t2 = new THREE.Vector3().crossVectors(dir, t1)
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2
      const v = t1.clone().multiplyScalar(Math.cos(a)).addScaledVector(t2, Math.sin(a)).multiplyScalar(speed * rnd(0.85, 1.1))
      this.sparks.emit(at, v, t, rnd(1, 1.6), rnd(0.08, 0.14), i % 3 === 0 ? COL.secondary : color)
    }
  }

  private nearestEnemy(maxD: number): Spell | null {
    let best: Spell | null = null
    let bd = maxD
    for (const s of this.spells) {
      if (!s.alive || !s.enemy) continue
      const d = s.pos.distanceTo(this.P)
      if (d < bd && this.tmp.copy(s.pos).sub(this.P).normalize().dot(this.F) > 0.2) {
        bd = d
        best = s
      }
    }
    return best
  }

  private cast(dirX: number, dirY: number, power: number) {
    const s = this.spells.find((x) => !x.enemy && !x.alive && x.fade <= 0)
    if (!s) return
    const origin = this.P.clone().addScaledVector(this.F, 1.6).addScaledVector(this.U, -0.55)
    // aim along the view, bent a little towards the swing, or towards the cursor for a click
    const dir = this.F.clone()
    if (dirX === 0 && dirY === 0) dir.copy(this.cursor).sub(origin).normalize().lerp(this.F, 0.3).normalize()
    else dir.addScaledVector(this.R, dirX * 0.28).addScaledVector(this.U, dirY * 0.22).normalize()
    s.alive = true
    s.pos.copy(origin)
    s.speed = 140 + 30 * power
    s.vel.copy(dir).multiplyScalar(s.speed)
    s.dist = 0
    s.maxDist = rnd(150, 300)
    s.age = 0
    s.fade = 0
    s.spin = rnd(0, 6.28)
    // a counter-swing at an incoming spell aims straight at it
    s.target = this.nearestEnemy(60)
    this.ribbons.start(s.ribbon, s.pos, COL.primary, 0.22 + 0.08 * power, 1.4, 0.22, this.sim.value)
    this.burst(origin, 26, 6, COL.primary, 0.5, 0.07)
    this.api?.cast(power, dirX * 0.6)
    this.stats.casts++
  }

  private spawnEnemy() {
    const s = this.spells.find((x) => x.enemy && !x.alive && x.fade <= 0)
    if (!s) return
    s.alive = true
    s.pos.copy(this.P).addScaledVector(this.F, rnd(100, 140)).addScaledVector(this.R, rnd(-45, 45)).addScaledVector(this.U, rnd(-3, 14))
    s.pos.y = Math.max(3, s.pos.y)
    s.speed = rnd(30, 40)
    s.vel.copy(this.P).sub(s.pos).normalize().multiplyScalar(s.speed)
    s.age = 0
    s.fade = 0
    s.dist = 0
    s.spin = rnd(0, 6.28)
    s.target = null
    this.ribbons.start(s.ribbon, s.pos, COL.enemy, 0.3, 1.2, 0.45, this.sim.value)
    s.voice = this.api?.incoming() ?? null
    this.stats.enemies++
  }

  private kill(s: Spell) {
    s.alive = false
    s.fade = 0.35
    s.voice?.stop()
    s.voice = null
    this.cores.hide(s.core)
  }

  private parry(e: Spell, p: Spell | null, at: THREE.Vector3) {
    this.hitstop = 0.06
    this.burst(at, 120, 26, COL.primary, 1.1, 0.12)
    this.burst(at, 50, 18, COL.enemy, 0.8, 0.1)
    this.ring(at, this.F, 60, 16, COL.white)
    this.shield.screenFlash(new THREE.Color(1, 0.95, 0.9), 0.18)
    this.kill(e)
    if (p) this.kill(p)
    this.api?.parry(this.camRel(at))
    this.stats.parries++
  }

  private block(e: Spell) {
    const at = this.shield.hit(e.pos, this.ctx.camera, this.sim.value)
    this.hitstop = 0.045
    this.burst(at, 90, 14, COL.primary, 0.9, 0.1)
    this.burst(at, 30, 10, COL.enemy, 0.6, 0.08)
    this.kill(e)
    this.api?.block(this.camRel(at))
    this.stats.blocks++
  }

  private bloomOut(s: Spell) {
    this.ring(s.pos, s.vel.clone().normalize(), 90, 18, COL.primary)
    this.burst(s.pos, 50, 8, COL.secondary, 1.3, 0.1)
    this.api?.bloom(this.camRel(s.pos))
    this.stats.blooms++
    this.kill(s)
  }

  // ---------------- frame ----------------
  update(dt: number, time: number, camera: THREE.PerspectiveCamera) {
    super.update(dt, time, camera)
    const st = arcaneStore.get()
    this.applyColors()
    this.api = this.ctx.arcaneSound?.() ?? null
    this.api?.volume(st.volume)

    // hitstop: a short slow motion accent on a parry or a block
    this.hitstop -= dt
    this.timeScale += ((this.hitstop > 0 ? 0.06 : 1) - this.timeScale) * (this.hitstop > 0 ? 1 : 1 - Math.exp(-dt * 18))
    const sdt = dt * this.timeScale
    this.sim.value += sdt

    this.P.copy(camera.position)
    camera.getWorldDirection(this.F)
    this.R.set(1, 0, 0).applyQuaternion(camera.quaternion)
    this.U.set(0, 1, 0).applyQuaternion(camera.quaternion)
    this.inv.copy(camera.quaternion).invert()

    // the wand: the cursor as a point in front of the camera
    this.tracker.sensitivity = st.sensitivity
    const castNow = this.tracker.update(dt, time)
    const g = this.tracker.g
    // the mouse is a wand here, so the view turns when the cursor rests near an edge of the screen
    const edge = (v: number) => Math.sign(v) * THREE.MathUtils.smoothstep(Math.abs(v), 0.72, 0.97)
    const ex = edge(g.ndcX)
    const ey = edge(g.ndcY)
    if (ex !== 0 || ey !== 0) this.ctx.look?.(-ex * 1.3 * dt, ey * 0.8 * dt)
    this.cursor.set(g.ndcX, g.ndcY, 0.5).unproject(camera).sub(this.P).normalize().multiplyScalar(9).add(this.P)
    if (this.first) {
      this.lag.copy(this.cursor)
      this.ribbons.start(0, this.cursor, COL.primary, 0.05, 0.3, 0.32, this.sim.value)
      this.first = false
    }
    this.lag.lerp(this.cursor, 1 - Math.exp(-dt * 6))
    const e = g.energy
    const rb = this.ribbons.ribbons[0]
    rb.width = 0.035 + 0.1 * e
    rb.intensity = 0.25 + 1.3 * e
    // the wand trail lives in camera space: it shows the gesture, not the flight
    const loc = this.tmp.copy(this.cursor).sub(this.P).applyQuaternion(this.inv)
    this.trailLocal.unshift(loc.clone())
    if (this.trailLocal.length > this.ribbons.n) this.trailLocal.pop()
    this.ribbons.push(0, this.cursor, this.sim.value)
    rb.pts.forEach((p, k) => {
      const l = this.trailLocal[Math.min(k, this.trailLocal.length - 1)]
      p.copy(l).applyQuaternion(camera.quaternion).add(this.P)
    })
    this.swarm.u.uCenter.value.copy(this.cursor)
    this.swarm.u.uLag.value.copy(this.lag)
    this.swarm.u.uEnergy.value = e
    this.cores.set(0, this.cursor, 0.12 + 0.25 * e, COL.primary, 0.35 + 0.9 * e)
    const emitN = Math.floor(e * 4 + Math.random())
    for (let i = 0; i < emitN; i++) {
      const v = new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(0.8 + 2 * e)
      this.sparks.emit(this.cursor, v, this.sim.value, rnd(0.4, 0.9), rnd(0.03, 0.06), Math.random() < 0.3 ? COL.secondary : COL.primary)
    }
    this.api?.gesture(e)
    if (castNow) this.cast(castNow.dirX, castNow.dirY, castNow.power)

    // the ward
    const shieldOn = this.shieldKey || this.shieldMouse
    this.shield.active = shieldOn
    this.shield.update(camera, dt)
    if (shieldOn !== this.shieldSound) {
      this.shieldSound = shieldOn
      this.api?.shield(shieldOn)
    }
    this.floor.u.uShield.value = this.shield.level

    // the director: rare hostile spells (never in relax mode)
    const freq = appStore.get().relax ? 0 : st.enemies
    if (freq > 0) {
      this.nextEnemy -= dt
      const active = this.spells.filter((s) => s.enemy && s.alive).length
      if (this.nextEnemy <= 0) {
        if (active < Math.min(ENEMY_SPELLS, 1 + Math.floor(freq))) this.spawnEnemy()
        this.nextEnemy = rnd(5, 10) / freq
      }
    } else this.nextEnemy = Math.max(this.nextEnemy, 4)

    // spells
    const lights = this.floor.lights
    let li = 0
    lights.forEach((l) => (l.w = 0))
    for (const s of this.spells) {
      if (s.fade > 0) {
        s.fade -= dt
        const r = this.ribbons.ribbons[s.ribbon]
        r.intensity *= Math.exp(-dt * 10)
        if (s.fade <= 0) this.ribbons.stop(s.ribbon)
        continue
      }
      if (!s.alive) continue
      s.age += sdt
      if (s.enemy) {
        // homing towards the camera
        const want = this.tmp.copy(this.P).addScaledVector(this.F, 1.2).sub(s.pos).normalize().multiplyScalar(s.speed)
        s.vel.lerp(want, 1 - Math.exp(-sdt * 1.3)).setLength(s.speed)
      } else if (s.target) {
        if (!s.target.alive) s.target = null
        else {
          const want = this.tmp.copy(s.target.pos).sub(s.pos).normalize().multiplyScalar(s.speed)
          s.vel.lerp(want, 1 - Math.exp(-sdt * 9)).setLength(s.speed)
        }
      }
      s.pos.addScaledVector(s.vel, sdt)
      s.dist += s.speed * sdt
      this.ribbons.push(s.ribbon, s.pos, this.sim.value)
      // the spiral of sparks around the flight path
      const dir = this.tmp.copy(s.vel).normalize()
      const t1 = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize()
      const t2 = new THREE.Vector3().crossVectors(dir, t1)
      s.spin += sdt * (s.enemy ? 14 : 22)
      for (let k = 0; k < 2; k++) {
        const a = s.spin + k * Math.PI
        const off = t1.clone().multiplyScalar(Math.cos(a)).addScaledVector(t2, Math.sin(a))
        const o = s.pos.clone().addScaledVector(off, s.enemy ? 0.45 : 0.35)
        this.sparks.emit(o, off.multiplyScalar(2.5).addScaledVector(dir, -4), this.sim.value, rnd(0.35, 0.7), rnd(0.05, 0.09), s.enemy ? COL.enemy : k ? COL.secondary : COL.primary)
      }
      const flick = s.enemy ? 0.75 + 0.25 * Math.sin(s.age * 40) : 1
      this.cores.set(s.core, s.pos, s.enemy ? 0.75 : 0.6, s.enemy ? COL.enemy : COL.primary, flick)
      this.ribbons.ribbons[s.ribbon].intensity = s.enemy ? 1.0 * flick : 1.4
      if (li < MAX_LIGHTS) {
        lights[li].set(s.pos.x, s.pos.y, s.pos.z, s.enemy ? 2.5 : 3)
        this.floor.lightCols[li].copy(s.enemy ? this.colors.uEnemy.value : this.colors.uPrimary.value)
        li++
      }

      if (s.enemy) {
        const d = s.pos.distanceTo(this.P)
        s.voice?.update(this.camRel(s.pos), 1 - d / 130)
        // a spell of ours meets it: parry
        let parried = false
        for (const p of this.spells) {
          if (p.enemy || !p.alive) continue
          if (p.pos.distanceTo(s.pos) < 3.4 + (p.target === s ? 2 : 0)) {
            this.parry(s, p, s.pos.clone().lerp(p.pos, 0.5))
            parried = true
            break
          }
        }
        if (parried) continue
        if (this.shield.level > 0.5 && d < SHIELD_RADIUS + 0.5 && this.shield.covers(s.pos, camera)) {
          this.block(s)
          continue
        }
        if (d < 1.3) {
          // it got through
          this.shield.screenFlash(this.colors.uEnemy.value, 0.55)
          this.api?.hit()
          this.stats.hits++
          this.kill(s)
          continue
        }
        if (this.tmp.copy(s.pos).sub(this.P).dot(this.F) < -6 || s.age > 12) this.kill(s)
      } else if (s.dist > s.maxDist) {
        this.bloomOut(s)
      }
    }
    if (li < MAX_LIGHTS && e > 0.05) {
      lights[li].set(this.cursor.x, this.cursor.y, this.cursor.z, 1.5 * e)
      this.floor.lightCols[li].copy(this.colors.uPrimary.value)
    }

    this.floor.update(this.P)
    this.ribbons.commit(this.sim.value)
    this.sparks.commit()
    this.cores.commit()
  }

  dispose() {
    delete (window as unknown as { __arcaneState?: unknown }).__arcaneState
    this.el.style.cursor = ''
    this.tracker.dispose()
    this.el.removeEventListener('pointerdown', this.onDown)
    window.removeEventListener('pointerup', this.onUp)
    this.el.removeEventListener('contextmenu', this.onContext)
    window.removeEventListener('keydown', this.onKey)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    for (const s of this.spells) s.voice?.stop()
    this.api?.shield(false)
    this.api?.gesture(0)
    super.dispose()
  }
}
