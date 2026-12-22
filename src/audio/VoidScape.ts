/**
 * THE VOID soundscape: everything the player perceives in this world.
 * Every creature owns a "voice": its sounds go through air absorption and an HRTF panner
 * placed at the creature's position in the invisible 3D world, so footsteps, breathing and
 * whispers come from a real direction and distance around the listener (best with headphones).
 * All sounds are synthesized; there are no audio files.
 */

export interface Vec3 {
  x: number
  y: number
  z: number
}

export type StepKind = 'walk' | 'run' | 'creep'

export interface VoidVoice {
  setPos(p: Vec3): void
  step(kind: StepKind, gain: number): void
  breath(heavy: number, gain: number): void
  inhale(gain: number): void
  whisper(gain: number, dur: number): void
  scrape(gain: number): void
  call(gain: number): void
  wings(gain: number, dur: number): void
  click(gain: number): void
  release(): void
}

export interface VoidSound {
  listener(pos: Vec3, fwd: Vec3, up: Vec3): void
  voice(): VoidVoice
  playerStep(gain: number): void
  levels(creatures: number, ambience: number): void
  tension(t: number): void
  duck(seconds: number): void
}

const NOOP_VOICE: VoidVoice = {
  setPos() {}, step() {}, breath() {}, inhale() {}, whisper() {}, scrape() {}, call() {}, wings() {}, click() {}, release() {},
}
export const silentVoice = () => NOOP_VOICE

function makeNoise(ctx: AudioContext, seconds: number, brown: boolean): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d = buf.getChannelData(0)
  let last = 0
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1
    if (brown) {
      last = (last + 0.02 * w) / 1.02
      d[i] = last * 3.5
    } else d[i] = w * 0.5
  }
  return buf
}

function makeImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let lp = 0
    for (let i = 0; i < len; i++) {
      // darker towards the tail: a huge, empty, black space
      const k = 0.25 + 0.6 * (i / len)
      lp += ((Math.random() * 2 - 1) - lp) * (1 - k)
      d[i] = lp * Math.pow(1 - i / len, decay)
    }
  }
  return buf
}

