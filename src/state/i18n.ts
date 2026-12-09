import { settingsStore, useStore, type Lang } from './store'

const dict = {
  subtitle: { en: 'Enter the endless world.', ru: 'Enter the endless world.' },
  enterHint: { en: 'Choose a world', ru: 'Выберите мир' },
  lightsDesc: { en: 'Endless garlands in absolute darkness', ru: 'Бесконечные гирлянды в абсолютной темноте' },
  lakeDesc: { en: 'Moonlit lake, lotuses and fireflies', ru: 'Лунное озеро, лотосы и светлячки' },
  mirrorDesc: { en: 'Between the sky and its reflection', ru: 'Между небом и его отражением' },
  neonDesc: { en: 'Neon garlands running to infinity', ru: 'Неоновые гирлянды, уходящие в бесконечность' },
  forestDesc: { en: 'An endless magical forest', ru: 'Бесконечный волшебный лес' },
  lanternsDesc: { en: 'Hanging and floating lanterns', ru: 'Китайские и небесные фонари' },
  hallDesc: { en: 'Chandeliers and old lights in the dark', ru: 'Люстры и старые огни в темноте' },
  write: { en: 'Light writing (Enter)', ru: 'Световое письмо (Enter)' },
  writePlaceholder: { en: 'Type a word and press Enter', ru: 'Напишите слово и нажмите Enter' },
  writeHint: { en: 'Enter — write a word in light (Morse code)', ru: 'Enter — написать слово светом (азбука Морзе)' },
  settings: { en: 'Settings', ru: 'Настройки' },
  relax: { en: 'Relax mode', ru: 'Режим отдыха' },
  quit: { en: 'Quit', ru: 'Выход' },
  fullscreen: { en: 'Fullscreen', ru: 'Полный экран' },
  menu: { en: 'Main menu', ru: 'Главное меню' },
  hideUi: { en: 'Hide interface (H)', ru: 'Скрыть интерфейс (H)' },
  sound: { en: 'Sound', ru: 'Звук' },
  free: { en: 'Free', ru: 'Свободно' },
  auto: { en: 'Autoflight', ru: 'Автополёт' },
  observe: { en: 'Observe', ru: 'Наблюдать' },
  speed: { en: 'Movement speed', ru: 'Скорость движения' },
  glow: { en: 'Glow brightness', ru: 'Яркость свечения' },
  bloom: { en: 'Bloom intensity', ru: 'Интенсивность Bloom' },
  particles: { en: 'Particle amount', ru: 'Количество частиц' },
  quality: { en: 'Graphics quality', ru: 'Качество графики' },
  qAuto: { en: 'Auto', ru: 'Авто' },
  qLow: { en: 'Low', ru: 'Низкое' },
  qMedium: { en: 'Medium', ru: 'Среднее' },
  qHigh: { en: 'High', ru: 'Высокое' },
  fpsLimit: { en: 'FPS limit', ru: 'Ограничение FPS' },
  unlimited: { en: 'Off', ru: 'Нет' },
  sensitivity: { en: 'Mouse sensitivity', ru: 'Чувствительность мыши' },
  invertY: { en: 'Invert mouse Y', ru: 'Инвертировать мышь по Y' },
  volume: { en: 'Volume', ru: 'Громкость' },
  relaxCycle: { en: 'Relax mode: change world every', ru: 'Режим отдыха: смена мира каждые' },
  never: { en: 'never', ru: 'никогда' },
  min: { en: 'min', ru: 'мин' },
  showFps: { en: 'Show FPS', ru: 'Показывать FPS' },
  language: { en: 'Language', ru: 'Язык' },
  reset: { en: 'Reset to defaults', ru: 'Сбросить настройки' },
  close: { en: 'Close', ru: 'Закрыть' },
  on: { en: 'On', ru: 'Вкл' },
  off: { en: 'Off', ru: 'Выкл' },
  clickToLook: { en: 'Click to look around with the mouse', ru: 'Нажмите, чтобы осматриваться мышью' },
  hints: {
    en: 'WASD move · Mouse look · Space up · C / Ctrl down · Shift faster · P autoflight · O observe · 1–7 worlds · H hide UI · F fullscreen · M menu',
    ru: 'WASD — движение · Мышь — обзор · Space — вверх · C / Ctrl — вниз · Shift — быстрее · P — автополёт · O — наблюдать · 1–7 — миры · H — скрыть UI · F — полный экран · M — меню',
  },
  relaxExit: { en: 'Relax mode · press any key to show the interface', ru: 'Режим отдыха · нажмите любую клавишу, чтобы вернуть интерфейс' },
  webglError: {
    en: 'WebGL 2 is not available. Update your graphics driver or use Chrome / Edge.',
    ru: 'WebGL 2 недоступен. Обновите драйвер видеокарты или откройте в Chrome / Edge.',
  },
  ctrlNote: {
    en: 'In a browser Ctrl+W closes the tab — use C to descend.',
    ru: 'В браузере Ctrl+W закрывает вкладку — для спуска удобнее C.',
  },
} satisfies Record<string, Record<Lang, string>>

export type TKey = keyof typeof dict

export function t(key: TKey, lang: Lang = settingsStore.get().lang): string {
  return dict[key][lang]
}

export function useT(): (key: TKey) => string {
  const lang = useStore(settingsStore, (s) => s.lang)
  return (key: TKey) => dict[key][lang]
}
