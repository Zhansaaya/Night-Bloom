import { appStore, useStore } from '../state/store'
import { useT, type TKey } from '../state/i18n'
import { DEFAULT_WINTER, WEATHER_ORDER, nextWeather, winterStore, type WeatherMode, type WinterSettings } from '../state/winter'

/** WINTER DREAMS weather panel: four weathers and the winter-only sliders (saved on their own). */

const MODE_KEYS: Record<WeatherMode, TKey> = { snowy: 'wSnowy', blizzard: 'wBlizzard', forest: 'wForest', silent: 'wSilent' }

// small line icons for the four weathers
const MODE_ICONS: Record<WeatherMode, string> = {
  snowy: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5',
  blizzard: 'M3 8h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 18h7',
  forest: 'M12 3 6 11h3l-4 6h14l-4-6h3L12 3ZM12 17v4M18.5 14.5v2.5M18.5 12.5a1.2 1.2 0 1 0 0 .01',
  silent: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5ZM3 20h18',
}

function Slider({ label, k, min, max, step, fmt }: { label: string; k: keyof WinterSettings; min: number; max: number; step: number; fmt: (v: number) => string }) {
  const v = useStore(winterStore, (s) => s[k] as number)
  return (
    <label className="row">
      <span className="row-label">
        {label}
        <em>{fmt(v)}</em>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={v}
        onChange={(e) => winterStore.set({ [k]: Number(e.target.value) } as Partial<WinterSettings>)}
      />
    </label>
  )
}

const pct = (v: number) => `${Math.round(v * 100)}%`
const deg = (v: number) => {
  const names = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖']
  return `${names[Math.round(v / 45) % 8]} ${Math.round(v)}°`
}

export default function WinterPanel() {
  const t = useT()
  const mode = useStore(winterStore, (s) => s.mode)
  return (
    <div className="settings-wrap" onMouseDown={(e) => e.target === e.currentTarget && appStore.set({ winterOpen: false })}>
      <aside className="settings winter-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="settings-head">
          <h2>{t('winterTitle')}</h2>
          <button className="link" onClick={() => appStore.set({ winterOpen: false })}>
            {t('close')}
          </button>
        </div>

        <div className="weather-modes">
          {WEATHER_ORDER.map((m, i) => (
            <button
              key={m}
              className={`weather ${mode === m ? 'active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => winterStore.set({ mode: m })}
            >
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
                <path d={MODE_ICONS[m]} />
              </svg>
              <span className="weather-letter">{String.fromCharCode(65 + i)}</span>
              <span>{t(MODE_KEYS[m])}</span>
            </button>
          ))}
        </div>
        <button className="link next-weather" onMouseDown={(e) => e.preventDefault()} onClick={() => nextWeather()}>
          {t('wNext')} →
        </button>

        <Slider label={t('wSnow')} k="snow" min={0} max={2} step={0.05} fmt={pct} />
        <Slider label={t('wFall')} k="fall" min={0.2} max={2.5} step={0.05} fmt={(v) => `×${v.toFixed(2)}`} />
        <Slider label={t('wWind')} k="wind" min={0} max={2} step={0.05} fmt={pct} />
        <Slider label={t('wWindDir')} k="windDir" min={0} max={360} step={5} fmt={deg} />
        <Slider label={t('wFog')} k="fog" min={0} max={2.5} step={0.05} fmt={pct} />
        <Slider label={t('wLanterns')} k="lanterns" min={0} max={2} step={0.05} fmt={pct} />
        <Slider label={t('wLanternBright')} k="lanternBright" min={0.2} max={2} step={0.05} fmt={pct} />
        <Slider label={t('wMoon')} k="moon" min={0.2} max={2} step={0.05} fmt={pct} />
        <Slider label={t('wAmbience')} k="ambience" min={0} max={1} step={0.01} fmt={pct} />

        <button className="link reset" onClick={() => winterStore.set({ ...DEFAULT_WINTER, mode })}>
          {t('reset')}
        </button>
      </aside>
    </div>
  )
}
