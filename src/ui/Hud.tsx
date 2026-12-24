import { useEffect, useRef, useState, type ReactNode } from 'react'
import { appStore, settingsStore, useStore, WORLD_ORDER, WORLD_TITLES as NAMES, type FlightMode } from '../state/store'
import { useT } from '../state/i18n'
import { backToMenu, closeWrite, enterWorld, openWrite, setMode, startRelax, toggleFullscreen, toggleSettings, toggleSound, toggleUI, toggleArcane, toggleEchoes, toggleOcean, toggleVoid, toggleWinter, writeMessage } from '../actions'
import ArcanePanel from './ArcanePanel'
import EchoesPanel from './EchoesPanel'
import OceanPanel from './OceanPanel'
import VoidPanel from './VoidPanel'
import WinterPanel from './WinterPanel'


const Icon = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
)

const ICONS = {
  menu: 'M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5',
  settings: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM19.4 13a7.6 7.6 0 0 0 0-2l2-1.5-2-3.4-2.3.9a7.5 7.5 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.5 7.5 0 0 0-1.7 1l-2.3-.9-2 3.4 2 1.5a7.6 7.6 0 0 0 0 2l-2 1.5 2 3.4 2.3-.9a7.5 7.5 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.5 7.5 0 0 0 1.7-1l2.3.9 2-3.4-2-1.5Z',
  eye: 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 3l18 18',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  exitFull: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  soundOn: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5ZM15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  soundOff: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5ZM16 9.5l5 5M21 9.5l-5 5',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z',
  pen: 'M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4',
  wave: 'M3 15c2 0 2-2 4.5-2S10 15 12 15s2-2 4.5-2S19 15 21 15M3 19c2 0 2-2 4.5-2S10 19 12 19s2-2 4.5-2S19 19 21 19M15 4a4 4 0 1 0 4 6 3.2 3.2 0 0 1-4-6Z',
  spirit: 'M12 3a6 6 0 0 1 6 6v9l-2-1.5L14 18l-2-1.5L10 18l-2-1.5L6 18V9a6 6 0 0 1 6-6ZM9.5 10h.01M14.5 10h.01',
  wand: 'M4 20 15 9M15 9l2-2M18 3v3M21 6h-3M19.5 10.5l-1.5-1.5M13.5 4.5l1.5 1.5',
  ear: 'M7 9a5 5 0 0 1 10 0c0 3-3 4-3 7a3 3 0 0 1-5.5 1.6M10 9.5a2 2 0 0 1 4 0c0 1.5-1.5 2-1.5 3.5',
  snow: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5M5 10.6l1.2 2.4L5 15.4M19 10.6 17.8 13l1.2 2.4',
}

function Btn({ title, onClick, children, active }: { title: string; onClick: () => void; children: ReactNode; active?: boolean }) {
  return (
    <button
      className={`hud-btn ${active ? 'active' : ''}`}
      title={title}
      aria-label={title}
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
    >
      {children}
    </button>
  )
}

