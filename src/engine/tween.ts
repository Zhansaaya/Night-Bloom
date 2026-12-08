export const ease = {
  linear: (t: number) => t,
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
}

interface Tween {
  t: number
  dur: number
  ease: (t: number) => number
  onUpdate: (k: number) => void
  resolve: () => void
  cancelled: boolean
}

/** Tiny frame-driven tween runner (runs inside the render loop, so it never fights the camera). */
export class Tweens {
  private list: Tween[] = []

  to(dur: number, onUpdate: (k: number) => void, e: (t: number) => number = ease.inOutCubic): Promise<void> {
    return new Promise((resolve) => {
      this.list.push({ t: 0, dur: Math.max(0.0001, dur), ease: e, onUpdate, resolve, cancelled: false })
    })
  }

  update(dt: number) {
    if (!this.list.length) return
    const done: Tween[] = []
    for (const tw of this.list) {
      tw.t = Math.min(tw.dur, tw.t + dt)
      tw.onUpdate(tw.ease(tw.t / tw.dur))
      if (tw.t >= tw.dur) done.push(tw)
    }
    if (done.length) {
      this.list = this.list.filter((x) => !done.includes(x))
      done.forEach((d) => d.resolve())
    }
  }

  /** Finish everything immediately (used when the app is being torn down). */
  flush() {
    const l = this.list
    this.list = []
    l.forEach((tw) => {
      tw.onUpdate(1)
      tw.resolve()
    })
  }
}
