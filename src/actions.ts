import type { Engine } from './engine/Engine'
import { appStore, settingsStore, WORLD_ORDER, type FlightMode, type WorldId } from './state/store'

let engine: Engine | null = null
let relaxTimer = 0

export function setEngine(e: Engine | null) {
  engine = e
}

export function enterWorld(id: WorldId, mode?: FlightMode) {
  if (!engine) return
  void engine.enterWorld(id, mode)
}

export function backToMenu() {
  stopRelax()
  appStore.set({ settingsOpen: false, uiHidden: false, winterOpen: false })
  void engine?.exitToMenu()
}

export function setMode(m: FlightMode) {
  engine?.setMode(m)
}

export function openWrite() {
  engine?.controls.releasePointer()
  appStore.set({ writeOpen: true, settingsOpen: false })
}

export function toggleWinter() {
  engine?.controls.releasePointer()
  appStore.set((s) => ({ winterOpen: !s.winterOpen, settingsOpen: false }))
}

export function closeWrite() {
  appStore.set({ writeOpen: false })
}

export function writeMessage(text: string) {
  engine?.writeMessage(text)
  appStore.set({ writeOpen: false })
}

export function cycleMode() {
  const m = appStore.get().mode
  setMode(m === 'auto' ? 'free' : 'auto')
}

export function nextWorld(dir = 1) {
  const cur = appStore.get().world
  const i = cur ? WORLD_ORDER.indexOf(cur) : -1
  const next = WORLD_ORDER[(i + dir + WORLD_ORDER.length) % WORLD_ORDER.length]
  enterWorld(next)
}

export function toggleUI() {
  appStore.set((s) => ({ uiHidden: !s.uiHidden, settingsOpen: false }))
}

export function toggleSettings() {
  engine?.controls.releasePointer()
  appStore.set((s) => ({ settingsOpen: !s.settingsOpen, winterOpen: false }))
}

export function toggleSound() {
  settingsStore.set((s) => ({ sound: !s.sound }))
}

export async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    /* fullscreen not allowed here */
  }
}

/** Relax / screensaver mode: autoflight, no interface, optional slow world rotation. */
export function startRelax(world?: WorldId) {
  const s = appStore.get()
  appStore.set({ relax: true, uiHidden: true, settingsOpen: false })
  if (s.screen === 'menu' || world) enterWorld(world ?? s.world ?? 'lights', 'auto')
  else setMode('auto')
  scheduleRelax()
}

function scheduleRelax() {
  clearTimeout(relaxTimer)
  const min = settingsStore.get().relaxCycleMin
  if (min > 0) {
    relaxTimer = window.setTimeout(() => {
      if (!appStore.get().relax) return
      const cur = appStore.get().world
      const i = cur ? WORLD_ORDER.indexOf(cur) : -1
      enterWorld(WORLD_ORDER[(i + 1) % WORLD_ORDER.length], 'auto')
      scheduleRelax()
    }, min * 60_000)
  }
}

export function stopRelax() {
  clearTimeout(relaxTimer)
  if (appStore.get().relax) appStore.set({ relax: false, uiHidden: false })
}

export function quitApp() {
  const d = (window as unknown as { dreamsDesktop?: { quit(): void } }).dreamsDesktop
  if (d) d.quit()
  else window.close()
}

export const isDesktop = typeof window !== 'undefined' && !!(window as unknown as { dreamsDesktop?: unknown }).dreamsDesktop
