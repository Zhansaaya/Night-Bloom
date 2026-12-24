/**
 * DEEP OCEAN soundscape, following the camera's height above the water and the swell:
 *  - slow surf and the deep breathing of the waves (brown/pink noise with slow LFOs),
 *  - a quiet cosmic drone with rare crystal overtones; the higher the camera, the purer and
 *    sparser the upper layer and the quieter the sea,
 *  - light drops and ripples when flying low over the water.
 * Two independent volumes: the ocean and the space above it.
 */

export interface OceanSound {
  update(altitude: number, swell: number, oceanVol: number, spaceVol: number): void
}

export function createOceanScape(ctx: AudioContext): { out: GainNode; api: OceanSound; stop(): void } {
  const out = ctx.createGain()
  const now = () => ctx.currentTime
  const nodes: AudioScheduledSourceNode[] = []
  let alive = true
  const state = { altitude: 9, swell: 1 }

  const len = ctx.sampleRate * 4
  const brown = ctx.createBuffer(2, len, ctx.sampleRate)
  const pink = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const b = brown.getChannelData(ch)
    const p = pink.getChannelData(ch)
    let last = 0
    let b0 = 0, b1 = 0, b2 = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      last = (last + 0.02 * w) / 1.02
      b[i] = last * 3.5
      b0 = 0.997 * b0 + w * 0.029591
      b1 = 0.985 * b1 + w * 0.032534
      b2 = 0.95 * b2 + w * 0.048056
      p[i] = (b0 + b1 + b2 + w * 0.1848) * 0.35
    }
  }
  const ir = ctx.createBuffer(2, ctx.sampleRate * 5, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch)
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.8)
  }
  const conv = ctx.createConvolver()
  conv.buffer = ir
  const wet = ctx.createGain()
  wet.gain.value = 0.7
  conv.connect(wet).connect(out)

  const oceanBus = ctx.createGain()
  oceanBus.connect(out)
  const spaceBus = ctx.createGain()
  spaceBus.connect(out)
  spaceBus.connect(conv)

  const loop = (buf: AudioBuffer) => {
    const s = ctx.createBufferSource()
    s.buffer = buf
    s.loop = true
    s.start(0, Math.random() * 3)
    nodes.push(s)
    return s
  }
  const lfo = (f: number, depth: number, target: AudioParam, phase = 0) => {
    const o = ctx.createOscillator()
    o.frequency.value = f
    const g = ctx.createGain()
    g.gain.value = depth
    o.connect(g).connect(target)
    o.start(now() + phase)
    nodes.push(o)
  }

  // ---------------- the sea ----------------
  // surf: a slow swell of filtered brown noise
  const surfLP = ctx.createBiquadFilter()
  surfLP.type = 'lowpass'
  surfLP.frequency.value = 500
  const surfG = ctx.createGain()
  surfG.gain.value = 0.25
  loop(brown).connect(surfLP).connect(surfG).connect(oceanBus)
  lfo(0.085, 0.2, surfG.gain)
  lfo(0.085, 300, surfLP.frequency)
  // the breathing of the deep: pink noise through a low band, another slow rhythm
  const breathBP = ctx.createBiquadFilter()
  breathBP.type = 'bandpass'
  breathBP.frequency.value = 260
  breathBP.Q.value = 0.7
  const breathG = ctx.createGain()
  breathG.gain.value = 0.09
  loop(pink).connect(breathBP).connect(breathG).connect(oceanBus)
  lfo(0.052, 0.08, breathG.gain, 3)
  lfo(0.052, 120, breathBP.frequency, 3)
  // a far hiss of foam
  const hissHP = ctx.createBiquadFilter()
  hissHP.type = 'highpass'
  hissHP.frequency.value = 2500
  const hissG = ctx.createGain()
  hissG.gain.value = 0.012
  loop(pink).connect(hissHP).connect(hissG).connect(oceanBus)
  lfo(0.11, 0.01, hissG.gain, 1)

  // ---------------- the space ----------------
  const droneG = ctx.createGain()
  droneG.gain.value = 0.5
  const droneLP = ctx.createBiquadFilter()
  droneLP.type = 'lowpass'
  droneLP.frequency.value = 700
  droneG.connect(droneLP).connect(spaceBus)
  ;[55, 82.41, 110, 164.81, 246.94].forEach((f, i) => {
    for (const det of [-3, 3]) {
      const o = ctx.createOscillator()
      o.type = i < 2 ? 'sine' : 'triangle'
      o.frequency.value = f
      o.detune.value = det
      const g = ctx.createGain()
      g.gain.value = 0.035 / (1 + i * 0.7)
      lfo(0.017 + i * 0.009, g.gain.value * 0.7, g.gain, i)
      o.connect(g).connect(droneG)
      o.start()
      nodes.push(o)
    }
  })
  // the upper layer: a thin, clean shimmer that grows with altitude
  const highG = ctx.createGain()
  highG.gain.value = 0.2
  highG.connect(spaceBus)
  ;[880, 1318.5, 1760].forEach((f, i) => {
    const o = ctx.createOscillator()
    o.frequency.value = f
    const g = ctx.createGain()
    g.gain.value = 0.006 / (1 + i)
    lfo(0.03 + i * 0.013, g.gain.value, g.gain, i * 2)
    o.connect(g).connect(highG)
    o.start()
    nodes.push(o)
  })

  // rare crystal overtones (sparser and purer high above the sea)
  const crystal = () => {
    if (!alive) return
    const t = now()
    const high = Math.min(1, state.altitude / 35)
    const notes = [1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093]
    const f = notes[Math.floor(Math.random() * notes.length)] * (high > 0.6 && Math.random() < 0.5 ? 2 : 1)
    const pan = ctx.createStereoPanner()
    pan.pan.value = Math.random() * 1.6 - 0.8
    pan.connect(spaceBus)
    const parts = high > 0.5 ? [[1, 1]] : [[1, 1], [2.01, 0.3], [3.02, 0.12]]
    for (const [m, a] of parts) {
      const o = ctx.createOscillator()
      o.frequency.value = f * m
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.03 * a, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 4)
      o.connect(g).connect(pan)
      o.start(t)
      o.stop(t + 4.1)
    }
    setTimeout(crystal, (6000 + Math.random() * 12000) * (1 + high))
  }
  setTimeout(crystal, 5000)

  // drops and ripples when flying low
  const drops = () => {
    if (!alive) return
    const low = 1 - Math.min(1, Math.max(0, (state.altitude - 2) / 6))
    if (low > 0.05) {
      const t = now()
      const count = 1 + Math.floor(Math.random() * 3)
      for (let i = 0; i < count; i++) {
        const at = t + i * (0.05 + Math.random() * 0.12)
        const o = ctx.createOscillator()
        const f = 900 + Math.random() * 1400
        o.frequency.setValueAtTime(f, at)
        o.frequency.exponentialRampToValueAtTime(f * 0.55, at + 0.09)
        const g = ctx.createGain()
        g.gain.setValueAtTime(0, at)
        g.gain.linearRampToValueAtTime(0.035 * low, at + 0.004)
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.12)
        const pan = ctx.createStereoPanner()
        pan.pan.value = Math.random() * 1.6 - 0.8
        o.connect(g).connect(pan).connect(oceanBus)
        pan.connect(conv)
        o.start(at)
        o.stop(at + 0.15)
      }
    }
    setTimeout(drops, 700 + Math.random() * 2200)
  }
  setTimeout(drops, 2000)

  return {
    out,
    api: {
      update(altitude, swell, oceanVol, spaceVol) {
        state.altitude = altitude
        state.swell = swell
        const t = now()
        const h = Math.min(1, Math.max(0, (altitude - 2) / 40))
        // the sea grows quieter and further away as you rise
        oceanBus.gain.setTargetAtTime(oceanVol * (0.4 + 0.8 * Math.min(1.5, swell)) * (1.1 - 0.75 * h), t, 0.5)
        surfLP.frequency.setTargetAtTime(380 + 300 * (1 - h) * Math.min(1.5, swell), t, 0.8)
        spaceBus.gain.setTargetAtTime(spaceVol * (0.6 + 0.6 * h), t, 0.5)
        highG.gain.setTargetAtTime(0.05 + 0.6 * h, t, 1)
        droneLP.frequency.setTargetAtTime(500 + 900 * h, t, 1)
      },
    },
    stop() {
      alive = false
      nodes.forEach((n) => { try { n.stop() } catch { /* already stopped */ } })
      out.disconnect()
    },
  }
}
