import type { WorldId } from '../state/store'

/**
 * Procedural soundscapes built with the Web Audio API. No audio files are needed,
 * so the sound works fully offline and the app stays small.
 */

interface Scape {
  out: GainNode
  stop(): void
  drop?(pan: number, gain: number): void
  signal?(name: string): void
}

function noiseBuffer(ctx: AudioContext, seconds = 3): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let b0 = 0, b1 = 0, b2 = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      // light pinking filter
      b0 = 0.99765 * b0 + w * 0.099046
      b1 = 0.963 * b1 + w * 0.2965164
      b2 = 0.57 * b2 + w * 1.0526913
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18
    }
  }
  return buf
}

function impulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay)
  }
  return buf
}

export class Ambience {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private noise: AudioBuffer | null = null
  private reverbBuf: AudioBuffer | null = null
  private current: Scape | null = null
  private currentId: WorldId | null = null
  private volume = 0.55
  private enabled = true

  /** Must be called from a user gesture (click) the first time. */
  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.ctx = new Ctx()
      const comp = this.ctx.createDynamicsCompressor()
      comp.threshold.value = -18
      comp.ratio.value = 3
      this.master = this.ctx.createGain()
      this.master.gain.value = this.enabled ? this.volume : 0
      this.master.connect(comp).connect(this.ctx.destination)
      this.noise = noiseBuffer(this.ctx)
      this.reverbBuf = impulse(this.ctx, 4.5, 2.6)
    } catch {
      this.ctx = null
    }
    return this.ctx
  }

  unlock() {
    const c = this.ensure()
    if (c && c.state === 'suspended') void c.resume()
  }

  setVolume(v: number) {
    this.volume = v
    this.applyGain()
  }

  setEnabled(e: boolean) {
    this.enabled = e
    this.applyGain()
    if (e && this.currentId && !this.current) this.play(this.currentId)
  }

  private applyGain() {
    if (!this.ctx || !this.master) return
    this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.3)
  }

  play(id: WorldId | null) {
    this.currentId = id
    const ctx = this.ensure()
    if (!ctx || !this.master) return
    if (ctx.state === 'suspended') void ctx.resume()
    const old = this.current
    this.current = null
    if (old) {
      old.out.gain.setTargetAtTime(0, ctx.currentTime, 0.6)
      setTimeout(() => old.stop(), 3500)
    }
    if (!id) return
    const s =
      id === 'lights' ? this.lights(ctx)
      : id === 'lake' ? this.lake(ctx)
      : id === 'neon' ? this.neon(ctx)
      : id === 'forest' ? this.forest(ctx)
      : id === 'lanterns' ? this.lanterns(ctx)
      : id === 'hall' ? this.hall(ctx)
      : this.mirror(ctx)
    s.out.gain.value = 0
    s.out.gain.setTargetAtTime(1, ctx.currentTime + 0.2, 1.2)
    s.out.connect(this.master)
    this.current = s
  }

  /** A water drop, synced with the ripples you see on the water. */
  drop(dx: number, dz: number, strength: number) {
    if (!this.current?.drop || !this.ctx) return
    const d = Math.hypot(dx, dz)
    const pan = Math.max(-1, Math.min(1, dx / Math.max(d, 1)))
    this.current.drop(pan, (strength * 1.2) / (1 + d * 0.12))
  }

  /** World events (the passing presence, Morse code beeps). */
  signal(name: string) {
    this.current?.signal?.(name)
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend()
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume()
  }

  // ---------- helpers ----------
  private reverb(ctx: AudioContext, wet: number): { input: GainNode; output: GainNode } {
    const input = ctx.createGain()
    const output = ctx.createGain()
    const conv = ctx.createConvolver()
    conv.buffer = this.reverbBuf
    const w = ctx.createGain()
    w.gain.value = wet
    const dry = ctx.createGain()
    dry.gain.value = 1 - wet * 0.5
    input.connect(dry).connect(output)
    input.connect(conv).connect(w).connect(output)
    return { input, output }
  }

  private noiseSource(ctx: AudioContext): AudioBufferSourceNode {
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    src.loop = true
    src.loopStart = Math.random()
    src.start(ctx.currentTime, Math.random() * 2)
    return src
  }

  private lfo(ctx: AudioContext, freq: number, depth: number, target: AudioParam): OscillatorNode {
    const o = ctx.createOscillator()
    o.frequency.value = freq
    const g = ctx.createGain()
    g.gain.value = depth
    o.connect(g).connect(target)
    o.start()
    return o
  }

  // ---------- INFINITE LIGHTS: quiet airy pad ----------
  private lights(ctx: AudioContext): Scape {
    const out = ctx.createGain()
    const rv = this.reverb(ctx, 0.6)
    rv.output.connect(out)
    const nodes: AudioScheduledSourceNode[] = []
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 900
    lp.Q.value = 0.4
    lp.connect(rv.input)
    nodes.push(this.lfo(ctx, 0.021, 380, lp.frequency))
    const notes = [73.42, 110, 146.83, 220, 277.18, 329.63, 440]
    notes.forEach((f, i) => {
      for (const det of [-3, 4]) {
        const o = ctx.createOscillator()
        o.type = i < 2 ? 'sine' : 'triangle'
        o.frequency.value = f
        o.detune.value = det
        const g = ctx.createGain()
        g.gain.value = (i < 2 ? 0.05 : 0.022) / (1 + i * 0.15)
        nodes.push(this.lfo(ctx, 0.03 + i * 0.011, g.gain.value * 0.8, g.gain))
        o.connect(g).connect(lp)
        o.start()
        nodes.push(o)
      }
    })
    // soft air
    const n = this.noiseSource(ctx)
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 1200
    bp.Q.value = 0.6
    const ng = ctx.createGain()
    ng.gain.value = 0.05
    nodes.push(this.lfo(ctx, 0.017, 700, bp.frequency))
    nodes.push(this.lfo(ctx, 0.05, 0.025, ng.gain))
    n.connect(bp).connect(ng).connect(rv.input)
    nodes.push(n)
    // rare glassy sparkles
    const pent = [880, 987.77, 1108.73, 1318.51, 1479.98, 1760]
    let alive = true
    const sparkle = () => {
      if (!alive) return
      const t = ctx.currentTime
      const o = ctx.createOscillator()
      o.type = 'sine'
      o.frequency.value = pent[Math.floor(Math.random() * pent.length)]
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.018, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5)
      const p = ctx.createStereoPanner()
      p.pan.value = Math.random() * 1.6 - 0.8
      o.connect(g).connect(p).connect(rv.input)
      o.start(t)
      o.stop(t + 3.6)
      setTimeout(sparkle, 2500 + Math.random() * 6000)
    }
    setTimeout(sparkle, 3000)
    return {
      out,
      stop: () => {
        alive = false
        nodes.forEach((x) => { try { x.stop() } catch { /* already stopped */ } })
        out.disconnect()
      },
    }
  }

  // ---------- FIREFLY LAKE: night nature ----------
  private lake(ctx: AudioContext): Scape {
    const out = ctx.createGain()
    const rv = this.reverb(ctx, 0.35)
    rv.output.connect(out)
    const nodes: AudioScheduledSourceNode[] = []
    let alive = true

    // wind
    const wn = this.noiseSource(ctx)
    const wlp = ctx.createBiquadFilter()
    wlp.type = 'lowpass'
    wlp.frequency.value = 380
    const wg = ctx.createGain()
    wg.gain.value = 0.11
    nodes.push(this.lfo(ctx, 0.031, 0.07, wg.gain))
    nodes.push(this.lfo(ctx, 0.013, 160, wlp.frequency))
    wn.connect(wlp).connect(wg).connect(out)
    nodes.push(wn)

    // water lapping
    const ln = this.noiseSource(ctx)
    const lbp = ctx.createBiquadFilter()
    lbp.type = 'bandpass'
    lbp.frequency.value = 480
    lbp.Q.value = 1.2
    const lg = ctx.createGain()
    lg.gain.value = 0.05
    nodes.push(this.lfo(ctx, 0.23, 0.035, lg.gain))
    nodes.push(this.lfo(ctx, 0.11, 120, lbp.frequency))
    ln.connect(lbp).connect(lg).connect(out)
    nodes.push(ln)

    // crickets
    const cricket = (freq: number, pan: number, period: number) => {
      const p = ctx.createStereoPanner()
      p.pan.value = pan
      const tone = ctx.createOscillator()
      tone.frequency.value = freq
      const env = ctx.createGain()
      env.gain.value = 0
      tone.connect(env).connect(p).connect(rv.input)
      tone.start()
      nodes.push(tone)
      let next = ctx.currentTime + Math.random() * period
      const schedule = () => {
        if (!alive) return
        while (next < ctx.currentTime + 0.5) {
          const loud = 0.006 + Math.random() * 0.006
          for (let k = 0; k < 3; k++) {
            const s = next + k * 0.045
            env.gain.setValueAtTime(0, s)
            env.gain.linearRampToValueAtTime(loud, s + 0.008)
            env.gain.linearRampToValueAtTime(0, s + 0.03)
          }
          next += period * (0.85 + Math.random() * 0.3) + (Math.random() < 0.15 ? 1.5 + Math.random() * 3 : 0)
        }
        setTimeout(schedule, 200)
      }
      schedule()
    }
    cricket(4300, -0.6, 0.85)
    cricket(4720, 0.55, 1.05)
    cricket(3950, 0.1, 1.4)

    // distant frogs
    const frog = () => {
      if (!alive) return
      const t = ctx.currentTime
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.setValueAtTime(140 + Math.random() * 40, t)
      o.frequency.linearRampToValueAtTime(110, t + 0.25)
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 420
      bp.Q.value = 3
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      const n = 2 + Math.floor(Math.random() * 3)
      for (let k = 0; k < n; k++) {
        g.gain.linearRampToValueAtTime(0.03, t + k * 0.11 + 0.02)
        g.gain.linearRampToValueAtTime(0.0, t + k * 0.11 + 0.09)
      }
      const p = ctx.createStereoPanner()
      p.pan.value = Math.random() * 1.6 - 0.8
      o.connect(bp).connect(g).connect(p).connect(rv.input)
      o.start(t)
      o.stop(t + n * 0.11 + 0.2)
      setTimeout(frog, 7000 + Math.random() * 12000)
    }
    setTimeout(frog, 4000)

    return {
      out,
      stop: () => {
        alive = false
        nodes.forEach((x) => { try { x.stop() } catch { /* already stopped */ } })
        out.disconnect()
      },
      drop: (pan, gain) => {
        const t = ctx.currentTime
        const o = ctx.createOscillator()
        o.type = 'sine'
        o.frequency.setValueAtTime(700 + Math.random() * 300, t)
        o.frequency.exponentialRampToValueAtTime(1700 + Math.random() * 500, t + 0.05)
        const g = ctx.createGain()
        g.gain.setValueAtTime(0, t)
        g.gain.linearRampToValueAtTime(0.05 * gain, t + 0.005)
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16)
        const p = ctx.createStereoPanner()
        p.pan.value = pan
        o.connect(g).connect(p).connect(rv.input)
        o.start(t)
        o.stop(t + 0.2)
      },
    }
  }

  // ---------- MIRROR UNIVERSE: deep space drone and slow bells ----------
  private mirror(ctx: AudioContext): Scape {
    const out = ctx.createGain()
    const rv = this.reverb(ctx, 0.85)
    rv.output.connect(out)
    const nodes: AudioScheduledSourceNode[] = []
    let alive = true

    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 420
    lp.connect(rv.input)
    nodes.push(this.lfo(ctx, 0.012, 260, lp.frequency))
    const drone = [55, 82.41, 110, 164.81]
    drone.forEach((f, i) => {
      for (const det of [-5, 5]) {
        const o = ctx.createOscillator()
        o.type = i === 0 ? 'sine' : 'triangle'
        o.frequency.value = f
        o.detune.value = det
        const g = ctx.createGain()
        g.gain.value = 0.05 / (1 + i * 0.6)
        nodes.push(this.lfo(ctx, 0.02 + i * 0.007, g.gain.value * 0.6, g.gain))
        o.connect(g).connect(lp)
        o.start()
        nodes.push(o)
      }
    })
    const air = this.noiseSource(ctx)
    const hp = ctx.createBiquadFilter()
    hp.type = 'bandpass'
    hp.frequency.value = 2400
    hp.Q.value = 0.4
    const ag = ctx.createGain()
    ag.gain.value = 0.012
    air.connect(hp).connect(ag).connect(rv.input)
    nodes.push(air)

    const scale = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25]
    let last = 4
    const bell = () => {
      if (!alive) return
      const t = ctx.currentTime
      last = Math.max(0, Math.min(scale.length - 1, last + Math.floor(Math.random() * 5) - 2))
      const f = scale[last]
      const car = ctx.createOscillator()
      car.frequency.value = f
      const mod = ctx.createOscillator()
      mod.frequency.value = f * 3.5
      const mg = ctx.createGain()
      mg.gain.setValueAtTime(f * 1.2, t)
      mg.gain.exponentialRampToValueAtTime(1, t + 3)
      mod.connect(mg).connect(car.frequency)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.035, t + 0.04)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 7)
      const p = ctx.createStereoPanner()
      p.pan.value = Math.random() * 1.2 - 0.6
      car.connect(g).connect(p).connect(rv.input)
      car.start(t)
      mod.start(t)
      car.stop(t + 7.2)
      mod.stop(t + 7.2)
      setTimeout(bell, 3500 + Math.random() * 6000)
    }
    setTimeout(bell, 2500)

    return {
      out,
      stop: () => {
        alive = false
        nodes.forEach((x) => { try { x.stop() } catch { /* already stopped */ } })
        out.disconnect()
      },
      drop: (pan, gain) => {
        const t = ctx.currentTime
        const o = ctx.createOscillator()
        o.frequency.setValueAtTime(1200, t)
        o.frequency.exponentialRampToValueAtTime(2400, t + 0.04)
        const g = ctx.createGain()
        g.gain.setValueAtTime(0, t)
        g.gain.linearRampToValueAtTime(0.025 * gain, t + 0.004)
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25)
        const p = ctx.createStereoPanner()
        p.pan.value = pan
        o.connect(g).connect(p).connect(rv.input)
        o.start(t)
        o.stop(t + 0.3)
      },
    }
  }

  // ---------- INFINITE NEON: soft shimmering arpeggios over a warm pad ----------
  private neon(ctx: AudioContext): Scape {
    const out = ctx.createGain()
    const rv = this.reverb(ctx, 0.7)
    rv.output.connect(out)
    const nodes: AudioScheduledSourceNode[] = []
    let alive = true
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 1100
    lp.connect(rv.input)
    nodes.push(this.lfo(ctx, 0.025, 500, lp.frequency))
    ;[65.41, 98, 130.81, 196, 246.94].forEach((f, i) => {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator()
        o.type = i < 2 ? 'sine' : 'sawtooth'
        o.frequency.value = f
        o.detune.value = det
        const g = ctx.createGain()
        g.gain.value = i < 2 ? 0.045 : 0.008
        nodes.push(this.lfo(ctx, 0.04 + i * 0.013, g.gain.value * 0.7, g.gain))
        o.connect(g).connect(lp)
        o.start()
        nodes.push(o)
      }
    })
    // a slow arpeggio like lights running along a garland
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5, 987.77, 783.99, 659.25]
    let step = 0
    const tick = () => {
      if (!alive) return
      const t = ctx.currentTime
      const o = ctx.createOscillator()
      o.type = 'triangle'
      o.frequency.value = notes[step % notes.length] * (Math.random() < 0.15 ? 0.5 : 1)
      step++
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.012, t + 0.03)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6)
      const p = ctx.createStereoPanner()
      p.pan.value = Math.sin(step * 0.7) * 0.7
      o.connect(g).connect(p).connect(rv.input)
      o.start(t)
      o.stop(t + 1.7)
      setTimeout(tick, 420 + (step % 8 === 0 ? 1800 : 0))
    }
    setTimeout(tick, 1500)
    return {
      out,
      stop: () => {
        alive = false
        nodes.forEach((x) => { try { x.stop() } catch { /* already stopped */ } })
        out.disconnect()
      },
    }
  }

  // ---------- ENCHANTED FOREST: light breeze, leaves and distant wind chimes ----------
  private forest(ctx: AudioContext): Scape {
    const out = ctx.createGain()
    const rv = this.reverb(ctx, 0.6)
    rv.output.connect(out)
    const nodes: AudioScheduledSourceNode[] = []
    let alive = true
    // breeze
    const wn = this.noiseSource(ctx)
    const wbp = ctx.createBiquadFilter()
    wbp.type = 'bandpass'
    wbp.frequency.value = 700
    wbp.Q.value = 0.5
    const wg = ctx.createGain()
    wg.gain.value = 0.06
    nodes.push(this.lfo(ctx, 0.045, 0.045, wg.gain))
    nodes.push(this.lfo(ctx, 0.02, 400, wbp.frequency))
    wn.connect(wbp).connect(wg).connect(out)
    nodes.push(wn)
    // warm low pad
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 600
    lp.connect(rv.input)
    ;[87.31, 130.81, 174.61, 220].forEach((f, i) => {
      const o = ctx.createOscillator()
      o.frequency.value = f
      const g = ctx.createGain()
      g.gain.value = 0.03 / (1 + i * 0.4)
      nodes.push(this.lfo(ctx, 0.03 + i * 0.01, g.gain.value * 0.7, g.gain))
      o.connect(g).connect(lp)
      o.start()
      nodes.push(o)
    })
    // wind chimes
    const chime = [1046.5, 1174.66, 1396.91, 1567.98, 1760, 2093]
    const ring = () => {
      if (!alive) return
      const t = ctx.currentTime
      const n = 1 + Math.floor(Math.random() * 3)
      for (let k = 0; k < n; k++) {
        const s = t + k * (0.12 + Math.random() * 0.2)
        const o = ctx.createOscillator()
        o.frequency.value = chime[Math.floor(Math.random() * chime.length)]
        const g = ctx.createGain()
        g.gain.setValueAtTime(0, s)
        g.gain.linearRampToValueAtTime(0.014, s + 0.01)
        g.gain.exponentialRampToValueAtTime(0.0001, s + 4)
        const p = ctx.createStereoPanner()
        p.pan.value = Math.random() * 1.4 - 0.7
        o.connect(g).connect(p).connect(rv.input)
        o.start(s)
        o.stop(s + 4.1)
      }
      setTimeout(ring, 3000 + Math.random() * 7000)
    }
    setTimeout(ring, 2000)
    return {
      out,
      stop: () => {
        alive = false
        nodes.forEach((x) => { try { x.stop() } catch { /* already stopped */ } })
        out.disconnect()
      },
    }
  }

  // ---------- INFINITE LANTERNS: warm pad and slow pentatonic plucks ----------
  private lanterns(ctx: AudioContext): Scape {
    const out = ctx.createGain()
    const rv = this.reverb(ctx, 0.65)
    rv.output.connect(out)
    const nodes: AudioScheduledSourceNode[] = []
    let alive = true
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 700
    lp.connect(rv.input)
    ;[73.42, 110, 146.83, 220, 293.66].forEach((f, i) => {
      for (const det of [-4, 4]) {
        const o = ctx.createOscillator()
        o.type = i < 2 ? 'sine' : 'triangle'
        o.frequency.value = f
        o.detune.value = det
        const g = ctx.createGain()
        g.gain.value = 0.035 / (1 + i * 0.4)
        nodes.push(this.lfo(ctx, 0.025 + i * 0.01, g.gain.value * 0.7, g.gain))
        o.connect(g).connect(lp)
        o.start()
        nodes.push(o)
      }
    })
    // D major pentatonic, plucked like a soft zither
    const scale = [293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.25, 739.99]
    let last = 3
    const pluck = () => {
      if (!alive) return
      const t = ctx.currentTime
      last = Math.max(0, Math.min(scale.length - 1, last + Math.floor(Math.random() * 5) - 2))
      const o = ctx.createOscillator()
      o.type = 'triangle'
      o.frequency.setValueAtTime(scale[last] * 1.004, t)
      o.frequency.exponentialRampToValueAtTime(scale[last], t + 0.08)
      const f = ctx.createBiquadFilter()
      f.type = 'lowpass'
      f.frequency.setValueAtTime(3200, t)
      f.frequency.exponentialRampToValueAtTime(700, t + 1.5)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.03, t + 0.006)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2)
      const p = ctx.createStereoPanner()
      p.pan.value = Math.random() * 1.2 - 0.6
      o.connect(f).connect(g).connect(p).connect(rv.input)
      o.start(t)
      o.stop(t + 3.3)
      setTimeout(pluck, 1300 + Math.random() * 3800)
    }
    setTimeout(pluck, 1800)
    return {
      out,
      stop: () => {
        alive = false
        nodes.forEach((x) => { try { x.stop() } catch { /* already stopped */ } })
        out.disconnect()
      },
    }
  }

  // ---------- THE CHANDELIER HALL: low drone, electric hum, filament crackle, a slow old melody ----------
  private hall(ctx: AudioContext): Scape {
    const out = ctx.createGain()
    const rv = this.reverb(ctx, 0.75)
    rv.output.connect(out)
    const nodes: AudioScheduledSourceNode[] = []
    let alive = true
    // deep drone
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 380
    lp.connect(rv.input)
    ;[55, 65.41, 82.41].forEach((f, i) => {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator()
        o.type = i === 0 ? 'sine' : 'triangle'
        o.frequency.value = f
        o.detune.value = det
        const g = ctx.createGain()
        g.gain.value = 0.045 / (1 + i * 0.5)
        nodes.push(this.lfo(ctx, 0.02 + i * 0.008, g.gain.value * 0.6, g.gain))
        o.connect(g).connect(lp)
        o.start()
        nodes.push(o)
      }
    })
    // electric hum of old wiring
    const hum = ctx.createOscillator()
    hum.type = 'sawtooth'
    hum.frequency.value = 100
    const hbp = ctx.createBiquadFilter()
    hbp.type = 'bandpass'
    hbp.frequency.value = 200
    hbp.Q.value = 6
    const hg = ctx.createGain()
    hg.gain.value = 0.006
    nodes.push(this.lfo(ctx, 0.13, 0.004, hg.gain))
    hum.connect(hbp).connect(hg).connect(out)
    hum.start()
    nodes.push(hum)
    // filament crackles
    const crackle = () => {
      if (!alive) return
      const t = ctx.currentTime
      const n = this.noiseSource(ctx)
      const hp = ctx.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.value = 2500
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.03, t + 0.003)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05)
      const p = ctx.createStereoPanner()
      p.pan.value = Math.random() * 1.6 - 0.8
      n.connect(hp).connect(g).connect(p).connect(out)
      n.stop(t + 0.08)
      setTimeout(crackle, 1500 + Math.random() * 5000)
    }
    setTimeout(crackle, 2000)
    // a slow, slightly sad old melody (A minor), like a distant music box
    const melody = [440, 523.25, 659.25, 587.33, 523.25, 493.88, 440, 392, 440]
    let step = 0
    const note = () => {
      if (!alive) return
      const t = ctx.currentTime
      const o = ctx.createOscillator()
      o.frequency.value = melody[step % melody.length]
      const trem = ctx.createGain()
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.018, t + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6)
      nodes.push(this.lfo(ctx, 5, 0.3, trem.gain))
      trem.gain.value = 0.7
      o.connect(trem).connect(g).connect(rv.input)
      o.start(t)
      o.stop(t + 2.7)
      step++
      setTimeout(note, step % melody.length === 0 ? 9000 + Math.random() * 6000 : 700)
    }
    setTimeout(note, 4000)
    // Morse code tone
    const beep = ctx.createOscillator()
    beep.frequency.value = 620
    const bg = ctx.createGain()
    bg.gain.value = 0
    beep.connect(bg).connect(rv.input)
    beep.start()
    nodes.push(beep)
    return {
      out,
      stop: () => {
        alive = false
        nodes.forEach((x) => { try { x.stop() } catch { /* already stopped */ } })
        out.disconnect()
      },
      signal: (name) => {
        const t = ctx.currentTime
        if (name === 'morse-on') bg.gain.setTargetAtTime(0.035, t, 0.006)
        else if (name === 'morse-off') bg.gain.setTargetAtTime(0, t, 0.006)
        else if (name === 'presence') {
          // a low swell and a falling, detuned chord as something invisible passes by
          const n = this.noiseSource(ctx)
          const f = ctx.createBiquadFilter()
          f.type = 'lowpass'
          f.frequency.setValueAtTime(120, t)
          f.frequency.linearRampToValueAtTime(700, t + 4)
          f.frequency.linearRampToValueAtTime(100, t + 9)
          const g = ctx.createGain()
          g.gain.setValueAtTime(0, t)
          g.gain.linearRampToValueAtTime(0.18, t + 4)
          g.gain.linearRampToValueAtTime(0, t + 9)
          n.connect(f).connect(g).connect(rv.input)
          n.stop(t + 9.2)
          for (const fr of [110, 116.5, 164.8]) {
            const o = ctx.createOscillator()
            o.type = 'triangle'
            o.frequency.setValueAtTime(fr, t)
            o.frequency.linearRampToValueAtTime(fr * 0.94, t + 9)
            const og = ctx.createGain()
            og.gain.setValueAtTime(0, t)
            og.gain.linearRampToValueAtTime(0.02, t + 3)
            og.gain.linearRampToValueAtTime(0, t + 9)
            o.connect(og).connect(rv.input)
            o.start(t)
            o.stop(t + 9.2)
          }
        }
      },
    }
  }
}
