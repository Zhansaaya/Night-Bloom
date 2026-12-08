import { appStore, DEFAULT_SETTINGS, settingsStore, useStore, type Quality, type Settings } from '../state/store'
import { useT, type TKey } from '../state/i18n'

function Slider({ label, k, min, max, step, fmt }: { label: string; k: keyof Settings; min: number; max: number; step: number; fmt?: (v: number) => string }) {
  const v = useStore(settingsStore, (s) => s[k] as number)
  return (
    <label className="row">
      <span className="row-label">
        {label}
        <em>{fmt ? fmt(v) : v.toFixed(2)}</em>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={v}
        onChange={(e) => settingsStore.set({ [k]: Number(e.target.value) } as Partial<Settings>)}
      />
    </label>
  )
}

function Choice<T extends string | number>({ label, k, options }: { label: string; k: keyof Settings; options: { v: T; l: string }[] }) {
  const v = useStore(settingsStore, (s) => s[k] as unknown as T)
  return (
    <div className="row">
      <span className="row-label">{label}</span>
      <div className="seg">
        {options.map((o) => (
          <button
            key={String(o.v)}
            className={o.v === v ? 'active' : ''}
            onClick={() => settingsStore.set({ [k]: o.v } as Partial<Settings>)}
          >
            {o.l}
          </button>
        ))}
      </div>
    </div>
  )
}

function Toggle({ label, k }: { label: string; k: keyof Settings }) {
  const v = useStore(settingsStore, (s) => s[k] as boolean)
  const t = useT()
  return (
    <div className="row">
      <span className="row-label">{label}</span>
      <div className="seg">
        <button className={v ? 'active' : ''} onClick={() => settingsStore.set({ [k]: true } as Partial<Settings>)}>
          {t('on')}
        </button>
        <button className={!v ? 'active' : ''} onClick={() => settingsStore.set({ [k]: false } as Partial<Settings>)}>
          {t('off')}
        </button>
      </div>
    </div>
  )
}

export default function SettingsPanel() {
  const t = useT()
  const renderScale = useStore(appStore, (s) => s.renderScale)
  const quality = useStore(settingsStore, (s) => s.quality)
  const pct = (v: number) => `${Math.round(v * 100)}%`
  const q = (k: TKey) => t(k)
  return (
    <div className="settings-wrap" onMouseDown={(e) => e.target === e.currentTarget && appStore.set({ settingsOpen: false })}>
      <aside className="settings" onMouseDown={(e) => e.stopPropagation()}>
        <div className="settings-head">
          <h2>{t('settings')}</h2>
          <button className="link" onClick={() => appStore.set({ settingsOpen: false })}>
            {t('close')}
          </button>
        </div>

        <Slider label={t('speed')} k="speed" min={0.25} max={3} step={0.05} fmt={(v) => `×${v.toFixed(2)}`} />
        <Slider label={t('glow')} k="glow" min={0.3} max={2} step={0.05} fmt={pct} />
        <Slider label={t('bloom')} k="bloom" min={0} max={2} step={0.05} fmt={pct} />
        <Slider label={t('particles')} k="particles" min={0.2} max={1} step={0.05} fmt={pct} />
        <Choice<Quality>
          label={`${t('quality')}${quality === 'auto' ? ` · ${pct(renderScale)}` : ''}`}
          k="quality"
          options={[
            { v: 'auto', l: q('qAuto') },
            { v: 'low', l: q('qLow') },
            { v: 'medium', l: q('qMedium') },
            { v: 'high', l: q('qHigh') },
          ]}
        />
        <Choice<number>
          label={t('fpsLimit')}
          k="fpsLimit"
          options={[
            { v: 30, l: '30' },
            { v: 60, l: '60' },
            { v: 120, l: '120' },
            { v: 0, l: t('unlimited') },
          ]}
        />
        <Slider label={t('sensitivity')} k="sensitivity" min={0.2} max={3} step={0.05} fmt={(v) => `×${v.toFixed(2)}`} />
        <Toggle label={t('invertY')} k="invertY" />
        <Toggle label={t('sound')} k="sound" />
        <Slider label={t('volume')} k="volume" min={0} max={1} step={0.01} fmt={pct} />
        <Choice<number>
          label={t('relaxCycle')}
          k="relaxCycleMin"
          options={[
            { v: 0, l: t('never') },
            { v: 3, l: `3 ${t('min')}` },
            { v: 5, l: `5 ${t('min')}` },
            { v: 10, l: `10 ${t('min')}` },
          ]}
        />
        <Toggle label={t('showFps')} k="showFps" />
        <Choice<'ru' | 'en'>
          label={t('language')}
          k="lang"
          options={[
            { v: 'ru', l: 'Русский' },
            { v: 'en', l: 'English' },
          ]}
        />

        <button className="link reset" onClick={() => settingsStore.set({ ...DEFAULT_SETTINGS })}>
          {t('reset')}
        </button>
      </aside>
    </div>
  )
}
