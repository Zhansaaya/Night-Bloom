import { createStore } from './store'

/** ECHOES / WHISPERING LIGHTS: settings of the ghost-light world (saved separately). */
export type EchoesBackground = 'black' | 'mist'

export interface EchoesSettings {
  background: EchoesBackground
  density: number // how many ghost lights
  sizeSpread: number // 0 = all similar, 1 = from tiny sparks to big glowing spheres
  speedMix: number // 0 = mostly slow drifters, 1 = mostly fast sprinters
  emotionMix: number // 0 = mostly crying, 1 = mostly laughing
  voices: number // voice volume
  flybys: number // how often a light flies right past the camera
}

export const DEFAULT_ECHOES: EchoesSettings = {
  background: 'black',
  density: 1,
  sizeSpread: 0.6,
  speedMix: 0.5,
  emotionMix: 0.5,
  voices: 0.8,
  flybys: 1,
}

const KEY = 'night-bloom.echoes.v1'

function num(v: unknown, min: number, max: number, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def
}

function load(): EchoesSettings {
  const d = DEFAULT_ECHOES
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...d }
    const s = JSON.parse(raw) as Partial<EchoesSettings>
    return {
      background: s.background === 'mist' || s.background === 'black' ? s.background : d.background,
      density: num(s.density, 0.2, 1.6, d.density),
      sizeSpread: num(s.sizeSpread, 0, 1, d.sizeSpread),
      speedMix: num(s.speedMix, 0, 1, d.speedMix),
      emotionMix: num(s.emotionMix, 0, 1, d.emotionMix),
      voices: num(s.voices, 0, 1, d.voices),
      flybys: num(s.flybys, 0, 2, d.flybys),
    }
  } catch {
    return { ...d }
  }
}

export const echoesStore = createStore<EchoesSettings>(load())

let timer = 0
echoesStore.subscribe(() => {
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(echoesStore.get()))
    } catch {
      /* storage unavailable */
    }
  }, 250)
})
