import { createStore } from './store'

/** WINTER DREAMS: weather modes and the winter-only settings (saved separately). */
export type WeatherMode = 'snowy' | 'blizzard' | 'forest' | 'silent'

export const WEATHER_ORDER: WeatherMode[] = ['snowy', 'blizzard', 'forest', 'silent']

export interface WinterSettings {
  mode: WeatherMode
  snow: number // snow density multiplier
  fall: number // snowfall speed multiplier
  wind: number // wind strength multiplier
  windDir: number // degrees, 0 = wind blows towards -Z (into the screen at the start)
  fog: number // fog density multiplier
  lanterns: number // lantern quantity multiplier
  lanternBright: number
  moon: number // moon brightness multiplier
  ambience: number // winter sound volume (independent of the master volume)
}

export const DEFAULT_WINTER: WinterSettings = {
  mode: 'snowy',
  snow: 1,
  fall: 1,
  wind: 1,
  windDir: 35,
  fog: 1,
  lanterns: 1,
  lanternBright: 1,
  moon: 1,
  ambience: 0.8,
}

const KEY = 'night-bloom.winter.v1'

function num(v: unknown, min: number, max: number, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def
}

function load(): WinterSettings {
  const d = DEFAULT_WINTER
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...d }
    const s = JSON.parse(raw) as Partial<WinterSettings>
    return {
      mode: WEATHER_ORDER.includes(s.mode as WeatherMode) ? (s.mode as WeatherMode) : d.mode,
      snow: num(s.snow, 0, 2, d.snow),
      fall: num(s.fall, 0.2, 2.5, d.fall),
      wind: num(s.wind, 0, 2, d.wind),
      windDir: num(s.windDir, 0, 360, d.windDir),
      fog: num(s.fog, 0, 2.5, d.fog),
      lanterns: num(s.lanterns, 0, 2, d.lanterns),
      lanternBright: num(s.lanternBright, 0.2, 2, d.lanternBright),
      moon: num(s.moon, 0.2, 2, d.moon),
      ambience: num(s.ambience, 0, 1, d.ambience),
    }
  } catch {
    return { ...d }
  }
}

export const winterStore = createStore<WinterSettings>(load())

let timer = 0
winterStore.subscribe(() => {
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(winterStore.get()))
    } catch {
      /* storage unavailable */
    }
  }, 250)
})

export function nextWeather(dir = 1) {
  const m = winterStore.get().mode
  const i = WEATHER_ORDER.indexOf(m)
  winterStore.set({ mode: WEATHER_ORDER[(i + dir + WEATHER_ORDER.length) % WEATHER_ORDER.length] })
}
