import * as THREE from 'three'
import type { FlightMode } from '../state/store'
import type { AutopilotParams } from './worlds/World'
import { ease } from './tween'

const MOVE_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'ControlLeft', 'ControlRight', 'KeyC', 'ShiftLeft', 'ShiftRight', 'KeyQ', 'KeyE',
])

function isTyping(e: Event): boolean {
  const el = e.target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA'
}

/**
 * First-person flight: WASD + mouse, Space up, Ctrl/C down, Shift boost,
 * plus an autopilot and an "observe" mode. All motion is smoothed (no jumps).
 */
export class FlyControls {
  readonly pos = new THREE.Vector3()
  readonly vel = new THREE.Vector3()
  yaw = 0
  pitch = 0
  private tYaw = 0
  private tPitch = 0
  private roll = 0
  private offYaw = 0
  private offPitch = 0
  private lastLook = -100
  private autoTime = 0
  private autoBaseYaw = 0
  private prevHeading = 0
  private keys = new Set<string>()
  private dragging = false
  private intro: { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number } | null = null
  private elapsed = 0

  mode: FlightMode = 'auto'
  enabled = false
  speedMul = 1
  sensitivity = 1
  invertY = false
  moveSpeed = 5
  bounds = { minY: -Infinity, maxY: Infinity }
  /** optional ground height (the camera keeps groundClear above it; autoflight altitude is relative to it) */
  ground: ((x: number, z: number) => number) | null = null
  groundClear = 1.7
  /** optional collision push-out */
  avoid: ((p: THREE.Vector3) => void) | null = null
  autopilot: AutopilotParams = { speed: 4, climb: 0, wander: 0.4, pitch: 0 }
  /** the world uses the mouse itself: no pointer lock, no mouse look (the world turns the view with nudge) */
  cursorMode = false
  onModeChange?: (m: FlightMode) => void
  onPointerLock?: (locked: boolean) => void

