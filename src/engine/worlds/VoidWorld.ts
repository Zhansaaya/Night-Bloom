import * as THREE from 'three'
import { World, type WorldContext } from './World'
import { voidStore } from '../../state/void'
import { silentVoice, type StepKind, type VoidSound, type VoidVoice } from '../../audio/VoidScape'

/**
 * THE VOID
 * An endless living darkness. The screen stays completely black: nothing is ever drawn.
 * Creatures live in an invisible 3D world around the listener and exist only as spatial
 * sound: footsteps that run past, breathing behind the ear, whispers, scraping, wings overhead.
 * A small "director" keeps long silences between encounters; every creature reacts to where
 * the player looks, how they move and how close they come.
 */

type Kind = 'runner' | 'watcher' | 'stalker' | 'flyer' | 'circler' | 'approach' | 'behind' | 'whispers' | 'call' | 'scrape'

interface Creature {
  kind: Kind
  major: boolean
  pos: THREE.Vector3
  voice: VoidVoice
  extra: VoidVoice[]
  age: number
  life: number
  state: string
  t: number
  stepT: number
  look: number
  n: number
  v: THREE.Vector3
  a: THREE.Vector3
  b: THREE.Vector3
  f: number[]
  done: boolean
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)]

export class VoidWorld extends World {
  readonly id = 'void' as const
  bloom = { strength: 0, radius: 0.5, threshold: 1 }
  start = {
    pos: new THREE.Vector3(0, 1.7, 0),
    yaw: 0,
    pitch: 0,
    introOffset: new THREE.Vector3(0, 0, 3),
  }
  bounds = { minY: 1.7, maxY: 80 }
  autopilot = { speed: 1.25, climb: 0, wander: 0.9, pitch: 0 }
  moveSpeed = 3.2
  /** nothing is ever rendered: the engine just clears the screen to black */
  blackout = true

  private creatures: Creature[] = []
  private silence = rnd(8, 13)
  private cooldown: Partial<Record<Kind, number>> = {}
  private clock = 0
  private api: VoidSound | null = null
  private P = new THREE.Vector3()
  private F = new THREE.Vector3(0, 0, -1)
  private Fh = new THREE.Vector3(0, 0, -1)
  private Rh = new THREE.Vector3(1, 0, 0)
  private up = new THREE.Vector3(0, 1, 0)
  private prevP = new THREE.Vector3()
  private prevYaw = 0
  private speed = 0
  private vel = new THREE.Vector3()
  private stepDist = 0
  private playerStepped = false
  private startled = false
  private startleCool = 0
  private tensionT = 0
  private first = true
  private tmpLift = new THREE.Vector3()

  constructor(ctx: WorldContext) {
    super(ctx)
    this.scene.background = new THREE.Color(0x000000)
    // test hook: what is out there (for automated checks only; nothing is ever shown)
    ;(window as unknown as { __voidState?: () => unknown }).__voidState = () => ({
      sound: !!this.api,
      silence: Math.round(this.silence),
      creatures: this.creatures.map((c) => `${c.kind}:${c.state}:${Math.round(this.distH(c.pos))}m`),
    })
  }

  setDensity(_d: number) {}

  // ---------------- helpers ----------------
  private voice(): VoidVoice {
    return this.api ? this.api.voice() : silentVoice()
  }

  private dir(pos: THREE.Vector3) {
    return new THREE.Vector3().subVectors(pos, this.P).normalize()
  }

  private looking(pos: THREE.Vector3, deg: number) {
    return this.F.dot(this.dir(pos)) > Math.cos(THREE.MathUtils.degToRad(deg))
  }

  private distH(pos: THREE.Vector3) {
    return Math.hypot(pos.x - this.P.x, pos.z - this.P.z)
  }

  /** a horizontal direction at an angle (radians) from where the player faces */
  private around(angle: number) {
    return this.Fh.clone().multiplyScalar(Math.cos(angle)).addScaledVector(this.Rh, Math.sin(angle))
  }

