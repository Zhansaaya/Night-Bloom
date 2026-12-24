import { createStore } from './store'

/** DEEP OCEAN / INFINITE TIDE: settings of the ocean world (saved separately). */
export type OceanPalette = 'abyss' | 'moon' | 'aurora' | 'sunset'

export const OCEAN_PALETTE_ORDER: OceanPalette[] = ['abyss', 'moon', 'aurora', 'sunset']

/** colours of a palette (linear-ish values for the shaders) */
export interface PaletteColors {
  deep: string // water far below
  water: string // lit swell colour
  skyTop: string
  horizon: string // the glow where water meets space
  glow: string // bioluminescence, beacons, rays
  nebulaA: string
  nebulaB: string
  star: string
  moon: string // the moon (a low warm sun at sunset) and its path on the water
  moonElev: number // radians above the horizon
}

export const OCEAN_PALETTES: Record<OceanPalette, PaletteColors> = {
  // deep abyss: dark blue, turquoise, silver
  abyss: { deep: '#01040c', water: '#0b2a46', skyTop: '#01030a', horizon: '#0f2f4a', glow: '#38e0d0', nebulaA: '#1b3f7a', nebulaB: '#1e6f76', star: '#dfe8ff', moon: '#cfe4ff', moonElev: 0.2 },
  // moonlit calm: cold graphite, pale cyan, moon white
  moon: { deep: '#030507', water: '#1c2730', skyTop: '#04060a', horizon: '#273644', glow: '#a8eef5', nebulaA: '#2a3442', nebulaB: '#3b4a58', star: '#f4f7ff', moon: '#f3f6ff', moonElev: 0.26 },
  // aurora: emerald, deep indigo, soft violet
  aurora: { deep: '#02030c', water: '#0d1a3c', skyTop: '#03031a', horizon: '#14244a', glow: '#3dffb0', nebulaA: '#1fa877', nebulaB: '#6a43c8', star: '#e3ffef', moon: '#dcfff0', moonElev: 0.22 },
  // warm sunset horizon: muted amber, dark sapphire, dusty rose
  sunset: { deep: '#03040e', water: '#1a2447', skyTop: '#060a22', horizon: '#5a3448', glow: '#ffb070', nebulaA: '#7a3a5a', nebulaB: '#c07a4a', star: '#fff1e0', moon: '#ffc07a', moonElev: 0.07 },
}

export interface OceanSettings {
  palette: OceanPalette
  altitude: number // flight height above the water, metres
  swell: number // strength of the long swell
  density: number // stars and plankton
  glow: number // brightness of the glow (bloom)
  oceanVolume: number
  spaceVolume: number
}

export const DEFAULT_OCEAN: OceanSettings = {
  palette: 'abyss',
  altitude: 9,
  swell: 1,
  density: 1,
  glow: 1,
  oceanVolume: 0.8,
  spaceVolume: 0.6,
}

const KEY = 'night-bloom.ocean.v1'

function num(v: unknown, min: number, max: number, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def
}

function load(): OceanSettings {
  const d = DEFAULT_OCEAN
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...d }
    const s = JSON.parse(raw) as Partial<OceanSettings>
    return {
      palette: OCEAN_PALETTE_ORDER.includes(s.palette as OceanPalette) ? (s.palette as OceanPalette) : d.palette,
      altitude: num(s.altitude, 2.5, 45, d.altitude),
      swell: num(s.swell, 0, 2, d.swell),
      density: num(s.density, 0.2, 2, d.density),
      glow: num(s.glow, 0.2, 2, d.glow),
      oceanVolume: num(s.oceanVolume, 0, 1, d.oceanVolume),
      spaceVolume: num(s.spaceVolume, 0, 1, d.spaceVolume),
    }
  } catch {
    return { ...d }
  }
}

export const oceanStore = createStore<OceanSettings>(load())

let timer = 0
oceanStore.subscribe(() => {
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(oceanStore.get()))
    } catch {
      /* storage unavailable */
    }
  }, 250)
})
