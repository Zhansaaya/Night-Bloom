import { appStore, useStore } from '../state/store'
import { useT, type TKey } from '../state/i18n'
import { DEFAULT_OCEAN, OCEAN_PALETTES, OCEAN_PALETTE_ORDER, oceanStore, type OceanPalette, type OceanSettings } from '../state/ocean'

/** DEEP OCEAN settings (saved on their own). */

const NAMES: Record<OceanPalette, TKey> = { abyss: 'oAbyss', moon: 'oMoon', aurora: 'oAurora', sunset: 'oSunset' }

function Slider({ label, k, min, max, step, fmt }: { label: string; k: keyof OceanSettings; min: number; max: number; step: number; fmt: (v: number) => string }) {
  const v = useStore(oceanStore, (s) => s[k] as number)
  return (
    <label className="row">
      <span className="row-label">
        {label}
        <em>{fmt(v)}</em>
      </span>
      <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => oceanStore.set({ [k]: Number(e.target.value) } as Partial<OceanSettings>)} />
    </label>
  )
}

const pct = (v: number) => `${Math.round(v * 100)}%`

export default function OceanPanel() {
  const t = useT()
  const palette = useStore(oceanStore, (s) => s.palette)
  return (
    <div className="settings-wrap" onMouseDown={(e) => e.target === e.currentTarget && appStore.set({ oceanOpen: false })}>
      <aside className="settings ocean-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="settings-head">
          <h2>{t('oceanTitle')}</h2>
          <button className="link" onClick={() => appStore.set({ oceanOpen: false })}>
            {t('close')}
          </button>
        </div>
        <div className="row">
          <span className="row-label">{t('oPalette')}</span>
          <div className="palettes">
            {OCEAN_PALETTE_ORDER.map((p) => {
              const c = OCEAN_PALETTES[p]
              return (
                <button
                  key={p}
                  className={`palette ${palette === p ? 'active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => oceanStore.set({ palette: p })}
                >
                  <span className="palette-chip" style={{ background: `linear-gradient(180deg, ${c.skyTop} 0%, ${c.nebulaA} 30%, ${c.horizon} 52%, ${c.water} 60%, ${c.deep} 100%)`, boxShadow: `inset 0 -6px 10px -6px ${c.glow}` }} />
                  <span>{t(NAMES[p])}</span>
                </button>
              )
            })}
          </div>
        </div>
        <Slider label={t('oAltitude')} k="altitude" min={2.5} max={45} step={0.5} fmt={(v) => v.toFixed(1)} />
        <Slider label={t('oSwell')} k="swell" min={0} max={2} step={0.05} fmt={pct} />
        <Slider label={t('oDensity')} k="density" min={0.2} max={2} step={0.05} fmt={pct} />
        <Slider label={t('oGlow')} k="glow" min={0.2} max={2} step={0.05} fmt={pct} />
        <Slider label={t('oOcean')} k="oceanVolume" min={0} max={1} step={0.01} fmt={pct} />
        <Slider label={t('oSpace')} k="spaceVolume" min={0} max={1} step={0.01} fmt={pct} />
        <button className="link reset" onClick={() => oceanStore.set({ ...DEFAULT_OCEAN, palette })}>
          {t('reset')}
        </button>
      </aside>
    </div>
  )
}
