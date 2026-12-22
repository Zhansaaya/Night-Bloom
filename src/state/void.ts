import { createStore } from './store'

/** THE VOID: settings of the sound-only horror world (saved separately). */
export interface VoidSettings {
  activity: number // how bold and how many the creatures are
  frequency: number // how often encounters happen (silence between them gets shorter)
  speed: number // creature movement speed
  creatures: number // loudness of the creatures
  ambience: number // loudness of the drone and the wind
  events: boolean // rare unexpected events (circling steps, whispers, calls...)
  steps: boolean // the player's own footsteps
}

export const DEFAULT_VOID: VoidSettings = {
  activity: 1,
  frequency: 1,
  speed: 1,
  creatures: 1,
  ambience: 0.8,
  events: true,
  steps: true,
}

const KEY = 'night-bloom.void.v1'

function num(v: unknown, min: number, max: number, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def
}

function load(): VoidSettings {
  const d = DEFAULT_VOID
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...d }
    const s = JSON.parse(raw) as Partial<VoidSettings>
    return {
      activity: num(s.activity, 0.2, 2, d.activity),
      frequency: num(s.frequency, 0.3, 2.5, d.frequency),
      speed: num(s.speed, 0.5, 1.6, d.speed),
      creatures: num(s.creatures, 0, 1.5, d.creatures),
      ambience: num(s.ambience, 0, 1, d.ambience),
      events: typeof s.events === 'boolean' ? s.events : d.events,
      steps: typeof s.steps === 'boolean' ? s.steps : d.steps,
    }
  } catch {
    return { ...d }
  }
}

export const voidStore = createStore<VoidSettings>(load())

let timer = 0
voidStore.subscribe(() => {
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(voidStore.get()))
    } catch {
      /* storage unavailable */
    }
  }, 250)
})
