import type { WeatherMode } from '../../../state/winter'

/** Every number of a weather mode. Modes blend into each other smoothly, field by field. */
export interface Weather {
  snow: number // share of the maximum number of snowflakes
  fall: number // falling speed, m/s
  wind: number // mean wind speed, m/s
  gust: number // how strongly the wind rises and falls (0..1)
  turb: number // swirling, metres
  streak: number // motion blur of the flakes, seconds
  flake: number // flake size multiplier
  fog: number // fog density
  fogWave: number // moving waves of snow in the fog
  skyFog: number // how much of the sky disappears in the fog
  drift: number // snow blown along the ground
  trees: number // share of tree cells with a tree
  treeScale: number
  firShare: number // share of firs among the trees (the rest are bare snowy trees)
  treeLanterns: number // share of tree lantern slots with a lantern
  lamps: number // share of lamp cells with a lantern post or a street lamp
  floating: number // share of floating lantern cells
  moonSize: number // angular radius, radians
  moonBright: number
  moonElev: number // radians above the horizon (a low moon = long shadows)
  moonHalo: number
  stars: number
  clouds: number
  sway: number // how much the hanging lanterns swing
  snowLight: number // brightness of the moonlit snow
  fogR: number
  fogG: number
  fogB: number
  zenR: number
  zenG: number
  zenB: number
  // sound
  sWind: number
  sHiss: number
  sLantern: number
  sCalm: number
}

export const WEATHER: Record<WeatherMode, Weather> = {
  // A. calm snowfall, moonlit snow, warm golden lanterns
  snowy: {
    snow: 0.55, fall: 1.05, wind: 1.3, gust: 0.25, turb: 0.55, streak: 0.012, flake: 1,
    fog: 0.0105, fogWave: 0.25, skyFog: 0.18, drift: 0,
    trees: 0.3, treeScale: 1, firShare: 0.72, treeLanterns: 0.32, lamps: 0.62, floating: 0.1,
    moonSize: 0.05, moonBright: 1.0, moonElev: 0.48, moonHalo: 0.5, stars: 0.7, clouds: 0.25, sway: 0.35, snowLight: 1,
    fogR: 0.055, fogG: 0.075, fogB: 0.13, zenR: 0.004, zenG: 0.008, zenB: 0.025,
    sWind: 0.22, sHiss: 0.35, sLantern: 0.7, sCalm: 0.7,
  },
  // B. dense snow driven by gusty wind, low visibility, swaying lanterns
  blizzard: {
    snow: 1, fall: 2.4, wind: 11.5, gust: 0.95, turb: 2.4, streak: 0.055, flake: 1.15,
    fog: 0.024, fogWave: 0.85, skyFog: 0.85, drift: 1,
    trees: 0.3, treeScale: 1, firShare: 0.8, treeLanterns: 0.25, lamps: 0.6, floating: 0,
    moonSize: 0.05, moonBright: 0.45, moonElev: 0.5, moonHalo: 0.9, stars: 0, clouds: 0.95, sway: 1, snowLight: 0.85,
    fogR: 0.07, fogG: 0.085, fogB: 0.125, zenR: 0.02, zenG: 0.027, zenB: 0.045,
    sWind: 1, sHiss: 1, sLantern: 0.25, sCalm: 0,
  },
  // C. an endless snowy forest full of hanging and floating lanterns
  forest: {
    snow: 0.5, fall: 0.85, wind: 0.9, gust: 0.2, turb: 0.5, streak: 0.01, flake: 1,
    fog: 0.0135, fogWave: 0.2, skyFog: 0.25, drift: 0,
    trees: 0.86, treeScale: 1.12, firShare: 0.62, treeLanterns: 0.82, lamps: 0.22, floating: 0.42,
    moonSize: 0.05, moonBright: 0.85, moonElev: 0.62, moonHalo: 0.5, stars: 0.6, clouds: 0.2, sway: 0.3, snowLight: 0.95,
    fogR: 0.05, fogG: 0.065, fogB: 0.115, zenR: 0.003, zenG: 0.006, zenB: 0.02,
    sWind: 0.12, sHiss: 0.25, sLantern: 1, sCalm: 0.8,
  },
  // D. an endless white plain under a huge moon, long shadows, almost no movement
  silent: {
    snow: 0.22, fall: 0.6, wind: 0.6, gust: 0.1, turb: 0.35, streak: 0.006, flake: 1.05,
    fog: 0.0052, fogWave: 0.1, skyFog: 0.08, drift: 0,
    trees: 0.045, treeScale: 1.05, firShare: 0.75, treeLanterns: 0.4, lamps: 0.08, floating: 0.05,
    moonSize: 0.115, moonBright: 1.35, moonElev: 0.2, moonHalo: 1, stars: 1, clouds: 0.08, sway: 0.2, snowLight: 1.08,
    fogR: 0.05, fogG: 0.07, fogB: 0.13, zenR: 0.003, zenG: 0.007, zenB: 0.03,
    sWind: 0.1, sHiss: 0.12, sLantern: 0.35, sCalm: 1,
  },
}

export function blendWeather(cur: Weather, target: Weather, k: number) {
  const c = cur as unknown as Record<string, number>
  const t = target as unknown as Record<string, number>
  for (const key in t) c[key] += (t[key] - c[key]) * k
}