export function createVoidScape(ctx: AudioContext): { out: GainNode; api: VoidSound; stop(): void } {
  const out = ctx.createGain()
  const white = makeNoise(ctx, 3, false)
  const brown = makeNoise(ctx, 4, true)
  const nodes: AudioScheduledSourceNode[] = []
  let alive = true

  // buses
  const creatureBus = ctx.createGain()
  creatureBus.connect(out)
  const ambBus = ctx.createGain()
  ambBus.gain.value = 0.8
  const ambDuck = ctx.createGain()
  ambBus.connect(ambDuck).connect(out)
  const conv = ctx.createConvolver()
  conv.buffer = makeImpulse(ctx, 5.5, 2.2)
  const revIn = ctx.createGain()
  const revOut = ctx.createGain()
  revOut.gain.value = 0.9
  revIn.connect(conv).connect(revOut).connect(creatureBus)

  const listenerPos: Vec3 = { x: 0, y: 1.7, z: 0 }
  const now = () => ctx.currentTime
  const src = (buf: AudioBuffer) => {
    const s = ctx.createBufferSource()
    s.buffer = buf
    s.loop = true
    return s
  }
  const startNoise = (buf: AudioBuffer, t: number, dur: number) => {
    const s = src(buf)
    s.start(t, Math.random() * (buf.duration - 0.5))
    s.stop(t + dur + 0.05)
    return s
  }
  const env = (g: GainNode, t: number, a: number, peak: number, d: number) => {
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(peak, t + a)
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d)
  }
  const filt = (type: BiquadFilterType, f: number, q = 0.7) => {
    const b = ctx.createBiquadFilter()
    b.type = type
    b.frequency.value = f
    b.Q.value = q
    return b
  }

  // ---------------- the drone and the wind (the darkness itself) ----------------
  const subLP = filt('lowpass', 180)
  const subG = ctx.createGain()
  subG.gain.value = 0.5
  subLP.connect(subG).connect(ambBus)
  ;[[36.7, 'sine', 0.22], [37.15, 'sine', 0.2], [55.1, 'triangle', 0.05], [73.6, 'sine', 0.025]].forEach(([f, type, g]) => {
    const o = ctx.createOscillator()
    o.type = type as OscillatorType
    o.frequency.value = f as number
    const og = ctx.createGain()
    og.gain.value = g as number
    o.connect(og).connect(subLP)
    o.start()
    nodes.push(o)
  })
  const windLayer = (f: number, q: number, g: number, lfoF: number) => {
    const s = src(brown)
    s.start(0, Math.random() * 3)
    nodes.push(s)
    const bp = filt('bandpass', f, q)
    const wg = ctx.createGain()
    wg.gain.value = g
    const lfo = ctx.createOscillator()
    lfo.frequency.value = lfoF
    const lg = ctx.createGain()
    lg.gain.value = g * 0.8
    lfo.connect(lg).connect(wg.gain)
    lfo.start()
    nodes.push(lfo)
    const fl = ctx.createOscillator()
    fl.frequency.value = lfoF * 0.7
    const fg = ctx.createGain()
    fg.gain.value = f * 0.35
    fl.connect(fg).connect(bp.frequency)
    fl.start()
    nodes.push(fl)
    const pan = ctx.createStereoPanner()
    const pl = ctx.createOscillator()
    pl.frequency.value = lfoF * 0.5
    const pg = ctx.createGain()
    pg.gain.value = 0.8
    pl.connect(pg).connect(pan.pan)
    pl.start()
    nodes.push(pl)
    s.connect(bp).connect(wg).connect(pan).connect(ambBus)
  }
  windLayer(220, 0.8, 0.22, 0.031)
  windLayer(520, 2.5, 0.06, 0.053)
  // a far rumble now and then
  const rumble = () => {
    if (!alive) return
    const t = now()
    const g = ctx.createGain()
    env(g, t, 3, 0.5, 4)
    startNoise(brown, t, 7.5).connect(filt('lowpass', 80)).connect(g).connect(ambBus)
    setTimeout(rumble, 40000 + Math.random() * 60000)
  }
  setTimeout(rumble, 25000)

  // ---------------- voices ----------------
  const makeVoice = (): VoidVoice => {
    const input = ctx.createGain()
    const air = filt('lowpass', 12000)
    const panner = ctx.createPanner()
    panner.panningModel = 'HRTF'
    panner.distanceModel = 'inverse'
    panner.refDistance = 1.6
    panner.rolloffFactor = 1.1
    panner.maxDistance = 400
    const send = ctx.createGain()
    send.gain.value = 0.3
    input.connect(air).connect(panner).connect(creatureBus)
    air.connect(send).connect(revIn)
    let pos: Vec3 = { x: 0, y: 0, z: 0 }
    let released = false
    const sustained: AudioScheduledSourceNode[] = []

    const setPos = (p: Vec3) => {
      pos = p
      const t = now()
      if (panner.positionX) {
        panner.positionX.setTargetAtTime(p.x, t, 0.02)
        panner.positionY.setTargetAtTime(p.y, t, 0.02)
        panner.positionZ.setTargetAtTime(p.z, t, 0.02)
      } else panner.setPosition(p.x, p.y, p.z)
      const d = Math.hypot(p.x - listenerPos.x, p.y - listenerPos.y, p.z - listenerPos.z)
      air.frequency.setTargetAtTime(Math.max(600, 14000 / (1 + d / 7)), t, 0.05)
      send.gain.setTargetAtTime(Math.min(0.95, 0.12 + d / 35), t, 0.1)
    }

    const step = (kind: StepKind, gain: number) => {
      if (released) return
      const t = now() + Math.random() * 0.01
      const g = gain * (0.8 + Math.random() * 0.4)
      const body = ctx.createGain()
      env(body, t, 0.004, g * (kind === 'creep' ? 0.35 : 0.6), kind === 'run' ? 0.07 : 0.11)
      startNoise(white, t, 0.2).connect(filt('lowpass', kind === 'run' ? 1500 : kind === 'creep' ? 520 : 950)).connect(body).connect(input)
      const thud = ctx.createOscillator()
      thud.frequency.setValueAtTime(kind === 'run' ? 85 : 70, t)
      thud.frequency.exponentialRampToValueAtTime(42, t + 0.09)
      const tg = ctx.createGain()
      env(tg, t, 0.003, g * 0.7, 0.13)
      thud.connect(tg).connect(input)
      thud.start(t)
      thud.stop(t + 0.2)
      // grit under the foot
      const grit = ctx.createGain()
      env(grit, t + 0.01, 0.002, g * 0.09, 0.05 + Math.random() * 0.04)
      startNoise(white, t, 0.12).connect(filt('highpass', 2600)).connect(grit).connect(input)
    }

    const breath = (heavy: number, gain: number) => {
      if (released) return
      const t = now()
      const one = (at: number, len: number, f: number, peak: number) => {
        const g = ctx.createGain()
        g.gain.setValueAtTime(0, at)
        g.gain.linearRampToValueAtTime(peak, at + len * 0.45)
        g.gain.linearRampToValueAtTime(0, at + len)
        startNoise(white, at, len).connect(filt('bandpass', f, 1.3)).connect(g).connect(input)
        if (heavy > 0.3) {
          // a wet, low rasp in the throat
          const o = ctx.createOscillator()
          o.type = 'sawtooth'
          o.frequency.value = 62 + Math.random() * 18
          const rg = ctx.createGain()
          rg.gain.setValueAtTime(0, at)
          rg.gain.linearRampToValueAtTime(peak * 0.12 * heavy, at + len * 0.5)
          rg.gain.linearRampToValueAtTime(0, at + len)
          o.connect(filt('bandpass', 380, 3)).connect(rg).connect(input)
          o.start(at)
          o.stop(at + len + 0.05)
        }
      }
      const f = 1100 - heavy * 450
      one(t, 0.75 - heavy * 0.15, f + 250, gain * 0.55)
      one(t + 0.85, 1.0, f, gain * 0.7)
    }

    const inhale = (gain: number) => {
      if (released) return
      const t = now()
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(gain * 0.7, t + 0.25)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38)
      const bp = filt('bandpass', 1300, 2)
      bp.frequency.linearRampToValueAtTime(2100, t + 0.3)
      startNoise(white, t, 0.42).connect(bp).connect(g).connect(input)
    }

    const whisper = (gain: number, dur: number) => {
      if (released) return
      const t0 = now()
      const s = startNoise(white, t0, dur + 0.2)
      const hp = filt('highpass', 900)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t0)
      s.connect(hp)
      const sum = ctx.createGain()
      const forms = [[600, 1150], [1600, 2700], [2800, 3800]].map(([lo, hi]) => {
        const b = filt('bandpass', (lo + hi) / 2, 9)
        hp.connect(b).connect(sum)
        return { b, lo, hi }
      })
      sum.connect(g).connect(input)
      // syllables with shifting, slightly wrong vowels
      let t = t0
      while (t < t0 + dur) {
        const len = 0.07 + Math.random() * 0.16
        for (const f of forms) f.b.frequency.setValueAtTime(f.lo + Math.random() * (f.hi - f.lo), t)
        g.gain.setValueAtTime(0, t)
        g.gain.linearRampToValueAtTime(gain * (0.5 + Math.random() * 0.8), t + len * 0.3)
        g.gain.linearRampToValueAtTime(0, t + len)
        t += len + (Math.random() < 0.2 ? 0.25 + Math.random() * 0.3 : 0.02 + Math.random() * 0.06)
      }
    }

    const scrape = (gain: number) => {
      if (released) return
      const t = now()
      const dur = 0.9 + Math.random() * 1.4
      const bp = filt('bandpass', 1200, 7)
      bp.frequency.setValueAtTime(900 + Math.random() * 500, t)
      bp.frequency.linearRampToValueAtTime(2200 + Math.random() * 900, t + dur * 0.6)
      bp.frequency.linearRampToValueAtTime(800, t + dur)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      for (let k = 0.02; k < dur; k += 0.025 + Math.random() * 0.02) g.gain.setValueAtTime(gain * (0.2 + Math.random() * 0.8), t + k)
      g.gain.setValueAtTime(0, t + dur)
      startNoise(white, t, dur).connect(bp).connect(g).connect(input)
    }

    const call = (gain: number) => {
      if (released) return
      const t = now()
      const dur = 4 + Math.random() * 2
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(gain, t + 1.4)
      g.gain.linearRampToValueAtTime(gain * 0.6, t + dur * 0.6)
      g.gain.linearRampToValueAtTime(0, t + dur)
      const f1 = filt('bandpass', 480, 4)
      const f2 = filt('bandpass', 1150, 6)
      const mix = ctx.createGain()
      f1.connect(mix)
      f2.connect(mix)
      mix.connect(filt('lowpass', 1400)).connect(g).connect(input)
      const base = 95 + Math.random() * 40
      for (const det of [0, 3.3]) {
        const o = ctx.createOscillator()
        o.type = 'sawtooth'
        o.frequency.setValueAtTime(base + det, t)
        o.frequency.linearRampToValueAtTime(base * 1.12 + det, t + 1.2)
        o.frequency.exponentialRampToValueAtTime(base * 0.62 + det, t + dur)
        const vib = ctx.createOscillator()
        vib.frequency.value = 4.5 + Math.random()
        const vg = ctx.createGain()
        vg.gain.value = 2.5
        vib.connect(vg).connect(o.frequency)
        o.connect(f1)
        o.connect(f2)
        o.start(t)
        o.stop(t + dur + 0.1)
        vib.start(t)
        vib.stop(t + dur + 0.1)
      }
      send.gain.setTargetAtTime(0.95, t, 0.05)
    }

    const wings = (gain: number, dur: number) => {
      if (released) return
      const t = now()
      const s = startNoise(brown, t, dur + 0.3)
      const lp = filt('lowpass', 700)
      const am = ctx.createGain()
      am.gain.value = 0.5
      const lfo = ctx.createOscillator()
      lfo.frequency.setValueAtTime(7 + Math.random() * 3, t)
      lfo.frequency.linearRampToValueAtTime(11 + Math.random() * 4, t + dur)
      const lg = ctx.createGain()
      lg.gain.value = 0.5
      lfo.connect(lg).connect(am.gain)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(gain, t + dur * 0.3)
      g.gain.linearRampToValueAtTime(gain * 0.8, t + dur * 0.7)
      g.gain.linearRampToValueAtTime(0, t + dur)
      s.connect(lp).connect(am).connect(g).connect(input)
      lfo.start(t)
      lfo.stop(t + dur + 0.3)
      sustained.push(s, lfo)
    }

    const click = (gain: number) => {
      if (released) return
      const t = now()
      for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) {
        const at = t + i * (0.05 + Math.random() * 0.05)
        const o = ctx.createOscillator()
        o.frequency.value = 1400 + Math.random() * 900
        const g = ctx.createGain()
        env(g, at, 0.001, gain * 0.25, 0.025)
        o.connect(g).connect(input)
        o.start(at)
        o.stop(at + 0.05)
      }
    }

    const release = () => {
      if (released) return
      released = true
      const t = now()
      // let the tail of the last sounds and the reverb ring out, then free the nodes
      setTimeout(() => {
        sustained.forEach((s) => { try { s.stop() } catch { /* already stopped */ } })
        input.disconnect()
        air.disconnect()
        panner.disconnect()
        send.disconnect()
      }, 7000)
      void t
      void pos
    }

    return { setPos, step, breath, inhale, whisper, scrape, call, wings, click, release }
  }

  // the player's own footsteps: soft, close, slightly below the ears
  const playerBus = ctx.createGain()
  playerBus.gain.value = 0.5
  playerBus.connect(out)
  const playerStep = (gain: number) => {
    const t = now()
    const g = ctx.createGain()
    env(g, t, 0.004, gain * 0.35, 0.09)
    startNoise(white, t, 0.15).connect(filt('lowpass', 700)).connect(g).connect(playerBus)
    const o = ctx.createOscillator()
    o.frequency.setValueAtTime(65, t)
    o.frequency.exponentialRampToValueAtTime(40, t + 0.08)
    const og = ctx.createGain()
    env(og, t, 0.003, gain * 0.4, 0.1)
    o.connect(og).connect(playerBus)
    o.start(t)
    o.stop(t + 0.15)
  }

  const api: VoidSound = {
    listener(p, f, u) {
      listenerPos.x = p.x
      listenerPos.y = p.y
      listenerPos.z = p.z
      const L = ctx.listener
      const t = now()
      if (L.positionX) {
        L.positionX.setValueAtTime(p.x, t)
        L.positionY.setValueAtTime(p.y, t)
        L.positionZ.setValueAtTime(p.z, t)
        L.forwardX.setValueAtTime(f.x, t)
        L.forwardY.setValueAtTime(f.y, t)
        L.forwardZ.setValueAtTime(f.z, t)
        L.upX.setValueAtTime(u.x, t)
        L.upY.setValueAtTime(u.y, t)
        L.upZ.setValueAtTime(u.z, t)
      } else {
        L.setPosition(p.x, p.y, p.z)
        L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z)
      }
    },
    voice: makeVoice,
    playerStep,
    levels(creatures, ambience) {
      const t = now()
      creatureBus.gain.setTargetAtTime(creatures * 1.3, t, 0.2)
      ambBus.gain.setTargetAtTime(ambience, t, 0.4)
      playerBus.gain.setTargetAtTime(0.45, t, 0.2)
    },
    tension(k) {
      subG.gain.setTargetAtTime(0.5 + 0.7 * Math.min(1, Math.max(0, k)), now(), 1.5)
    },
    duck(seconds) {
      const t = now()
      ambDuck.gain.setTargetAtTime(0.18, t, 0.5)
      ambDuck.gain.setTargetAtTime(1, t + seconds, 1.2)
    },
  }

  return {
    out,
    api,
    stop() {
      alive = false
      nodes.forEach((n) => { try { n.stop() } catch { /* already stopped */ } })
      out.disconnect()
    },
  }
}
