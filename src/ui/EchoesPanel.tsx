import { appStore, useStore } from '../state/store'
import { useT } from '../state/i18n'
import { DEFAULT_ECHOES, echoesStore, type EchoesSettings } from '../state/echoes'

/** ECHOES settings (saved on their own). */

function Slider({ label, k, min, max, step, fmt }: { label: string; k: keyof EchoesSettings; min: number; max: number; step: number; fmt: (v: number) => string }) {
  const v = useStore(echoesStore, (s) => s[k] as number)
  return (
    <label className="row">
      <span className="row-label">
        {label}
        <em>{fmt(v)}</em>
      </span>
      <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => echoesStore.set({ [k]: Number(e.target.value) } as Partial<EchoesSettings>)} />
    </label>
  )
}

const pct = (v: number) => `${Math.round(v * 100)}%`
const mix = (v: number) => `${Math.round((1 - v) * 100)} / ${Math.round(v * 100)}`

export default function EchoesPanel() {
  const t = useT()
  const bg = useStore(echoesStore, (s) => s.background)
  return (
    <div className="settings-wrap" onMouseDown={(e) => e.target === e.currentTarget && appStore.set({ echoesOpen: false })}>
      <aside className="settings echoes-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="settings-head">
          <h2>{t('echoesTitle')}</h2>
          <button className="link" onClick={() => appStore.set({ echoesOpen: false })}>
            {t('close')}
          </button>
        </div>
        <p className="void-note">{t('eNote')}</p>
        <div className="row">
          <span className="row-label">{t('eBackground')}</span>
          <div className="seg">
            <button className={bg === 'black' ? 'active' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => echoesStore.set({ background: 'black' })}>
              {t('eBlack')}
            </button>
            <button className={bg === 'mist' ? 'active' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => echoesStore.set({ background: 'mist' })}>
              {t('eMist')}
            </button>
          </div>
        </div>
        <Slider label={t('eDensity')} k="density" min={0.2} max={1.6} step={0.05} fmt={pct} />
        <Slider label={t('eSize')} k="sizeSpread" min={0} max={1} step={0.05} fmt={pct} />
        <Slider label={t('eSpeed')} k="speedMix" min={0} max={1} step={0.05} fmt={mix} />
        <Slider label={t('eEmotion')} k="emotionMix" min={0} max={1} step={0.05} fmt={mix} />
        <Slider label={t('eVoices')} k="voices" min={0} max={1} step={0.01} fmt={pct} />
        <Slider label={t('eFlybys')} k="flybys" min={0} max={2} step={0.05} fmt={(v) => `×${v.toFixed(2)}`} />
        <button className="link reset" onClick={() => echoesStore.set({ ...DEFAULT_ECHOES })}>
          {t('reset')}
        </button>
      </aside>
    </div>
  )
}
