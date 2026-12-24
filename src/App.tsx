import { useEffect, useRef } from 'react'
import { Engine } from './engine/Engine'
import { appStore, settingsStore, useStore, WORLD_ORDER } from './state/store'
import { useT } from './state/i18n'
import {
  backToMenu, cycleMode, enterWorld, setEngine, setMode, startRelax, stopRelax, toggleFullscreen,
  toggleSettings, toggleUI, openWrite, toggleWinter, toggleVoid, toggleArcane, toggleEchoes, toggleOcean,
} from './actions'
import { nextWeather } from './state/winter'
import Menu from './ui/Menu'
import Hud from './ui/Hud'
import SettingsPanel from './ui/SettingsPanel'

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const screen = useStore(appStore, (s) => s.screen)
  const error = useStore(appStore, (s) => s.error)
  const settingsOpen = useStore(appStore, (s) => s.settingsOpen)
  const t = useT()

  // The 3D engine lives outside React: React only draws the interface on top of it.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let engine: Engine | null = null
    try {
      engine = new Engine(canvas)
      setEngine(engine)
      // ?relax=1 (or the desktop app's --screensaver switch) starts straight in relax mode
      if (new URLSearchParams(location.search).has('relax')) startRelax('lights')
    } catch {
      appStore.set({ error: 'webgl' })
    }
    return () => {
      setEngine(null)
      engine?.dispose()
    }
  }, [])

  // Global hotkeys (by physical key, so they work with a Russian keyboard layout too)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT') return
      const s = appStore.get()
      if (s.relax) {
        if (!['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft'].includes(e.code)) {
          stopRelax()
          e.preventDefault()
        }
        return
      }
      if (e.code === 'KeyF' || e.code === 'F11') {
        e.preventDefault()
        void toggleFullscreen()
        return
      }
      if (s.screen !== 'world') return
      switch (e.code) {
        case 'KeyH':
          toggleUI()
          break
        case 'Enter':
        case 'NumpadEnter':
          if (s.world === 'hall') {
            e.preventDefault()
            openWrite()
          } else if (s.world === 'winter') {
            e.preventDefault()
            toggleWinter()
          } else if (s.world === 'void') {
            e.preventDefault()
            toggleVoid()
          } else if (s.world === 'arcane') {
            e.preventDefault()
            toggleArcane()
          } else if (s.world === 'echoes') {
            e.preventDefault()
            toggleEchoes()
          } else if (s.world === 'ocean') {
            e.preventDefault()
            toggleOcean()
          }
          break
        case 'KeyN':
          if (s.world === 'winter') nextWeather()
          break
        case 'KeyM':
          backToMenu()
          break
        case 'KeyP':
          cycleMode()
          break
        case 'KeyO':
          setMode(s.mode === 'observe' ? 'free' : 'observe')
          break
        case 'Tab':
          e.preventDefault()
          toggleSettings()
          break
        case 'Escape':
          if (s.settingsOpen || s.winterOpen || s.voidOpen || s.arcaneOpen || s.echoesOpen || s.oceanOpen) appStore.set({ settingsOpen: false, winterOpen: false, voidOpen: false, arcaneOpen: false, echoesOpen: false, oceanOpen: false })
          break
        case 'Slash':
        case 'F1':
          e.preventDefault()
          appStore.set({ hintsVisible: !s.hintsVisible })
          break
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
        case 'Digit4':
        case 'Digit5':
        case 'Digit6':
        case 'Digit7':
        case 'Digit8':
        case 'Digit9':
        case 'Digit0':
        case 'Minus':
        case 'NumpadSubtract':
        case 'Equal':
        case 'NumpadAdd': {
          const n = e.code.startsWith('Digit') ? Number(e.code.slice(-1)) : e.code === 'Equal' || e.code === 'NumpadAdd' ? 12 : 11
          const w = WORLD_ORDER[(n === 0 ? 10 : n) - 1]
          if (w !== s.world) enterWorld(w)
          break
        }
      }
    }
    const onFs = () => appStore.set({ fullscreen: !!document.fullscreenElement })
    window.addEventListener('keydown', onKey)
    document.addEventListener('fullscreenchange', onFs)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('fullscreenchange', onFs)
    }
  }, [])

  // keep the document language in sync
  const lang = useStore(settingsStore, (s) => s.lang)
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  return (
    <div className="app">
      <canvas ref={canvasRef} className={`scene ${screen === 'world' ? 'active' : ''}`} />
      {screen === 'menu' && !error && <Menu />}
      {screen === 'world' && <Hud />}
      {settingsOpen && <SettingsPanel />}
      {error && (
        <div className="fatal">
          <div className="fatal-title">INFINITE DREAMS</div>
          <p>{error === 'webgl' ? t('webglError') : error}</p>
        </div>
      )}
    </div>
  )
}
