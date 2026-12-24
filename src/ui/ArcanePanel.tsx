import { appStore, useStore } from '../state/store'
import { useT, type TKey } from '../state/i18n'
import { ARCANE_PRESETS, DEFAULT_ARCANE, arcaneStore, setCustomColor, setPreset, type ArcanePreset, type ArcaneSettings } from '../state/arcane'

/** ARCANE ABYSS settings: colour of magic, gesture sensitivity, incoming spells, volume. */

type Preset = Exclude<ArcanePreset, 'custom'>
const NAMES: Record<Preset, TKey> = { violet: 'aViolet', gold: 'aGold', ice: 'aIce', crimson: 'aCrimson', emerald: 'aEmerald' }

function Slider({ label, k, min, max, step, fmt }: { label: string; k: keyof ArcaneSettings; min: number; max: number; step: number; fmt: (v: number) => string }) {
  const v = useStore(arcaneStore, (s) => s[k] as number)
  return (
    <label className="row">
      <span className="row-label">
        {label}
        <em>{fmt(v)}</em>
      </span>
      <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => arcaneStore.set({ [k]: Number(e.target.value) } as Partial<ArcaneSettings>)} />
    </label>
  )
}

export default function ArcanePanel() {
  const t = useT()
  const preset = useStore(arcaneStore, (s) => s.preset)
  const primary = useStore(arcaneStore, (s) => s.primary)
  return (
    <div className="settings-wrap" onMouseDown={(e) => e.target === e.currentTarget && appStore.set({ arcaneOpen: false })}>
      <aside className="settings arcane-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="settings-head">
          <h2>{t('arcaneTitle')}</h2>
          <button className="link" onClick={() => appStore.set({ arcaneOpen: false })}>
            {t('close')}
          </button>
        </div>
        <p className="void-note">{t('aHelp')}</p>

        <div className="row">
          <span className="row-label">{t('aColor')}</span>
          <div className="swatches">
            {(Object.keys(ARCANE_PRESETS) as Preset[]).map((p) => (
              <button
                key={p}
                title={t(NAMES[p])}
                className={`swatch ${preset === p ? 'active' : ''}`}
                style={{ background: `radial-gradient(circle at 40% 35%, ${ARCANE_PRESETS[p].secondary}, ${ARCANE_PRESETS[p].primary} 70%)` }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setPreset(p)}
              />
            ))}
            <label className={`swatch custom ${preset === 'custom' ? 'active' : ''}`} title={t('aCustom')} style={{ background: preset === 'custom' ? primary : undefined }}>
              <input type="color" value={primary} onChange={(e) => setCustomColor(e.target.value)} />
            </label>
          </div>
        </div>

        <Slider label={t('aSens')} k="sensitivity" min={0.4} max={2.5} step={0.05} fmt={(v) => `×${v.toFixed(2)}`} />
        <Slider label={t('aEnemies')} k="enemies" min={0} max={2} step={0.05} fmt={(v) => (v === 0 ? t('aPeace') : `×${v.toFixed(2)}`)} />
        <Slider label={t('aVolume')} k="volume" min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} />

        <button className="link reset" onClick={() => arcaneStore.set({ ...DEFAULT_ARCANE })}>
          {t('reset')}
        </button>
      </aside>
    </div>
  )
}
