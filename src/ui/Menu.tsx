import { useEffect, useRef, useState } from 'react'
import { appStore, WORLD_ORDER, WORLD_TITLES as TITLES, type WorldId } from '../state/store'
import { useT, type TKey } from '../state/i18n'
import { enterWorld, isDesktop, quitApp, startRelax, toggleFullscreen } from '../actions'
import { PREVIEWS } from './previews'

const DESC: Record<WorldId, TKey> = {
  lights: 'lightsDesc',
  lake: 'lakeDesc',
  mirror: 'mirrorDesc',
  neon: 'neonDesc',
  forest: 'forestDesc',
  lanterns: 'lanternsDesc',
  hall: 'hallDesc',
  winter: 'winterDesc',
  void: 'voidDesc',
  arcane: 'arcaneDesc',
  echoes: 'echoesDesc',
  ocean: 'oceanDesc',
}

export default function Menu() {
  const t = useT()
  const [leaving, setLeaving] = useState(false)
  const [hover, setHover] = useState<WorldId | null>(null)
  const canvases = useRef<Record<string, HTMLCanvasElement | null>>({})
  const hoverRef = useRef<WorldId | null>(null)
  hoverRef.current = hover

  // one animation loop for all three previews (paused automatically when the tab is hidden)
  useEffect(() => {
    let raf = 0
    const hv: Record<string, number> = { lights: 0, lake: 0, mirror: 0, neon: 0, forest: 0, lanterns: 0, hall: 0, winter: 0, void: 0, arcane: 0, echoes: 0, ocean: 0 }
    const start = performance.now()
    let last = start
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const time = (now - start) / 1000
      for (const id of WORLD_ORDER) {
        const c = canvases.current[id]
        if (!c) continue
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const w = Math.round(c.clientWidth * dpr)
        const h = Math.round(c.clientHeight * dpr)
        if (w === 0 || h === 0) continue
        if (c.width !== w || c.height !== h) {
          c.width = w
          c.height = h
        }
        hv[id] += ((hoverRef.current === id ? 1 : 0) - hv[id]) * (1 - Math.exp(-dt * 5))
        const ctx = c.getContext('2d')
        if (!ctx) continue
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, w, h)
        PREVIEWS[id](ctx, w, h, time, hv[id])
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  const choose = (id: WorldId) => {
    if (leaving) return
    setLeaving(true)
    // the menu dissolves while the camera starts moving into the world
    setTimeout(() => enterWorld(id), 350)
  }

  return (
    <div className={`menu ${leaving ? 'leaving' : ''}`}>
      <div className="menu-dust" />
      <header className="menu-head">
        <h1 className="title">INFINITE DREAMS</h1>
        <p className="subtitle">{t('subtitle')}</p>
      </header>

      <nav className="worlds">
        {WORLD_ORDER.map((id, i) => (
          <button
            key={id}
            className={`world ${hover === id ? 'hover' : ''}`}
            onMouseEnter={() => setHover(id)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(id)}
            onBlur={() => setHover(null)}
            onClick={() => choose(id)}
          >
            <div className="preview">
              <canvas ref={(el) => (canvases.current[id] = el)} />
            </div>
            <span className="num">{String(i + 1).padStart(2, '0')}</span>
            <span className="name">{TITLES[id]}</span>
            <span className="desc">{t(DESC[id])}</span>
          </button>
        ))}
      </nav>

      <footer className="menu-foot">
        <button className="link" onClick={() => { setLeaving(true); setTimeout(() => startRelax(hover ?? 'lights'), 350) }}>
          {t('relax')}
        </button>
        <span className="dot">·</span>
        <button className="link" onClick={() => appStore.set({ settingsOpen: true })}>
          {t('settings')}
        </button>
        <span className="dot">·</span>
        <button className="link" onClick={() => void toggleFullscreen()}>
          {t('fullscreen')}
        </button>
        {isDesktop && (
          <>
            <span className="dot">·</span>
            <button className="link" onClick={quitApp}>
              {t('quit')}
            </button>
          </>
        )}
      </footer>
    </div>
  )
}
