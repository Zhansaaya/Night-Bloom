/**
 * ECHOES soundscape: the voices of the ghost lights.
 * A few voice slots (5) are given to the nearest lights; each slot has an HRTF panner placed at
 * its light (camera-space coordinates: the listener sits at the origin looking down -Z), a
 * reverb send and a small echo. Voices are synthesized from a glottal-like source (sawtooth +
 * breath noise) through three formant filters:
 *   child (high), woman (mid-high), man (low);
 *   crying: falling sobs with vibrato and tremor, gasping breaths;
 *   laughing: short rising "ha" pulses with an echo;
 *   whisper: formant-shaped noise when a light flies right past;
 *   humming: a soft closed-mouth tune of the calm lights.
 * Doppler: every pitch and formant follows the closing speed of its light (detune).
 */

export interface Vec3 {
  x: number
  y: number
  z: number
}

export type VoiceKind = 'child' | 'woman' | 'man'
export type Emotion = 'cry' | 'laugh' | 'whisper' | 'hum'

export interface EchoSlot {
  setPos(rel: Vec3): void
  setDoppler(mul: number): void
  /** says something; returns how many seconds it takes */
  speak(kind: VoiceKind, emotion: Emotion, intensity: number): number
  silence(): void
}

export interface EchoesSound {
  readonly slots: EchoSlot[]
  volume(v: number): void
}

const VOWELS: Record<string, [number, number, number]> = {
  a: [730, 1090, 2440],
  o: [570, 840, 2410],
  u: [300, 870, 2240],
  e: [530, 1840, 2480],
  i: [270, 2290, 3010],
  y: [500, 1500, 2500],
}

const KIND: Record<VoiceKind, { f0: [number, number]; scale: number }> = {
  child: { f0: [300, 390], scale: 1.28 },
  woman: { f0: [195, 250], scale: 1.14 },
  man: { f0: [98, 128], scale: 1 },
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]