  private spawn(kind: Kind, major: boolean, pos: THREE.Vector3, life: number): Creature {
    const c: Creature = {
      kind, major, pos, voice: this.voice(), extra: [], age: 0, life, state: 'start', t: 0, stepT: 0, look: 0, n: 0,
      v: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), f: [], done: false,
    }
    c.voice.setPos(c.pos)
    this.creatures.push(c)
    this.cooldown[kind] = this.clock
    return c
  }

  /** move horizontally and take steps at the right rhythm */
  private walk(c: Creature, dir: THREE.Vector3, speed: number, dt: number, kind: StepKind, interval: number, gain: number): boolean {
    c.pos.addScaledVector(dir, speed * dt)
    c.stepT += dt
    if (c.stepT >= interval) {
      c.stepT -= interval * rnd(0.9, 1.1)
      c.voice.step(kind, gain)
      return true
    }
    return false
  }

  private flee(c: Creature) {
    c.state = 'flee'
    c.t = 0
    const away = this.dir(c.pos)
    away.y = 0
    away.normalize().applyAxisAngle(this.up, rnd(-0.6, 0.6))
    c.v.copy(away)
    c.stepT = 0.2
  }

  // ---------------- the director ----------------
  private chooseEncounter() {
    const s = voidStore.get()
    const cd = 55 / s.frequency
    const w: [Kind, number][] = [
      ['runner', 3],
      ['watcher', 2],
      ['stalker', 1.6 * s.activity],
      ['flyer', 1.4],
      ['circler', s.events ? 1.3 : 0],
      ['approach', s.events ? 1.5 * s.activity : 0],
      ['behind', s.events ? 1 : 0],
      ['whispers', s.events ? 0.8 : 0],
    ]
    const avail = w.filter(([k, x]) => x > 0 && this.clock - (this.cooldown[k] ?? -1e9) > cd)
    const list = avail.length ? avail : w.filter(([, x]) => x > 0)
    const sum = list.reduce((a, [, x]) => a + x, 0)
    let r = Math.random() * sum
    for (const [k, x] of list) {
      r -= x
      if (r <= 0) return k
    }
    return list[0][0]
  }

  private begin(kind: Kind) {
    const s = voidStore.get()
    const sp = s.speed
    this.api?.duck(rnd(3, 6))
    switch (kind) {
      case 'runner': {
        const mode = pick(['side', 'side', 'behind', 'cross'])
        const side = Math.random() < 0.5 ? -1 : 1
        let C: THREE.Vector3
        let D: THREE.Vector3
        if (mode === 'side') {
          C = this.P.clone().addScaledVector(this.Rh, side * rnd(2.5, 5)).addScaledVector(this.Fh, rnd(-2, 6))
          D = this.Fh.clone().multiplyScalar(rnd(-0.6, 0.6)).addScaledVector(this.Rh, -side).normalize()
        } else if (mode === 'behind') {
          C = this.P.clone().addScaledVector(this.Fh, -rnd(2.2, 4))
          D = this.Rh.clone().multiplyScalar(side).addScaledVector(this.Fh, rnd(-0.3, 0.3)).normalize()
        } else {
          C = this.P.clone().addScaledVector(this.Fh, rnd(5, 9))
          D = this.Rh.clone().multiplyScalar(side).addScaledVector(this.Fh, rnd(-0.25, 0.25)).normalize()
        }
        C.y = 0.6
        const c = this.spawn('runner', true, C.clone().addScaledVector(D, -28), 30)
        c.a.copy(C)
        c.v.copy(D)
        c.f = [rnd(6.8, 8.8) * sp]
        break
      }
      case 'watcher': {
        const ang = Math.random() < 0.7 ? rnd(-1.2, 1.2) : rnd(0, Math.PI * 2)
        const pos = this.P.clone().addScaledVector(this.around(ang), rnd(14, 26))
        pos.y = 1.4
        const c = this.spawn('watcher', true, pos, rnd(25, 50))
        c.t = rnd(2, 5)
        break
      }
      case 'stalker': {
        const pos = this.P.clone().addScaledVector(this.Fh, -rnd(16, 20)).addScaledVector(this.Rh, rnd(-4, 4))
        pos.y = 0.6
        const c = this.spawn('stalker', true, pos, rnd(45, 80))
        c.state = 'follow'
        c.f = [rnd(6, 11), rnd(5, 9)]
        break
      }
      case 'flyer': {
        const a = rnd(0, Math.PI * 2)
        const d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a))
        const from = this.P.clone().addScaledVector(d, 30)
        from.y = rnd(8, 14)
        const to = this.P.clone().addScaledVector(d, -30).addScaledVector(new THREE.Vector3(-d.z, 0, d.x), rnd(-8, 8))
        to.y = rnd(6, 13)
        const dur = from.distanceTo(to) / (rnd(10, 13) * sp)
        const c = this.spawn('flyer', true, from.clone(), dur)
        c.a.copy(from)
        c.b.copy(to)
        c.f = [rnd(0.6, 1.3), rnd(0.8, 1.7), rnd(0.5, 1.2), rnd(0.3, 0.7)]
        c.voice.wings(0.9, dur)
        break
      }
      case 'circler': {
        const r = rnd(5, 7.5)
        const ang = rnd(0, Math.PI * 2)
        const c = this.spawn('circler', true, this.P.clone(), 60)
        c.f = [r, ang, Math.random() < 0.5 ? -1 : 1, rnd(1, 1.6) * Math.PI * 2]
        break
      }
      case 'approach': {
        const ang = Math.random() < 0.6 ? Math.PI + rnd(-0.7, 0.7) : rnd(0, Math.PI * 2)
        const pos = this.P.clone().addScaledVector(this.around(ang), 28)
        pos.y = 0.6
        const c = this.spawn('approach', true, pos, 70)
        c.state = 'come'
        break
      }
      case 'behind': {
        const pos = this.P.clone().addScaledVector(this.Fh, -3).addScaledVector(this.Rh, rnd(-1.2, 1.2))
        pos.y = 0.5
        const c = this.spawn('behind', true, pos, 4)
        c.stepT = 0.2
        break
      }
      case 'whispers': {
        const c = this.spawn('whispers', true, this.P.clone(), 6)
        for (let i = 0; i < 3; i++) {
          const v = this.voice()
          const p = this.P.clone().addScaledVector(this.around(rnd(0, Math.PI * 2)), rnd(2.2, 4))
          p.y = rnd(1.3, 2.2)
          v.setPos(p)
          c.extra.push(v)
          c.f.push(i * rnd(0.5, 0.9))
        }
        break
      }
      default:
        break
    }
  }

  /** background sounds that may happen during the silence too */
  private background(kind: 'call' | 'scrape') {
    if (kind === 'call') {
      const p = this.P.clone().addScaledVector(this.around(rnd(0, Math.PI * 2)), rnd(60, 95))
      p.y = 2
      const c = this.spawn('call', false, p, 8)
      c.voice.call(0.8)
    } else {
      const p = this.P.clone().addScaledVector(this.around(rnd(0, Math.PI * 2)), rnd(10, 24))
      p.y = 0.4
      const c = this.spawn('scrape', false, p, 7)
      c.f = [Math.floor(rnd(1, 3.99))]
      c.t = 0
    }
  }

  // ---------------- creatures ----------------
  private tick(c: Creature, dt: number) {
    const s = voidStore.get()
    const sp = s.speed
    const g = 1
    c.age += dt
    c.t += dt
    const d = this.distH(c.pos)
    const toPlayer = new THREE.Vector3(this.P.x - c.pos.x, 0, this.P.z - c.pos.z).normalize()

    // anything that flees runs until it is far away
    if (c.state === 'flee') {
      this.walk(c, c.v, 6.8 * sp, dt, 'run', 0.27 / sp, g)
      if (d > 30 || c.t > 8) c.done = true
      return
    }
    if (c.state === 'retreat') {
      this.walk(c, c.v, 1.3 * sp, dt, 'walk', 0.62, g * 0.7)
      if (c.t > 4) c.done = true
      return
    }
    if (c.state === 'gone') {
      if (c.t > 0.6) c.done = true
      return
    }

    switch (c.kind) {
      case 'runner': {
        this.walk(c, c.v, c.f[0], dt, 'run', 0.26 / sp, g)
        if (d < 6 && c.n === 0) {
          c.n = 1
          c.voice.breath(0.95, 0.8)
        }
        if (new THREE.Vector3().subVectors(c.pos, c.a).dot(c.v) > 32) c.done = true
        break
      }
      case 'watcher': {
        if (c.state === 'steps') break
        // motionless; only the faintest signs that something stands there
        if (c.t > 0) {
          c.t = -rnd(5, 10)
          const r = Math.random()
          if (r < 0.35) c.voice.breath(0.25, 0.25)
          else if (r < 0.6) c.voice.click(0.35)
          else if (r < 0.8) c.voice.whisper(0.1, rnd(0.8, 1.6))
          else c.voice.step('creep', 0.35)
        }
        if (this.looking(c.pos, 14)) c.look += dt
        else c.look = Math.max(0, c.look - dt * 0.5)
        if (c.look > 1.3 + c.n || this.startled) {
          const r = Math.random()
          if (r < 0.5 || this.startled) {
            c.voice.inhale(0.55)
            c.state = 'gone'
          } else if (r < 0.85) {
            c.v.copy(toPlayer).negate()
            c.state = 'retreat'
          } else {
            // it comes three steps closer, then nothing
            c.state = 'steps'
            c.n = 0
          }
          c.t = 0
        }
        if (c.state === 'steps') break
        if (d < 9) this.flee(c)
        if (c.age > c.life) c.done = true
        break
      }
      case 'stalker': {
        const looked = this.looking(c.pos, 35)
        if (c.state === 'follow') {
          if (looked || this.startled) {
            c.state = 'frozen'
            c.t = 0
            break
          }
          // the player runs straight at it
          if (this.vel.dot(new THREE.Vector3().subVectors(c.pos, this.P).setY(0).normalize()) > 2.2) {
            this.flee(c)
            break
          }
          const D = c.f[0]
          if (this.speed > 0.3) {
            // follows at the player's pace, its steps echo the player's steps
            if (d > D + 0.5) c.pos.addScaledVector(toPlayer, Math.min(this.speed * 1.1 + 0.5, 4.5) * sp * dt)
            if (this.playerStepped) c.f[2] = rnd(0.12, 0.3)
            c.n = Math.floor(rnd(1, 3))
          } else if (c.n > 0) {
            // the player stopped... it takes one or two more steps
            c.stepT += dt
            if (c.stepT > 0.55) {
              c.stepT = 0
              c.n--
              c.pos.addScaledVector(toPlayer, 0.6)
              c.voice.step('walk', g * 0.8)
            }
          } else {
            // creeping closer while nobody watches
            c.stepT += dt
            if (c.stepT > rnd(1.3, 2.4)) {
              c.stepT = 0
              c.pos.addScaledVector(toPlayer, 0.5)
              c.f[0] = Math.max(2.3, c.f[0] - 0.5 * s.activity)
              c.voice.step('creep', g * 0.7)
            }
          }
          if (c.f[2] !== undefined && c.f[2] > 0) {
            c.f[2] -= dt
            if (c.f[2] <= 0) c.voice.step('walk', g * 0.75)
          }
          c.f[1] -= dt
          if (c.f[1] <= 0 && d < 10) {
            c.f[1] = rnd(6, 10)
            c.voice.breath(0.6, 0.45)
          }
          if (d < 2.6) {
            c.state = 'close'
            c.t = 0
            c.voice.breath(1, 0.95)
          }
        } else if (c.state === 'frozen') {
          if (looked) {
            c.look += dt
            if (c.look > 3.5) {
              c.v.copy(toPlayer).negate()
              c.state = 'retreat'
              c.t = 0
            }
          } else if (c.t > 1.5) {
            c.state = 'follow'
            c.look = 0
            c.voice.step('creep', g * 0.6)
          }
        } else if (c.state === 'close') {
          if (c.t > 1.7) this.flee(c)
        }
        if (c.age > c.life && c.state !== 'flee') {
          c.v.copy(toPlayer).negate()
          c.state = 'retreat'
          c.t = 0
        }
        break
      }
      case 'flyer': {
        const u = Math.min(1, c.age / c.life)
        const T = c.age
        c.pos.lerpVectors(c.a, c.b, u)
        c.pos.x += Math.sin(T * c.f[0] * 2.3) * 3 + Math.sin(T * 5.1) * 0.6
        c.pos.y += Math.sin(T * c.f[1] * 1.7) * 1.8
        c.pos.z += Math.cos(T * c.f[2] * 2.1) * 3
        if (c.n === 0 && u > c.f[3]) {
          c.n = 1
          c.voice.click(0.4)
        }
        if (u >= 1) c.done = true
        break
      }
      case 'circler': {
        const [r, , dirSign, total] = c.f
        const angSpeed = (1.5 * sp) / r
        c.f[1] += angSpeed * dirSign * dt
        c.n += angSpeed * dt
        const p = new THREE.Vector3(this.P.x + Math.cos(c.f[1]) * r, 0.5, this.P.z + Math.sin(c.f[1]) * r)
        c.stepT += dt
        if (c.stepT > 0.56 / sp) {
          c.stepT = 0
          c.voice.step('walk', g * 0.8)
        }
        c.pos.copy(p)
        if (this.looking(c.pos, 22) && c.age > 2) {
          // it stops the moment you turn towards it
          c.state = 'gone'
          c.t = -1.5
          if (Math.random() < 0.4) c.voice.breath(0.4, 0.35)
        }
        if (c.n > total) c.state = 'gone'
        break
      }
      case 'approach': {
        if (c.state === 'come') {
          this.walk(c, toPlayer, 1.4 * sp, dt, 'walk', 0.62 / sp, g * 0.85)
          if (d < 4.5 || (d < 15 && this.looking(c.pos, 25))) {
            c.state = 'hold'
            c.t = 0
          }
        } else if (c.state === 'hold') {
          if (c.n === 0 && c.t > 2.4) {
            c.n = 1
            c.voice.breath(0.7, 0.7)
          }
          if (c.t > 4) this.flee(c)
        }
        break
      }
      case 'behind': {
        if (c.n < 3) {
          if (this.walk(c, toPlayer, 1.4, dt, 'walk', 0.24, g * 0.9)) c.n++
        } else c.done = true
        break
      }
      case 'whispers': {
        c.extra.forEach((v, i) => {
          if (c.f[i] >= 0 && c.age >= c.f[i]) {
            c.f[i] = -1
            v.whisper(0.2, rnd(1.6, 2.8))
          }
        })
        if (c.age > c.life) c.done = true
        break
      }
      case 'scrape': {
        if (c.t > 0 && c.f[0] > 0) {
          c.f[0]--
          c.voice.scrape(0.65)
          c.t = -rnd(1.5, 3)
        }
        if (c.age > c.life) c.done = true
        break
      }
      case 'call':
        if (c.age > c.life) c.done = true
        break
    }
    // "steps" state of the watcher: three slow steps towards the player, then silence
    if (c.state === 'steps') {
      c.stepT += dt
      if (c.stepT > 0.9) {
        c.stepT = 0
        c.pos.addScaledVector(toPlayer, 0.6)
        c.voice.step('creep', g * 0.7)
        if (++c.n >= 3) {
          c.state = 'gone'
          c.t = -1
        }
      }
    }
  }

  // ---------------- frame ----------------
  update(dt: number, time: number, camera: THREE.PerspectiveCamera) {
    super.update(dt, time, camera)
    const s = voidStore.get()
    this.clock += dt
    this.api = this.ctx.voidSound?.() ?? null

    // where the listener is and where it looks
    this.P.copy(camera.position)
    camera.getWorldDirection(this.F)
    this.Fh.set(this.F.x, 0, this.F.z)
    if (this.Fh.lengthSq() < 1e-6) this.Fh.set(0, 0, -1)
    this.Fh.normalize()
    this.Rh.set(-this.Fh.z, 0, this.Fh.x)
    const up = this.up.set(0, 1, 0).applyQuaternion(camera.quaternion)
    if (this.first) {
      this.prevP.copy(this.P)
      this.first = false
    }

    // how the player moves: speed, sudden turns, own footsteps
    const move = new THREE.Vector3().subVectors(this.P, this.prevP).setY(0)
    const inst = dt > 0 ? move.length() / dt : 0
    const newVel = dt > 0 ? move.clone().divideScalar(dt) : new THREE.Vector3()
    const accel = dt > 0 ? newVel.distanceTo(this.vel) / dt : 0
    this.vel.lerp(newVel, 1 - Math.exp(-dt * 8))
    this.speed += (inst - this.speed) * (1 - Math.exp(-dt * 8))
    const yaw = Math.atan2(-this.F.x, -this.F.z)
    let dy = yaw - this.prevYaw
    dy = Math.atan2(Math.sin(dy), Math.cos(dy))
    const turnRate = dt > 0 ? Math.abs(dy) / dt : 0
    this.prevYaw = yaw
    this.prevP.copy(this.P)
    this.startleCool -= dt
    this.startled = false
    if (this.startleCool <= 0 && (turnRate > 3.2 || accel > 14)) {
      this.startled = true
      this.startleCool = 2
    }
    this.playerStepped = false
    if (this.speed > 0.35 && this.P.y < 2.4) {
      this.stepDist += inst * dt
      const stride = this.speed > 4 ? 1.3 : 0.78
      if (this.stepDist >= stride) {
        this.stepDist = 0
        this.playerStepped = true
        if (s.steps) this.api?.playerStep(Math.min(1, 0.5 + this.speed * 0.12))
      }
    } else this.stepDist = 0.5

    if (this.api) {
      this.api.listener(this.P, this.F, up)
      this.api.levels(s.creatures, s.ambience)
    }

    // the director: long silences, then one encounter (sometimes two at high activity)
    const busy = this.creatures.filter((c) => c.major).length
    if (busy === 0) this.silence -= dt * s.frequency
    if (this.silence <= 0) {
      this.begin(this.chooseEncounter())
      if (s.activity > 1.3 && Math.random() < (s.activity - 1.3) * 0.6) this.begin(this.chooseEncounter())
      this.silence = rnd(22, 55) * (Math.random() < 0.15 ? 1.8 : 1)
    }
    if (s.events && this.creatures.every((c) => c.major) && Math.random() < dt * 0.012 * s.frequency) {
      this.background(Math.random() < 0.45 ? 'call' : 'scrape')
    }

    // the creatures live around the listener's height (the player may fly up into the dark)
    const lift = this.P.y - 1.7
    for (const c of this.creatures) {
      this.tick(c, dt)
      if (!c.done) c.voice.setPos(this.tmpLift.copy(c.pos).setY(c.pos.y + lift))
    }
    for (const c of this.creatures) {
      if (c.done) {
        c.voice.release()
        c.extra.forEach((v) => v.release())
      }
    }
    this.creatures = this.creatures.filter((c) => !c.done)

    // the drone thickens when something is near
    this.tensionT -= dt
    if (this.tensionT <= 0 && this.api) {
      this.tensionT = 0.25
      let near = Infinity
      for (const c of this.creatures) if (c.major) near = Math.min(near, c.pos.distanceTo(this.P))
      this.api.tension(Math.max(0, 1 - near / 18))
    }
  }

  dispose() {
    delete (window as unknown as { __voidState?: unknown }).__voidState
    this.creatures.forEach((c) => {
      c.voice.release()
      c.extra.forEach((v) => v.release())
    })
    this.creatures = []
    super.dispose()
  }
}
