/**
 * Mouse "spellcasting": keeps the cursor samples of the last ~230 ms and measures the speed and
 * direction of the gesture. A sharp swing (or a click) casts a spell in the swing direction.
 * Speeds are in screen heights per second, so the feel is the same at any window size.
 */

interface Sample {
  t: number
  x: number
  y: number
}

export interface Gesture {
  /** cursor in normalized device coordinates (-1..1, y up) */
  ndcX: number
  ndcY: number
  /** smoothed speed, screen heights per second */
  speed: number
  /** 0..1 intensity used for the trail brightness, sparks and the hum */
  energy: number
  /** direction of the recent motion (screen space, y up), unit length or zero */
  dirX: number
  dirY: number
}

const WINDOW = 0.23

export class SpellGestureTracker {
  private samples: Sample[] = []
  private x = 0
  private y = 0
  private w = 1
  private h = 1
  private hasPointer = false
  private lastCast = -10
  private pendingClick = false
  private armed = true
  readonly g: Gesture = { ndcX: 0, ndcY: -0.1, speed: 0, energy: 0, dirX: 0, dirY: 0 }
  sensitivity = 1

  constructor(private el: HTMLElement) {
    window.addEventListener('pointermove', this.onMove)
  }

  dispose() {
    window.removeEventListener('pointermove', this.onMove)
  }

  private onMove = (e: PointerEvent) => {
    const r = this.el.getBoundingClientRect()
    this.w = Math.max(1, r.width)
    this.h = Math.max(1, r.height)
    this.x = e.clientX - r.left
    this.y = e.clientY - r.top
    this.hasPointer = true
    const now = performance.now() / 1000
    this.samples.push({ t: now, x: this.x, y: this.y })
    while (this.samples.length && now - this.samples[0].t > WINDOW) this.samples.shift()
    // a swing is detected right here, between pointer events, so it works at any frame rate
    if (this.samples.length >= 2) {
      const a = this.samples[0]
      const span = Math.max(0.025, now - a.t)
      const dx = (this.x - a.x) / this.h
      const dy = -(this.y - a.y) / this.h
      const sp = Math.hypot(dx, dy) / span
      const threshold = 3.4 / this.sensitivity
      if (this.armed && sp > threshold && now - this.lastCast > 0.32) {
        const l = Math.hypot(dx, dy) || 1
        this.pendingSwing = { dirX: dx / l, dirY: dy / l, power: Math.min(1.6, sp / threshold) }
        this.armed = false
        this.lastCast = now
      }
      this.peak = Math.max(this.peak, sp)
    }
  }

  private pendingSwing: { dirX: number; dirY: number; power: number } | null = null
  private peak = 0

  /** a click casts too */
  click() {
    this.pendingClick = true
  }

  /**
   * Updates the gesture; returns a cast (with direction) when a sharp swing or a click happened.
   */
  update(dt: number, time: number): { dirX: number; dirY: number; power: number } | null {
    const now = performance.now() / 1000
    while (this.samples.length && now - this.samples[0].t > WINDOW) this.samples.shift()
    let speed = 0
    let dx = 0
    let dy = 0
    if (this.samples.length >= 2) {
      const a = this.samples[0]
      const b = this.samples[this.samples.length - 1]
      const span = Math.max(0.03, b.t - a.t)
      dx = (b.x - a.x) / this.h
      dy = -(b.y - a.y) / this.h
      speed = Math.hypot(dx, dy) / span
    }
    const g = this.g
    const k = 1 - Math.exp(-dt * 14)
    g.speed += (speed - g.speed) * k
    g.energy = Math.min(1, g.speed / (2.6 / this.sensitivity))
    const len = Math.hypot(dx, dy)
    if (len > 1e-4) {
      g.dirX = dx / len
      g.dirY = dy / len
    }
    if (this.hasPointer) {
      g.ndcX = (this.x / this.w) * 2 - 1
      g.ndcY = -((this.y / this.h) * 2 - 1)
    }

    // a sharp swing must calm down before the next one can be cast
    const threshold = 3.4 / this.sensitivity
    let cast = this.pendingSwing
    this.pendingSwing = null
    if (!this.armed && speed < threshold * 0.45 && this.peak < threshold * 0.6) this.armed = true
    this.peak = 0
    const nowS = performance.now() / 1000
    if (this.pendingClick) {
      this.pendingClick = false
      if (!cast && nowS - this.lastCast > 0.18) {
        cast = { dirX: 0, dirY: 0, power: 1 }
        this.lastCast = nowS
      }
    }
    void time
    return cast
  }
}
