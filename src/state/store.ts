import { useSyncExternalStore } from 'react'

export type WorldId = 'lights' | 'lake' | 'mirror' | 'neon' | 'forest' | 'lanterns' | 'hall' | 'winter' | 'void' | 'arcane' | 'echoes' | 'ocean'
export type Quality = 'auto' | 'low' | 'medium' | 'high'
export type FlightMode = 'free' | 'auto' | 'observe'
export type Lang = 'ru' | 'en'

export const WORLD_ORDER: WorldId[] = ['lights', 'lake', 'mirror', 'neon', 'forest', 'lanterns', 'hall', 'winter', 'void', 'arcane', 'echoes', 'ocean']

export const WORLD_TITLES: Record<WorldId, string> = {
  lights: 'INFINITE LIGHTS',
  lake: 'FIREFLY LAKE',
  mirror: 'MIRROR UNIVERSE',
  neon: 'INFINITE NEON',
  forest: 'ENCHANTED FOREST',
  lanterns: 'INFINITE LANTERNS',
  hall: 'THE CHANDELIER HALL',
  winter: 'WINTER DREAMS',
  void: 'THE VOID',
  arcane: 'ARCANE ABYSS',
  echoes: 'ECHOES',
  ocean: 'DEEP OCEAN',
}

export interface Settings {
  speed: number // movement speed multiplier
  glow: number // brightness of lights
  bloom: number // bloom intensity multiplier
  particles: number // 0.2 .. 1 share of particles
  quality: Quality
  fpsLimit: number // 0 = unlimited
  sensitivity: number
  invertY: boolean
  sound: boolean
  volume: number
  relaxCycleMin: number // 0 = stay in one world
  showFps: boolean
  lang: Lang
}

export const DEFAULT_SETTINGS: Settings = {
  speed: 1,
  glow: 1,
  bloom: 1,
  particles: 0.8,
  quality: 'auto',
  fpsLimit: 60,
  sensitivity: 1,
  invertY: false,
  sound: true,
  volume: 0.55,
  relaxCycleMin: 5,
  showFps: false,
  lang: 'ru',
}

export interface AppState {
  screen: 'menu' | 'world'
  world: WorldId | null
  mode: FlightMode
  uiHidden: boolean
  settingsOpen: boolean
  relax: boolean
  pointerLocked: boolean
  hintsVisible: boolean
  fullscreen: boolean
  fps: number
  renderScale: number
  error: string | null
  writeOpen: boolean
  winterOpen: boolean
  voidOpen: boolean
  arcaneOpen: boolean
  echoesOpen: boolean
  oceanOpen: boolean
}

type Listener = () => void

export interface Store<T> {
  get(): T
  set(patch: Partial<T> | ((s: T) => Partial<T>)): void
  subscribe(l: Listener): () => void
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial
  const listeners = new Set<Listener>()
  return {
    get: () => state,
    set(patch) {
      const p = typeof patch === 'function' ? patch(state) : patch
      let changed = false
      for (const k in p) {
        if ((state as Record<string, unknown>)[k] !== (p as Record<string, unknown>)[k]) {
          changed = true
          break
        }
      }
      if (!changed) return
      state = { ...state, ...p }
      listeners.forEach((l) => l())
    },
    subscribe(l) {
      listeners.add(l)
      return () => listeners.delete(l)
    },
  }
}

/** Subscribe a component to one slice of a store. Selectors must return primitives or stable objects. */
export function useStore<T extends object, S>(store: Store<T>, selector: (s: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()))
}

// ---------- persisted settings ----------
const KEY = 'infinite-dreams.settings.v1'

function clamp(v: unknown, min: number, max: number, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def
}

function loadSettings(): Settings {
  const d = DEFAULT_SETTINGS
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...d }
    const s = JSON.parse(raw) as Partial<Settings>
    return {
      speed: clamp(s.speed, 0.25, 3, d.speed),
      glow: clamp(s.glow, 0.3, 2, d.glow),
      bloom: clamp(s.bloom, 0, 2, d.bloom),
      particles: clamp(s.particles, 0.2, 1, d.particles),
      quality: (['auto', 'low', 'medium', 'high'] as const).includes(s.quality as Quality) ? (s.quality as Quality) : d.quality,
      fpsLimit: [0, 30, 60, 120].includes(s.fpsLimit as number) ? (s.fpsLimit as number) : d.fpsLimit,
      sensitivity: clamp(s.sensitivity, 0.2, 3, d.sensitivity),
      invertY: typeof s.invertY === 'boolean' ? s.invertY : d.invertY,
      sound: typeof s.sound === 'boolean' ? s.sound : d.sound,
      volume: clamp(s.volume, 0, 1, d.volume),
      relaxCycleMin: [0, 3, 5, 10].includes(s.relaxCycleMin as number) ? (s.relaxCycleMin as number) : d.relaxCycleMin,
      showFps: typeof s.showFps === 'boolean' ? s.showFps : d.showFps,
      lang: s.lang === 'en' || s.lang === 'ru' ? s.lang : d.lang,
    }
  } catch {
    return { ...d }
  }
}

export const settingsStore = createStore<Settings>(loadSettings())

let saveTimer = 0
settingsStore.subscribe(() => {
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(settingsStore.get()))
    } catch {
      /* storage unavailable (private mode) - settings live for this session only */
    }
  }, 250)
})

export const appStore = createStore<AppState>({
  screen: 'menu',
  world: null,
  mode: 'auto',
  uiHidden: false,
  settingsOpen: false,
  relax: false,
  pointerLocked: false,
  hintsVisible: true,
  fullscreen: false,
  fps: 0,
  renderScale: 1,
  error: null,
  writeOpen: false,
  winterOpen: false,
  voidOpen: false,
  arcaneOpen: false,
  echoesOpen: false,
  oceanOpen: false,
})
