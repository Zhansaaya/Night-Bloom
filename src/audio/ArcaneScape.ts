/**
 * ARCANE ABYSS soundscape, synced with every visual event:
 *  - a soft filtered hum that follows the speed of the mouse gesture,
 *  - casting: a fast pitch sweep with an airy reverberated tail,
 *  - incoming spells: a rising whistle placed in 3D around the listener (HRTF panner),
 *  - parry and shield blocks: a crystal-metal chime with a soft sub-bass pulse,
 *  - a calm ambient bed of the abyss that never gets tiring.
 * Positions are given in camera space (the listener sits at the origin looking down -Z).
 */

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface IncomingVoice {
  update(rel: Vec3, closeness: number): void
  stop(): void
}

export interface ArcaneSound {
  gesture(energy: number): void
  cast(power: number, pan: number): void
  bloom(rel: Vec3): void
  incoming(): IncomingVoice
  parry(rel: Vec3): void
  block(rel: Vec3): void
  hit(): void
  shield(on: boolean): void
  volume(v: number): void
}

function noiseBuf(ctx: AudioContext, sec: number) {
  const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return b
}

function impulse(ctx: AudioContext, sec: number, decay: number) {
  const len = Math.floor(ctx.sampleRate * sec)
  const b = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay)
  }
  return b
}