export function createEchoesScape(ctx: AudioContext): { out: GainNode; api: EchoesSound; stop(): void } {
  const out = ctx.createGain()
  const vol = ctx.createGain()
  vol.gain.value = 0.8
  vol.connect(out)
  const now = () => ctx.currentTime
  const nodes: AudioScheduledSourceNode[] = []

  // noise + a soft, wide reverb
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const nd = noise.getChannelData(0)
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1
  const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 4), ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch)
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.4)
  }
  const conv = ctx.createConvolver()
  conv.buffer = ir
  const wet = ctx.createGain()
  wet.gain.value = 0.6
  conv.connect(wet).connect(vol)

  // a quiet airy bed so the silence between voices is never dead
  const bed = ctx.createBufferSource()
  bed.buffer = noise
  bed.loop = true
  const bedF = ctx.createBiquadFilter()
  bedF.type = 'bandpass'
  bedF.frequency.value = 700
  bedF.Q.value = 0.6
  const bedG = ctx.createGain()
  bedG.gain.value = 0.012
  const bedL = ctx.createOscillator()
  bedL.frequency.value = 0.04
  const bedLG = ctx.createGain()
  bedLG.gain.value = 0.008
  bedL.connect(bedLG).connect(bedG.gain)
  bed.connect(bedF).connect(bedG).connect(conv)
  bed.start()
  bedL.start()
  nodes.push(bed, bedL)
  ;[110, 164.8, 220].forEach((f, i) => {
    const o = ctx.createOscillator()
    o.frequency.value = f
    const g = ctx.createGain()
    g.gain.value = 0.006 / (1 + i)
    o.connect(g).connect(conv)
    o.start()
    nodes.push(o)
  })

  const makeSlot = (): EchoSlot => {
    const bus = ctx.createGain()
    const panner = ctx.createPanner()
    panner.panningModel = 'HRTF'
    panner.distanceModel = 'inverse'
    panner.refDistance = 3
    panner.rolloffFactor = 1
    panner.maxDistance = 300
    const send = ctx.createGain()
    send.gain.value = 0.45
    // a small echo (mostly heard on laughter)
    const delay = ctx.createDelay(1)
    delay.delayTime.value = 0.23
    const fb = ctx.createGain()
    fb.gain.value = 0.32
    const echoIn = ctx.createGain()
    echoIn.gain.value = 0
    bus.connect(panner)
    bus.connect(echoIn).connect(delay).connect(fb).connect(delay)
    delay.connect(panner)
    panner.connect(vol)
    panner.connect(send).connect(conv)
    let dopplerCents = 0
    const detunable = new Set<AudioParam>()
    let busyUntil = 0

    const track = (p: AudioParam, until: number) => {
      detunable.add(p)
      p.value = dopplerCents
      setTimeout(() => detunable.delete(p), Math.max(0, (until - now()) * 1000 + 200))
    }

    /** a voiced sound through formants; returns its end time */
    const voiced = (
      kind: VoiceKind,
      t0: number,
      dur: number,
      f0From: number,
      f0To: number,
      vowelFrom: string,
      vowelTo: string,
      peak: number,
      breath: number,
      vibHz: number,
      vibDepth: number,
      tremolo: number,
      lowpass: number,
    ) => {
      const scale = KIND[kind].scale
      const end = t0 + dur
      const src = ctx.createOscillator()
      src.type = 'sawtooth'
      src.frequency.setValueAtTime(f0From, t0)
      src.frequency.exponentialRampToValueAtTime(Math.max(40, f0To), end)
      track(src.detune, end)
      if (vibHz > 0) {
        const v = ctx.createOscillator()
        v.frequency.value = vibHz
        const vg = ctx.createGain()
        vg.gain.value = f0From * vibDepth
        v.connect(vg).connect(src.frequency)
        v.start(t0)
        v.stop(end + 0.05)
      }
      const n = ctx.createBufferSource()
      n.buffer = noise
      const ng = ctx.createGain()
      ng.gain.value = breath
      const sg = ctx.createGain()
      sg.gain.value = 1 - breath * 0.6
      const mix = ctx.createGain()
      src.connect(sg).connect(mix)
      n.connect(ng).connect(mix)
      const sum = ctx.createGain()
      const vf = VOWELS[vowelFrom]
      const vt = VOWELS[vowelTo]
      ;[0, 1, 2].forEach((k) => {
        const bp = ctx.createBiquadFilter()
        bp.type = 'bandpass'
        bp.Q.value = [7, 11, 14][k]
        bp.frequency.setValueAtTime(vf[k] * scale, t0)
        bp.frequency.linearRampToValueAtTime(vt[k] * scale, end)
        track(bp.detune, end)
        const g = ctx.createGain()
        g.gain.value = [1, 0.5, 0.22][k]
        mix.connect(bp).connect(g).connect(sum)
      })
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = lowpass
      const env = ctx.createGain()
      env.gain.setValueAtTime(0, t0)
      env.gain.linearRampToValueAtTime(peak, t0 + Math.min(0.06, dur * 0.25))
      env.gain.setValueAtTime(peak * 0.85, end - Math.min(0.15, dur * 0.35))
      env.gain.linearRampToValueAtTime(0, end)
      if (tremolo > 0) {
        const tr = ctx.createOscillator()
        tr.frequency.value = rnd(6, 8)
        const tg = ctx.createGain()
        tg.gain.value = peak * tremolo
        tr.connect(tg).connect(env.gain)
        tr.start(t0)
        tr.stop(end + 0.05)
      }
      sum.connect(lp).connect(env).connect(bus)
      src.start(t0)
      src.stop(end + 0.05)
      n.start(t0, Math.random())
      n.stop(end + 0.05)
      return end
    }

    /** breath noise (gasp, sigh, aspiration, whisper) through formants */
    const breathy = (kind: VoiceKind, t0: number, dur: number, vowelFrom: string, vowelTo: string, peak: number, hp: number) => {
      const scale = KIND[kind].scale
      const end = t0 + dur
      const n = ctx.createBufferSource()
      n.buffer = noise
      const h = ctx.createBiquadFilter()
      h.type = 'highpass'
      h.frequency.value = hp
      const sum = ctx.createGain()
      n.connect(h)
      ;[0, 1, 2].forEach((k) => {
        const bp = ctx.createBiquadFilter()
        bp.type = 'bandpass'
        bp.Q.value = [5, 8, 10][k]
        bp.frequency.setValueAtTime(VOWELS[vowelFrom][k] * scale, t0)
        bp.frequency.linearRampToValueAtTime(VOWELS[vowelTo][k] * scale, end)
        track(bp.detune, end)
        const g = ctx.createGain()
        g.gain.value = [0.7, 1, 0.6][k]
        h.connect(bp).connect(g).connect(sum)
      })
      const env = ctx.createGain()
      env.gain.setValueAtTime(0, t0)
      env.gain.linearRampToValueAtTime(peak, t0 + dur * 0.4)
      env.gain.linearRampToValueAtTime(0, end)
      sum.connect(env).connect(bus)
      n.start(t0, Math.random())
      n.stop(end + 0.05)
      return end
    }

    const speak = (kind: VoiceKind, emotion: Emotion, intensity: number) => {
      const t = Math.max(now() + 0.02, busyUntil)
      const k = KIND[kind]
      const f0 = rnd(k.f0[0], k.f0[1])
      const g = 0.14 * intensity
      let end = t
      echoIn.gain.setTargetAtTime(emotion === 'laugh' ? 0.6 : 0.15, t, 0.05)
      if (emotion === 'cry') {
        // sobs: a gasp, then a falling, trembling wail
        let tt = t
        const sobs = Math.floor(rnd(2, 4.99))
        for (let i = 0; i < sobs; i++) {
          tt = breathy(kind, tt, rnd(0.2, 0.3), 'u', 'i', g * 0.35, 900) + 0.03
          const d = rnd(0.55, 1.1)
          const v = pick(['u', 'a', 'y', 'o'])
          tt = voiced(kind, tt, d, f0 * rnd(1.15, 1.35), f0 * rnd(0.7, 0.85), v, pick(['u', 'y']), g, 0.35, rnd(6, 7.5), 0.03, 0.3, 2600) + rnd(0.2, 0.45)
        }
        end = tt
      } else if (emotion === 'laugh') {
        // "ha-ha-ha": short rising pulses with an aspirated onset
        const n = Math.floor(rnd(4, 8.99))
        const vowel = kind === 'child' ? pick(['i', 'e', 'a']) : pick(['a', 'a', 'e', 'o'])
        let tt = t
        for (let i = 0; i < n; i++) {
          const rise = 1 + (i / n) * rnd(0.2, 0.4)
          breathy(kind, tt, 0.035, vowel, vowel, g * 0.5, 1200)
          voiced(kind, tt + 0.02, rnd(0.08, 0.12), f0 * rise * rnd(1.05, 1.15), f0 * rise * 0.95, vowel, vowel, g * (0.8 + 0.2 * Math.random()), 0.25, 0, 0, 0, 3800)
          tt += rnd(0.16, 0.2)
        }
        end = tt + 0.1
      } else if (emotion === 'whisper') {
        end = breathy(kind, t, rnd(0.7, 1.1), pick(['o', 'u']), pick(['i', 'a', 'e']), g * 1.1, 1100)
        breathy(kind, t + 0.1, 0.5, 'i', 'i', g * 0.3, 4000)
      } else {
        // a soft hum: two or three gentle notes with the mouth closed
        const notes = Math.floor(rnd(2, 3.99))
        let tt = t
        let f = f0 * 0.9
        for (let i = 0; i < notes; i++) {
          const d = rnd(0.5, 0.9)
          const nf = f * pick([1, 1.122, 1.189, 0.891, 1.335])
          tt = voiced(kind, tt, d, f, nf, 'u', 'u', g * 0.55, 0.1, 5, 0.008, 0, 650) + 0.05
          f = nf
        }
        end = tt
      }
      busyUntil = end
      return end - now()
    }

    return {
      setPos(p) {
        const t = now()
        panner.positionX.setTargetAtTime(p.x, t, 0.03)
        panner.positionY.setTargetAtTime(p.y, t, 0.03)
        panner.positionZ.setTargetAtTime(p.z, t, 0.03)
      },
      setDoppler(mul) {
        dopplerCents = 1200 * Math.log2(Math.max(0.5, Math.min(2, mul)))
        const t = now()
        detunable.forEach((p) => p.setTargetAtTime(dopplerCents, t, 0.05))
      },
      speak,
      silence() {
        // a light left the slot: fade whatever it was saying
        const t = now()
        bus.gain.cancelScheduledValues(t)
        bus.gain.setTargetAtTime(0, t, 0.15)
        bus.gain.setTargetAtTime(1, t + 0.8, 0.05)
        busyUntil = t + 0.8
      },
    }
  }

  const slots = Array.from({ length: 5 }, makeSlot)
  return {
    out,
    api: {
      slots,
      volume(v) {
        vol.gain.setTargetAtTime(v * 1.3, now(), 0.2)
      },
    },
    stop() {
      nodes.forEach((n) => { try { n.stop() } catch { /* already stopped */ } })
      out.disconnect()
    },
  }
}