export default function Hud() {
  const t = useT()
  const world = useStore(appStore, (s) => s.world)
  const mode = useStore(appStore, (s) => s.mode)
  const uiHidden = useStore(appStore, (s) => s.uiHidden)
  const relax = useStore(appStore, (s) => s.relax)
  const locked = useStore(appStore, (s) => s.pointerLocked)
  const hintsVisible = useStore(appStore, (s) => s.hintsVisible)
  const fullscreen = useStore(appStore, (s) => s.fullscreen)
  const fps = useStore(appStore, (s) => s.fps)
  const sound = useStore(settingsStore, (s) => s.sound)
  const showFps = useStore(settingsStore, (s) => s.showFps)
  const writeOpen = useStore(appStore, (s) => s.writeOpen)
  const winterOpen = useStore(appStore, (s) => s.winterOpen)
  const voidOpen = useStore(appStore, (s) => s.voidOpen)
  const arcaneOpen = useStore(appStore, (s) => s.arcaneOpen)
  const echoesOpen = useStore(appStore, (s) => s.echoesOpen)
  const oceanOpen = useStore(appStore, (s) => s.oceanOpen)

  // the interface quietly fades away when the mouse rests
  const [idle, setIdle] = useState(false)
  const timer = useRef(0)
  useEffect(() => {
    const wake = (e?: Event) => {
      // in ARCANE ABYSS the mouse is a wand: only the edges of the screen wake the interface
      if (e && e.type === 'mousemove' && appStore.get().world === 'arcane') {
        const m = e as MouseEvent
        if (m.clientY > 110 && m.clientY < window.innerHeight - 110) return
      }
      setIdle(false)
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setIdle(true), 3500)
    }
    wake()
    window.addEventListener('mousemove', wake)
    window.addEventListener('keydown', wake)
    return () => {
      clearTimeout(timer.current)
      window.removeEventListener('mousemove', wake)
      window.removeEventListener('keydown', wake)
    }
  }, [])

  // world title appears for a few seconds after entering
  const [titleOn, setTitleOn] = useState(true)
  useEffect(() => {
    setTitleOn(true)
    const id = window.setTimeout(() => setTitleOn(false), 5200)
    return () => clearTimeout(id)
  }, [world])

  // hints fade out after a while (press ? or F1 to bring them back)
  useEffect(() => {
    if (!hintsVisible) return
    const id = window.setTimeout(() => appStore.set({ hintsVisible: false }), 14000)
    return () => clearTimeout(id)
  }, [hintsVisible, world])

  const modes: FlightMode[] = ['free', 'auto', 'observe']
  const hidden = uiHidden || relax
  const dim = idle && !hidden

  return (
    <>
      <div className={`world-title ${titleOn && !relax ? 'on' : ''}`}>{world ? NAMES[world] : ''}</div>

      {relax && <div className="relax-note">{t('relaxExit')}</div>}

      <div className={`hud ${hidden ? 'hidden' : ''} ${dim ? 'dim' : ''} ${locked ? 'locked' : ''} ${world === 'void' ? 'void' : ''}`}>
        <div className="hud-top">
          <div className="hud-group modes">
            {modes.map((m) => (
              <button
                key={m}
                tabIndex={-1}
                className={`mode ${mode === m ? 'active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setMode(m)}
              >
                {world === 'void' && m === 'free' ? t('explore') : t(m)}
              </button>
            ))}
          </div>

          <div className="hud-group worlds-switch">
            {WORLD_ORDER.map((w, i) => (
              <button
                key={w}
                tabIndex={-1}
                title={NAMES[w]}
                className={`wdot ${world === w ? 'active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => w !== world && enterWorld(w)}
              >
                <span>{i + 1}</span>
              </button>
            ))}
          </div>

          <div className="hud-group">
            {world === 'hall' && (
              <Btn title={t('write')} onClick={openWrite} active={writeOpen}>
                <Icon d={ICONS.pen} />
              </Btn>
            )}
            {world === 'ocean' && (
              <Btn title={t('oceanSettings')} onClick={toggleOcean} active={oceanOpen}>
                <Icon d={ICONS.wave} />
              </Btn>
            )}
            {world === 'echoes' && (
              <Btn title={t('echoesSettings')} onClick={toggleEchoes} active={echoesOpen}>
                <Icon d={ICONS.spirit} />
              </Btn>
            )}
            {world === 'arcane' && (
              <Btn title={t('arcaneSettings')} onClick={toggleArcane} active={arcaneOpen}>
                <Icon d={ICONS.wand} />
              </Btn>
            )}
            {world === 'void' && (
              <Btn title={t('voidSettings')} onClick={toggleVoid} active={voidOpen}>
                <Icon d={ICONS.ear} />
              </Btn>
            )}
            {world === 'winter' && (
              <Btn title={t('weather')} onClick={toggleWinter} active={winterOpen}>
                <Icon d={ICONS.snow} />
              </Btn>
            )}
            <Btn title={t('relax')} onClick={() => startRelax()}>
              <Icon d={ICONS.moon} />
            </Btn>
            <Btn title={t('sound')} onClick={toggleSound} active={sound}>
              <Icon d={sound ? ICONS.soundOn : ICONS.soundOff} />
            </Btn>
            <Btn title={t('settings')} onClick={toggleSettings}>
              <Icon d={ICONS.settings} />
            </Btn>
            <Btn title={t('hideUi')} onClick={toggleUI}>
              <Icon d={ICONS.eye} />
            </Btn>
            <Btn title={t('fullscreen')} onClick={() => void toggleFullscreen()}>
              <Icon d={fullscreen ? ICONS.exitFull : ICONS.full} />
            </Btn>
            <Btn title={t('menu')} onClick={backToMenu}>
              <Icon d={ICONS.menu} />
            </Btn>
          </div>
        </div>

        <div className="hud-bottom">
          {!locked && world !== 'arcane' && <div className="look-hint">{t('clickToLook')}</div>}
          <div className={`hints ${hintsVisible ? 'on' : ''}`}>
            <div>{t('hints')}</div>
            {world === 'hall' && <div>{t('writeHint')}</div>}
            {world === 'winter' && <div>{t('winterHint')}</div>}
            {world === 'void' && <div>{t('voidHint')}</div>}
            {world === 'arcane' && <div>{t('arcaneHint')}</div>}
            {world === 'echoes' && <div>{t('echoesHint')}</div>}
            {world === 'ocean' && <div>{t('oceanHint')}</div>}
            {!(window as unknown as { dreamsDesktop?: unknown }).dreamsDesktop && <div className="hint-small">{t('ctrlNote')}</div>}
          </div>
        </div>
      </div>

      {writeOpen && world === 'hall' && !relax && <MessageBar />}
      {winterOpen && world === 'winter' && !relax && <WinterPanel />}
      {voidOpen && world === 'void' && !relax && <VoidPanel />}
      {arcaneOpen && world === 'arcane' && !relax && <ArcanePanel />}
      {echoesOpen && world === 'echoes' && !relax && <EchoesPanel />}
      {oceanOpen && world === 'ocean' && !relax && <OceanPanel />}
      {world === 'void' && <VoidNotice sound={sound} />}
      {showFps && <div className="fps">{fps} FPS</div>}
    </>
  )
}

/** Input for light writing: the word is written in glowing dust and spelled by the lights in Morse code. */
function MessageBar() {
  const t = useT()
  const [text, setText] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const id = window.setTimeout(() => ref.current?.focus(), 30)
    return () => clearTimeout(id)
  }, [])
  return (
    <div className="write-bar">
      <input
        ref={ref}
        value={text}
        maxLength={24}
        spellCheck={false}
        placeholder={t('writePlaceholder')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') {
            if (text.trim()) writeMessage(text)
            else closeWrite()
          } else if (e.key === 'Escape') closeWrite()
        }}
        onBlur={() => window.setTimeout(closeWrite, 150)}
      />
    </div>
  )
}

/** THE VOID: a short "put on headphones" note, and a clear message if the sound is off. */
function VoidNotice({ sound }: { sound: boolean }) {
  const t = useT()
  const [show, setShow] = useState(true)
  useEffect(() => {
    const id = window.setTimeout(() => setShow(false), 7000)
    return () => clearTimeout(id)
  }, [])
  if (!sound) {
    return (
      <div className="void-notice on">
        <div>{t('vSoundOff')}</div>
        <button className="link" onClick={toggleSound}>{t('vTurnOn')}</button>
      </div>
    )
  }
  return <div className={`void-notice ${show ? 'on' : ''}`}>{t('vHeadphones')}</div>
}
