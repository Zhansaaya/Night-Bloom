import { appStore, useStore } from '../state/store'
import { useT } from '../state/i18n'
import { DEFAULT_VOID, voidStore, type VoidSettings } from '../state/void'

/** Settings of THE VOID (saved on their own). */

function Slider({ label, k, min, max, step, fmt }: { label: string; k: keyof VoidSettings; min: number; max: number; step: number; fmt: (v: number) => string }) {
  const v = useStore(voidStore, (s) => s[k] as number)
  return (
    <label className="row">
      <span className="row-label">
        {label}
        <em>{fmt(v)}</em>
      </span>
      <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => voidStore.set({ [k]: Number(e.target.value) } as Partial<VoidSettings>)} />
    </label>
  )
}

function Toggle({ label, k }: { label: string; k: keyof VoidSettings }) {
  const v = useStore(voidStore, (s) => s[k] as boolean)
  const t = useT()
  return (
    <div className="row">
      <span className="row-label">{label}</span>
      <div className="seg">
        <button className={v ? 'active' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => voidStore.set({ [k]: true } as Partial<VoidSettings>)}>
          {t('on')}
        </button>
        <button className={!v ? 'active' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => voidStore.set({ [k]: false } as Partial<VoidSettings>)}>
          {t('off')}
        </button>
      </div>
    </div>
  )
}

const pct = (v: number) => `${Math.round(v * 100)}%`
const mul = (v: number) => `×${v.toFixed(2)}`

export default function VoidPanel() {
  const t = useT()
  return (
    <div className="settings-wrap" onMouseDown={(e) => e.target === e.currentTarget && appStore.set({ voidOpen: false })}>
      <aside className="settings void-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="settings-head">
          <h2>{t('voidTitle')}</h2>
          <button className="link" onClick={() => appStore.set({ voidOpen: false })}>
            {t('close')}
          </button>
        </div>
        <p className="void-note">{t('vNote')}</p>
        <Slider label={t('vActivity')} k="activity" min={0.2} max={2} step={0.05} fmt={pct} />
        <Slider label={t('vFrequency')} k="frequency" min={0.3} max={2.5} step={0.05} fmt={mul} />
        <Slider label={t('vSpeed')} k="speed" min={0.5} max={1.6} step={0.05} fmt={mul} />
        <Slider label={t('vCreatures')} k="creatures" min={0} max={1.5} step={0.01} fmt={pct} />
        <Slider label={t('vAmbience')} k="ambience" min={0} max={1} step={0.01} fmt={pct} />
        <Toggle label={t('vEvents')} k="events" />
        <Toggle label={t('vSteps')} k="steps" />
        <button className="link reset" onClick={() => voidStore.set({ ...DEFAULT_VOID })}>
          {t('reset')}
        </button>
      </aside>
    </div>
  )
}