  constructor(private camera: THREE.PerspectiveCamera, private dom: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.clearKeys)
    window.addEventListener('mousemove', this.onMouseMove)
    window.addEventListener('mouseup', this.onMouseUp)
    dom.addEventListener('mousedown', this.onMouseDown)
    dom.addEventListener('touchstart', this.onTouchStart, { passive: true })
    dom.addEventListener('touchmove', this.onTouchMove, { passive: true })
    document.addEventListener('pointerlockchange', this.onLockChange)
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.clearKeys)
    window.removeEventListener('mousemove', this.onMouseMove)
    window.removeEventListener('mouseup', this.onMouseUp)
    this.dom.removeEventListener('mousedown', this.onMouseDown)
    this.dom.removeEventListener('touchstart', this.onTouchStart)
    this.dom.removeEventListener('touchmove', this.onTouchMove)
    document.removeEventListener('pointerlockchange', this.onLockChange)
  }

  get locked() {
    return document.pointerLockElement === this.dom
  }

  releasePointer() {
    if (this.locked) document.exitPointerLock()
  }

  setPose(pos: THREE.Vector3, yaw: number, pitch: number) {
    this.intro = null
    this.pos.copy(pos)
    this.vel.set(0, 0, 0)
    this.yaw = this.tYaw = yaw
    this.pitch = this.tPitch = pitch
    this.offYaw = this.offPitch = 0
    this.roll = 0
    this.autoTime = 0
    this.autoBaseYaw = yaw
    this.prevHeading = yaw
    this.apply()
  }

  /** Smooth cinematic glide from `from` to `to` (used when entering a world). */
  startIntro(from: THREE.Vector3, to: THREE.Vector3, dur: number) {
    this.intro = { from: from.clone(), to: to.clone(), t: 0, dur }
    this.pos.copy(from)
  }

  setMode(m: FlightMode) {
    if (m === this.mode) return
    if (m === 'auto') {
      // continue from the current heading without any jump
      this.autoBaseYaw = this.yaw - this.wander(this.autoTime)
      this.offYaw = 0
      this.offPitch = this.pitch - this.autopilot.pitch
      this.lastLook = this.elapsed
      this.prevHeading = this.yaw
    } else {
      this.tYaw = this.yaw
      this.tPitch = this.pitch
      this.offYaw = this.offPitch = 0
    }
    this.mode = m
    this.onModeChange?.(m)
  }

  private wander(t: number) {
    const w = this.autopilot.wander
    return w * (0.65 * Math.sin(t * 0.045) + 0.35 * Math.sin(t * 0.113 + 1.3))
  }

  // ---------------- input ----------------
  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.enabled || isTyping(e)) return
    if (MOVE_KEYS.has(e.code)) {
      e.preventDefault()
      this.keys.add(e.code)
      const moving = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ControlLeft', 'ControlRight', 'KeyC', 'KeyQ', 'KeyE'].includes(e.code)
      if (moving && this.intro) {
        // the player takes control during the entry glide: stop gliding where we are
        this.intro = null
        this.vel.set(0, 0, 0)
      }
      if (moving && this.mode !== 'free') this.setMode('free')
    }
  }

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code)
  }

  private clearKeys = () => {
    this.keys.clear()
    this.dragging = false
  }

  private onMouseDown = (e: MouseEvent) => {
    if (!this.enabled || this.cursorMode) return
    if (e.button !== 0) return
    if (!this.locked) {
      try {
        const r = this.dom.requestPointerLock() as unknown as Promise<void> | undefined
        if (r && typeof r.catch === 'function') r.catch(() => (this.dragging = true))
      } catch {
        this.dragging = true
      }
      this.dragging = true
    }
  }

  private onMouseUp = () => {
    this.dragging = false
  }

  private onLockChange = () => {
    this.onPointerLock?.(this.locked)
    if (!this.locked) this.dragging = false
  }

  private look(dx: number, dy: number) {
    // Chrome sometimes reports a huge jump right after pointer lock: ignore it.
    if (Math.abs(dx) > 250 || Math.abs(dy) > 250) return
    const k = 0.0021 * this.sensitivity
    const sy = this.invertY ? -1 : 1
    if (this.mode === 'auto') {
      this.offYaw -= dx * k
      this.offPitch -= dy * k * sy
      this.offPitch = THREE.MathUtils.clamp(this.offPitch, -1.3, 1.3)
    } else {
      this.tYaw -= dx * k
      this.tPitch -= dy * k * sy
      this.tPitch = THREE.MathUtils.clamp(this.tPitch, -1.45, 1.45)
    }
    this.lastLook = this.elapsed
  }

  /** turns the view by an angle (radians), e.g. when the cursor rests near the edge of the screen */
  nudge(dYaw: number, dPitch: number) {
    if (!this.enabled) return
    if (this.mode === 'auto') {
      this.offYaw += dYaw
      this.offPitch = THREE.MathUtils.clamp(this.offPitch + dPitch, -1.3, 1.3)
    } else {
      this.tYaw += dYaw
      this.tPitch = THREE.MathUtils.clamp(this.tPitch + dPitch, -1.45, 1.45)
    }
    this.lastLook = this.elapsed
  }

  private onMouseMove = (e: MouseEvent) => {
    if (!this.enabled || this.cursorMode) return
    if (this.locked || this.dragging) this.look(e.movementX, e.movementY)
  }

  private touch: { x: number; y: number } | null = null
  private onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0]
    if (t) this.touch = { x: t.clientX, y: t.clientY }
  }
  private onTouchMove = (e: TouchEvent) => {
    const t = e.touches[0]
    if (!t || !this.touch || !this.enabled) return
    this.look((t.clientX - this.touch.x) * 1.6, (t.clientY - this.touch.y) * 1.6)
    this.touch = { x: t.clientX, y: t.clientY }
  }

  // ---------------- simulation ----------------
  private tmp = new THREE.Vector3()
  private desired = new THREE.Vector3()
  private euler = new THREE.Euler(0, 0, 0, 'YXZ')

  update(dt: number, time: number) {
    this.elapsed = time

    if (this.intro) {
      const it = this.intro
      it.t += dt
      const k = ease.inOutCubic(Math.min(1, it.t / it.dur))
      this.pos.lerpVectors(it.from, it.to, k)
      this.smoothLook(dt)
      if (it.t >= it.dur) {
        this.intro = null
        // keep gliding forward a little when handing over to the autopilot
        if (this.mode === 'auto') {
          const h = this.yaw
          this.vel.set(-Math.sin(h), 0, -Math.cos(h)).multiplyScalar(this.autopilot.speed * this.speedMul * 0.6)
        }
      }
      this.apply()
      return
    }

    const smooth = 1 - Math.exp(-dt * 3.2)
    if (this.mode === 'free') {
      const k = this.keys
      const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0)
      const s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0)
      const u =
        (k.has('Space') || k.has('KeyE') ? 1 : 0) -
        (k.has('ControlLeft') || k.has('ControlRight') || k.has('KeyC') || k.has('KeyQ') ? 1 : 0)
      const boost = k.has('ShiftLeft') || k.has('ShiftRight') ? 3.2 : 1
      const speed = this.moveSpeed * this.speedMul * boost
      this.euler.set(this.pitch, this.yaw, 0, 'YXZ')
      const fwd = this.tmp.set(0, 0, -1).applyEuler(this.euler)
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw))
      this.desired.set(0, 0, 0).addScaledVector(fwd, f).addScaledVector(right, s)
      this.desired.y += u
      if (this.desired.lengthSq() > 1) this.desired.normalize()
      this.desired.multiplyScalar(speed)
      this.vel.lerp(this.desired, smooth)
      this.roll += (0 - this.roll) * (1 - Math.exp(-dt * 3))
    } else if (this.mode === 'auto') {
      this.autoTime += dt
      const ap = this.autopilot
      let heading = this.autoBaseYaw + this.wander(this.autoTime)
      let orbitVel: THREE.Vector3 | null = null
      if (ap.orbit) {
        // slowly walk around the centre, sometimes coming closer, always looking inwards
        const o = ap.orbit
        const dx = this.pos.x - o.x
        const dz = this.pos.z - o.z
        const r = Math.max(0.001, Math.hypot(dx, dz))
        const rTarget = o.radius * (1 + 0.42 * Math.sin(this.autoTime * 0.033 + 1.2))
        const tx = -dz / r
        const tz = dx / r
        orbitVel = new THREE.Vector3(tx * ap.speed * this.speedMul + (dx / r) * (rTarget - r) * 0.25, 0, tz * ap.speed * this.speedMul + (dz / r) * (rTarget - r) * 0.25)
        const lx = tx * 0.45 - (dx / r) * 0.55
        const lz = tz * 0.45 - (dz / r) * 0.55
        const raw = Math.atan2(-lx, -lz)
        let diff = raw - this.prevHeading
        diff = THREE.MathUtils.clamp(Math.atan2(Math.sin(diff), Math.cos(diff)), -dt * 0.5, dt * 0.5)
        heading = this.prevHeading + diff
      }
      // the user can look around freely; the view returns to the flight direction after a few seconds
      if (time - this.lastLook > 4) {
        const r = Math.exp(-dt * 0.5)
        this.offYaw *= r
        this.offPitch *= r
      }
      this.tYaw = heading + this.offYaw
      this.tPitch = THREE.MathUtils.clamp(ap.pitch + this.offPitch, -1.45, 1.45)
      const sp = ap.speed * this.speedMul
      if (orbitVel) this.desired.copy(orbitVel)
      else this.desired.set(-Math.sin(heading), 0, -Math.cos(heading)).multiplyScalar(sp)
      if (ap.altitude) {
        let target = ap.altitude.base + ap.altitude.amp * Math.sin((this.autoTime / ap.altitude.period) * Math.PI * 2)
        if (this.ground) {
          // follow the hills: look a little ahead so the flight is smooth
          const ahead = this.ground(this.pos.x + this.vel.x * 1.5, this.pos.z + this.vel.z * 1.5)
          target += Math.max(ahead, this.ground(this.pos.x, this.pos.z))
        }
        this.desired.y = THREE.MathUtils.clamp((target - this.pos.y) * 0.4, -1.2, 1.2)
      } else {
        this.desired.y = ap.climb * this.speedMul * (0.75 + 0.25 * Math.sin(this.autoTime * 0.07))
      }
      this.vel.lerp(this.desired, 1 - Math.exp(-dt * 0.9))
      const turn = (heading - this.prevHeading) / Math.max(dt, 1e-4)
      this.prevHeading = heading
      this.roll += (THREE.MathUtils.clamp(-turn * 1.6, -0.12, 0.12) - this.roll) * (1 - Math.exp(-dt * 1.5))
    } else {
      // observe: glide to a stop and just look
      this.vel.multiplyScalar(Math.exp(-dt * 1.6))
      this.roll += (0 - this.roll) * (1 - Math.exp(-dt * 2))
    }

    this.pos.addScaledVector(this.vel, dt)
    this.avoid?.(this.pos)
    const minY = this.ground ? Math.max(this.bounds.minY, this.ground(this.pos.x, this.pos.z) + this.groundClear) : this.bounds.minY
    if (this.pos.y < minY) {
      this.pos.y = minY
      if (this.vel.y < 0) this.vel.y = 0
    }
    if (this.pos.y > this.bounds.maxY) {
      this.pos.y = this.bounds.maxY
      if (this.vel.y > 0) this.vel.y = 0
    }
    this.smoothLook(dt)
    this.apply()
  }

  private smoothLook(dt: number) {
    const k = 1 - Math.exp(-dt * 12)
    this.yaw += (this.tYaw - this.yaw) * k
    this.pitch += (this.tPitch - this.pitch) * k
  }

  private apply() {
    const cam = this.camera
    cam.position.copy(this.pos)
    if (this.mode === 'observe' && !this.intro) {
      // a barely noticeable breathing float, so a still view stays alive
      cam.position.y += Math.sin(this.elapsed * 0.5) * 0.03
    }
    this.euler.set(this.pitch, this.yaw, this.roll, 'YXZ')
    cam.quaternion.setFromEuler(this.euler)
  }
}