export function createArcaneScape(ctx: AudioContext): { out: GainNode; api: ArcaneSound; stop(): void } {
  const out = ctx.createGain()
  const vol = ctx.createGain()
  vol.gain.value = 0.8
  vol.connect(out)
  const noise = noiseBuf(ctx, 3)
  const conv = ctx.createConvolver()
  conv.buffer = impulse(ctx, 4.5, 2.6)
  const wet = ctx.createGain()
  wet.gain.value = 0.55
  conv.connect(wet).connect(vol)
  const now = () => ctx.currentTime
  const nodes: AudioScheduledSourceNode[] = []
  const filt = (type: BiquadFilterType, f: number, q = 0.7) => {
    const b = ctx.createBiquadFilter()
    b.type = type
    b.frequency.value = f
    b.Q.value = q
    return b
  }
  const noiseSrc = (loop = false) => {
    const s = ctx.createBufferSource()
    s.buffer = noise
    s.loop = loop
    return s
  }
  const pannerAt = (p: Vec3) => {
    const pn = ctx.createPanner()
    pn.panningModel = 'HRTF'
    pn.distanceModel = 'inverse'
    pn.refDistance = 4
    pn.rolloffFactor = 0.9
    pn.positionX.value = p.x
    pn.positionY.value = p.y
    pn.positionZ.value = p.z
    return pn
  }

  // ---------------- the calm bed of the abyss ----------------
  const bed = ctx.createGain()
  bed.gain.value = 0.55
  const bedLP = filt('lowpass', 900)
  bed.connect(bedLP).connect(vol)
  bedLP.connect(conv)
  ;[73.42, 110, 146.83, 164.81, 220, 329.63].forEach((f, i) => {
    for (const det of [-4, 4]) {
      const o = ctx.createOscillator()
      o.type = i < 3 ? 'sine' : 'triangle'
      o.frequency.value = f
      o.detune.value = det
      const g = ctx.createGain()
      const base = 0.03 / (1 + i * 0.6)
      g.gain.value = base
      const lfo = ctx.createOscillator()
      lfo.frequency.value = 0.03 + i * 0.013
      const lg = ctx.createGain()
      lg.gain.value = base * 0.8
      lfo.connect(lg).connect(g.gain)
      o.connect(g).connect(bed)
      o.start()
      lfo.start()
      nodes.push(o, lfo)
    }
  })
  // a faint airy shimmer high above
  const air = noiseSrc(true)
  air.start()
  nodes.push(air)
  const airBP = filt('bandpass', 5200, 3)
  const airG = ctx.createGain()
  airG.gain.value = 0.008
  air.connect(airBP).connect(airG).connect(conv)

  // ---------------- gesture hum ----------------
  const hum = noiseSrc(true)
  hum.start()
  nodes.push(hum)
  const humBP = filt('bandpass', 400, 1.4)
  const humLP = filt('lowpass', 1200)
  const humG = ctx.createGain()
  humG.gain.value = 0
  hum.connect(humBP).connect(humLP).connect(humG).connect(vol)
  humG.connect(conv)
  const humTone = ctx.createOscillator()
  humTone.type = 'triangle'
  humTone.frequency.value = 220
  const humTG = ctx.createGain()
  humTG.gain.value = 0
  const trem = ctx.createOscillator()
  trem.frequency.value = 11
  const tremG = ctx.createGain()
  tremG.gain.value = 0
  trem.connect(tremG).connect(humTG.gain)
  humTone.connect(humTG).connect(humLP)
  humTone.start()
  trem.start()
  nodes.push(humTone, trem)

  // ---------------- shield hum ----------------
  const shieldG = ctx.createGain()
  shieldG.gain.value = 0
  shieldG.connect(vol)
  shieldG.connect(conv)
  ;[110, 165.5, 330.8].forEach((f, i) => {
    const o = ctx.createOscillator()
    o.type = 'sine'
    o.frequency.value = f
    const g = ctx.createGain()
    g.gain.value = 0.05 / (1 + i)
    const l = ctx.createOscillator()
    l.frequency.value = 5 + i * 1.7
    const lg = ctx.createGain()
    lg.gain.value = g.gain.value * 0.5
    l.connect(lg).connect(g.gain)
    o.connect(g).connect(shieldG)
    o.start()
    l.start()
    nodes.push(o, l)
  })

  const chime = (base: number, gain: number, dest: AudioNode, t: number) => {
    for (const [mul, amp, dec] of [[1, 1, 1.6], [2.76, 0.5, 0.9], [5.4, 0.3, 0.5], [8.93, 0.18, 0.3], [1.5, 0.25, 1.1]] as const) {
      const o = ctx.createOscillator()
      o.frequency.value = base * mul * (1 + (Math.random() - 0.5) * 0.004)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(gain * amp, t + 0.004)
      g.gain.exponentialRampToValueAtTime(0.0001, t + dec)
      o.connect(g).connect(dest)
      o.start(t)
      o.stop(t + dec + 0.05)
    }
  }
  const sub = (gain: number, t: number) => {
    const o = ctx.createOscillator()
    o.frequency.setValueAtTime(70, t)
    o.frequency.exponentialRampToValueAtTime(34, t + 0.35)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(gain, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5)
    o.connect(g).connect(vol)
    o.start(t)
    o.stop(t + 0.55)
  }

  const api: ArcaneSound = {
    gesture(e) {
      const t = now()
      const k = Math.max(0, Math.min(1, e))
      humG.gain.setTargetAtTime(0.012 + 0.09 * k * k, t, 0.08)
      humBP.frequency.setTargetAtTime(260 + 2200 * k, t, 0.08)
      humLP.frequency.setTargetAtTime(700 + 3500 * k, t, 0.08)
      humTone.frequency.setTargetAtTime(196 + 196 * k, t, 0.1)
      humTG.gain.setTargetAtTime(0.004 + 0.02 * k, t, 0.1)
      tremG.gain.setTargetAtTime(0.01 * k, t, 0.1)
    },
    cast(power, pan) {
      const t = now()
      const p = ctx.createStereoPanner()
      p.pan.value = Math.max(-0.8, Math.min(0.8, pan))
      p.connect(vol)
      p.connect(conv)
      // the sweep
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.setValueAtTime(220, t)
      o.frequency.exponentialRampToValueAtTime(1800 + 600 * power, t + 0.13)
      o.frequency.exponentialRampToValueAtTime(500, t + 0.4)
      const bp = filt('bandpass', 1400, 2)
      bp.frequency.setValueAtTime(600, t)
      bp.frequency.exponentialRampToValueAtTime(3200, t + 0.15)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.11 * power, t + 0.015)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42)
      o.connect(bp).connect(g).connect(p)
      o.start(t)
      o.stop(t + 0.45)
      // the airy tail
      const n = noiseSrc()
      const hp = filt('highpass', 2200)
      const ng = ctx.createGain()
      ng.gain.setValueAtTime(0, t)
      ng.gain.linearRampToValueAtTime(0.09 * power, t + 0.03)
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.7)
      n.connect(hp).connect(ng).connect(p)
      n.start(t, Math.random() * 2)
      n.stop(t + 0.75)
      sub(0.12 * power, t)
    },
    bloom(rel) {
      const t = now()
      const pn = pannerAt(rel)
      pn.connect(vol)
      pn.connect(conv)
      const n = noiseSrc()
      const bp = filt('bandpass', 3000, 1.5)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.5, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2)
      n.connect(bp).connect(g).connect(pn)
      n.start(t, Math.random() * 2)
      n.stop(t + 1.3)
      chime(1320 + Math.random() * 300, 0.05, pn, t)
    },
    incoming() {
      const t = now()
      const pn = pannerAt({ x: 0, y: 0, z: -80 })
      const g = ctx.createGain()
      g.gain.value = 0
      pn.connect(vol)
      g.connect(pn)
      const o = ctx.createOscillator()
      o.type = 'sine'
      o.frequency.value = 600
      const o2 = ctx.createOscillator()
      o2.type = 'triangle'
      o2.frequency.value = 905
      const og = ctx.createGain()
      og.gain.value = 0.35
      o.connect(g)
      o2.connect(og).connect(g)
      const n = noiseSrc(true)
      const bp = filt('bandpass', 1800, 6)
      const ng = ctx.createGain()
      ng.gain.value = 0.6
      n.connect(bp).connect(ng).connect(g)
      o.start(t)
      o2.start(t)
      n.start(t, Math.random() * 2)
      let alive = true
      return {
        update(rel, c) {
          if (!alive) return
          const tt = now()
          pn.positionX.setTargetAtTime(rel.x, tt, 0.03)
          pn.positionY.setTargetAtTime(rel.y, tt, 0.03)
          pn.positionZ.setTargetAtTime(rel.z, tt, 0.03)
          const k = Math.max(0, Math.min(1, c))
          o.frequency.setTargetAtTime(500 + 1300 * k * k, tt, 0.05)
          o2.frequency.setTargetAtTime(760 + 1900 * k * k, tt, 0.05)
          bp.frequency.setTargetAtTime(1200 + 3500 * k, tt, 0.05)
          g.gain.setTargetAtTime(0.03 + 0.22 * k * k, tt, 0.05)
        },
        stop() {
          if (!alive) return
          alive = false
          const tt = now()
          g.gain.setTargetAtTime(0, tt, 0.03)
          o.stop(tt + 0.2)
          o2.stop(tt + 0.2)
          n.stop(tt + 0.2)
          setTimeout(() => pn.disconnect(), 400)
        },
      }
    },
    parry(rel) {
      const t = now()
      const pn = pannerAt(rel)
      pn.connect(vol)
      pn.connect(conv)
      chime(1046.5, 0.16, pn, t)
      chime(1567.98, 0.08, pn, t + 0.01)
      sub(0.35, t)
      const n = noiseSrc()
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.25, t)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25)
      n.connect(filt('highpass', 3000)).connect(g).connect(pn)
      n.start(t, Math.random() * 2)
      n.stop(t + 0.3)
    },
    block(rel) {
      const t = now()
      const pn = pannerAt(rel)
      pn.connect(vol)
      pn.connect(conv)
      chime(659.25, 0.14, pn, t)
      chime(987.77, 0.07, pn, t)
      sub(0.3, t)
    },
    hit() {
      const t = now()
      sub(0.5, t)
      const n = noiseSrc()
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.3, t)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6)
      n.connect(filt('lowpass', 900)).connect(g).connect(vol)
      n.start(t, Math.random() * 2)
      n.stop(t + 0.65)
    },
    shield(on) {
      shieldG.gain.setTargetAtTime(on ? 1 : 0, now(), on ? 0.06 : 0.2)
    },
    volume(v) {
      vol.gain.setTargetAtTime(v * 1.2, now(), 0.2)
    },
  }

  return {
    out,
    api,
    stop() {
      nodes.forEach((n) => { try { n.stop() } catch { /* already stopped */ } })
      out.disconnect()
    },
  }
}
