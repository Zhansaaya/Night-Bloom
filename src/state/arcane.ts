import { createStore } from './store'

/** ARCANE ABYSS: settings of the spell world (saved separately). */
export type ArcanePreset = 'violet' | 'gold' | 'ice' | 'crimson' | 'emerald' | 'custom'

export const ARCANE_PRESETS: Record<Exclude<ArcanePreset, 'custom'>, { primary: string; secondary: string }> = {
  violet: { primary: '#9b5cff', secondary: '#ff7ad9' },
  gold: { primary: '#ffbf3f', secondary: '#ff7a2a' },
  ice: { primary: '#5fd2ff', secondary: '#d2f6ff' },
  crimson: { primary: '#ff3049', secondary: '#ff9a5a' },
  emerald: { primary: '#33e08c', secondary: '#c3ff6a' },
}

export interface ArcaneSettings {
  preset: ArcanePreset
  primary: string
  secondary: string
  sensitivity: number // gesture sensitivity: higher = smaller swings cast a spell
  enemies: number // incoming spell frequency, 0 = only flight and magic
  volume: number // sound of this world (independent of the master volume)
}

export const DEFAULT_ARCANE: ArcaneSettings = {
  preset: 'violet',
  primary: ARCANE_PRESETS.violet.primary,
  secondary: ARCANE_PRESETS.violet.secondary,
  sensitivity: 1,
  enemies: 1,
  volume: 0.8,
}

const KEY = 'night-bloom.arcane.v1'
const HEX = /^#[0-9a-f]{6}$/i

function num(v: unknown, min: number, max: number, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def
}

function load(): ArcaneSettings {
  const d = DEFAULT_ARCANE
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...d }
    const s = JSON.parse(raw) as Partial<ArcaneSettings>
    const presets = ['violet', 'gold', 'ice', 'crimson', 'emerald', 'custom']
    return {
      preset: presets.includes(s.preset as string) ? (s.preset as ArcanePreset) : d.preset,
      primary: typeof s.primary === 'string' && HEX.test(s.primary) ? s.primary : d.primary,
      secondary: typeof s.secondary === 'string' && HEX.test(s.secondary) ? s.secondary : d.secondary,
      sensitivity: num(s.sensitivity, 0.4, 2.5, d.sensitivity),
      enemies: num(s.enemies, 0, 2, d.enemies),
      volume: num(s.volume, 0, 1, d.volume),
    }
  } catch {
    return { ...d }
  }
}

export const arcaneStore = createStore<ArcaneSettings>(load())

let timer = 0
arcaneStore.subscribe(() => {
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(arcaneStore.get()))
    } catch {
      /* storage unavailable */
    }
  }, 250)
})

/** A custom primary colour gets a matching accent: the hue turned a little, lighter. */
export function accentFor(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  let r = ((n >> 16) & 255) / 255
  let g = ((n >> 8) & 255) / 255
  let b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  let h = 0
  const l = (max + min) / 2
  const dlt = max - min
  const s = dlt === 0 ? 0 : dlt / (1 - Math.abs(2 * l - 1))
  if (dlt !== 0) {
    if (max === r) h = ((g - b) / dlt) % 6
    else if (max === g) h = (b - r) / dlt + 2
    else h = (r - g) / dlt + 4
  }
  h = (h * 60 + 360 + 38) % 360
  const l2 = Math.min(0.78, l + 0.15)
  const c = (1 - Math.abs(2 * l2 - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l2 - c / 2
  ;[r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  const to = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0')
  return `#${to(r)}${to(g)}${to(b)}`
}

export function setPreset(p: Exclude<ArcanePreset, 'custom'>) {
  arcaneStore.set({ preset: p, ...ARCANE_PRESETS[p] })
}

export function setCustomColor(hex: string) {
  arcaneStore.set({ preset: 'custom', primary: hex, secondary: accentFor(hex) })
}
