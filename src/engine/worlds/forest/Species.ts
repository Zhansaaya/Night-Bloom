import * as THREE from 'three'
import { SHAPE } from './Sprites'
import type { TreeSpec } from './Tree'

export type C3 = [number, number, number]
export type ParticleKind = 'pollen' | 'flowerFall' | 'leafFall' | 'petal' | 'orb' | 'dust'
export type Form = 'round' | 'tall' | 'weeping' | 'umbrella'

/** A kind of magical tree: its colours, what grows on it and what falls from it. */
export interface Species {
  key: string
  foliage: number // sprite shape of leaves / flowers
  low: C3 // crown colour at the bottom ...
  high: C3 // ... blending into this colour at the top
  accent?: C3 // occasional third colour
  light: C3 // colour of the light the crown casts on its branches
  particle: ParticleKind
  sparkles: boolean // extra twinkling points between the leaves
  vein: number
  veinColor: C3
  halo: number
  forms: Form[]
  leafSize: [number, number]
  leafAlpha: [number, number]
  leafDensity: number // foliage sprites per growth spot
}

export const SPECIES: Species[] = [
  {
    key: 'gold', foliage: SHAPE.leaf, low: [1.0, 0.76, 0.36], high: [1.0, 0.95, 0.82], light: [1.0, 0.78, 0.45],
    particle: 'pollen', sparkles: true, vein: 1, veinColor: [1.3, 0.85, 0.35], halo: 0.03, forms: ['round', 'tall'],
    leafSize: [0.1, 0.19], leafAlpha: [0.12, 0.3], leafDensity: 3,
  },
  {
    key: 'amber', foliage: SHAPE.leaf, low: [1.0, 0.4, 0.07], high: [1.0, 0.7, 0.25], light: [1.0, 0.55, 0.2],
    particle: 'pollen', sparkles: true, vein: 0.7, veinColor: [1.2, 0.5, 0.12], halo: 0.03, forms: ['round', 'weeping'],
    leafSize: [0.1, 0.2], leafAlpha: [0.12, 0.3], leafDensity: 3,
  },
  {
    key: 'blossom', foliage: SHAPE.flower, low: [1.0, 0.42, 0.68], high: [1.0, 0.9, 0.95], accent: [0.72, 0.55, 1.0],
    light: [1.0, 0.55, 0.85], particle: 'flowerFall', sparkles: false, vein: 0.18, veinColor: [0.8, 0.5, 1.0], halo: 0.02,
    forms: ['weeping', 'round'], leafSize: [0.14, 0.26], leafAlpha: [0.4, 0.75], leafDensity: 1,
  },
  {
    key: 'sakura', foliage: SHAPE.blossom, low: [1.0, 0.5, 0.7], high: [1.0, 0.82, 0.9], accent: [0.85, 0.55, 0.95],
    light: [1.0, 0.5, 0.72], particle: 'petal', sparkles: false, vein: 0, veinColor: [1, 0.5, 0.7], halo: 0.035,
    forms: ['umbrella'], leafSize: [0.08, 0.15], leafAlpha: [0.12, 0.3], leafDensity: 4,
  },
  {
    key: 'skyblue', foliage: SHAPE.blossom, low: [0.4, 0.62, 1.0], high: [0.8, 0.9, 1.0], light: [0.55, 0.7, 1.0],
    particle: 'orb', sparkles: false, vein: 0.35, veinColor: [0.5, 0.75, 1.3], halo: 0.03, forms: ['round', 'tall'],
    leafSize: [0.08, 0.16], leafAlpha: [0.14, 0.32], leafDensity: 3,
  },
  {
    key: 'turquoise', foliage: SHAPE.leaf, low: [0.04, 0.8, 0.75], high: [0.45, 1.0, 0.9], light: [0.2, 0.9, 0.85],
    particle: 'leafFall', sparkles: false, vein: 0.3, veinColor: [0.2, 1.1, 1.0], halo: 0.025, forms: ['round', 'weeping'],
    leafSize: [0.1, 0.2], leafAlpha: [0.12, 0.3], leafDensity: 3,
  },
  {
    key: 'violet', foliage: SHAPE.blossom, low: [0.42, 0.12, 1.0], high: [0.75, 0.42, 1.0], light: [0.6, 0.3, 1.0],
    particle: 'dust', sparkles: true, vein: 0.4, veinColor: [0.7, 0.35, 1.3], halo: 0.035, forms: ['round', 'umbrella'],
    leafSize: [0.08, 0.16], leafAlpha: [0.14, 0.32], leafDensity: 3,
  },
  {
    key: 'lilac', foliage: SHAPE.flower, low: [0.75, 0.55, 1.0], high: [1.0, 0.85, 1.0], light: [0.85, 0.65, 1.0],
    particle: 'flowerFall', sparkles: false, vein: 0.15, veinColor: [0.9, 0.7, 1.2], halo: 0.02, forms: ['weeping'],
    leafSize: [0.13, 0.24], leafAlpha: [0.35, 0.7], leafDensity: 1,
  },
  {
    key: 'deeppink', foliage: SHAPE.blossom, low: [1.0, 0.1, 0.48], high: [1.0, 0.4, 0.68], light: [1.0, 0.25, 0.55],
    particle: 'petal', sparkles: false, vein: 0, veinColor: [1, 0.3, 0.6], halo: 0.035, forms: ['umbrella', 'round'],
    leafSize: [0.08, 0.15], leafAlpha: [0.14, 0.32], leafDensity: 4,
  },
  {
    key: 'snow', foliage: SHAPE.blossom, low: [0.85, 0.92, 1.0], high: [1.0, 1.0, 1.0], light: [0.9, 0.93, 1.0],
    particle: 'petal', sparkles: true, vein: 0.2, veinColor: [0.9, 0.95, 1.2], halo: 0.025, forms: ['round', 'umbrella'],
    leafSize: [0.08, 0.15], leafAlpha: [0.1, 0.25], leafDensity: 4,
  },
  {
    key: 'emerald', foliage: SHAPE.leaf, low: [0.04, 0.85, 0.28], high: [0.45, 1.0, 0.55], light: [0.2, 1.0, 0.45],
    particle: 'orb', sparkles: false, vein: 0.5, veinColor: [0.3, 1.3, 0.5], halo: 0.025, forms: ['tall', 'round'],
    leafSize: [0.1, 0.2], leafAlpha: [0.12, 0.3], leafDensity: 3,
  },
  {
    key: 'redpink', foliage: SHAPE.flower, low: [1.0, 0.08, 0.2], high: [1.0, 0.45, 0.55], light: [1.0, 0.25, 0.35],
    particle: 'flowerFall', sparkles: false, vein: 0.2, veinColor: [1.2, 0.3, 0.4], halo: 0.025, forms: ['weeping', 'round'],
    leafSize: [0.13, 0.24], leafAlpha: [0.35, 0.7], leafDensity: 1,
  },
]

export const SPECIES_BY_KEY: Record<string, Species> = Object.fromEntries(SPECIES.map((s) => [s.key, s]))

/** Random but natural tree proportions; giants are two to three times taller than the rest. */
export function randomSpec(rnd: () => number, species: Species, giant: boolean, x: number, z: number, baseY: number): TreeSpec {
  const r = (a: number, b: number) => a + (b - a) * rnd()
  const ri = (a: number, b: number) => Math.floor(r(a, b + 1))
  const form = species.forms[Math.floor(rnd() * species.forms.length)]
  const size = giant ? r(1.7, 2.3) : r(0.95, 1.35)
  const base = { round: 6.5, tall: 8.5, weeping: 8, umbrella: 5 }[form]
  const depth = giant ? 6 : 5
  const c0 = { round: ri(5, 7), tall: ri(5, 6), weeping: ri(4, 6), umbrella: ri(6, 8) }[form]
  return {
    seed: Math.floor(rnd() * 1e9),
    origin: new THREE.Vector3(x, baseY, z),
    trunkHeight: base * size * r(0.9, 1.1),
    trunkRadius: 0.72 * size * r(0.9, 1.15),
    depth,
    children: [c0, ri(3, 4), 3, ri(2, 3), 2, 2],
    spread: { round: 0.8, tall: 0.55, weeping: 0.85, umbrella: 1.1 }[form] + r(-0.08, 0.08),
    lengthRatio: { round: 0.76, tall: 0.72, weeping: 0.78, umbrella: 0.8 }[form] + r(-0.03, 0.03),
    radiusRatio: 0.55,
    upBias: { round: 0.1, tall: 0.35, weeping: 0.12, umbrella: 0.0 }[form],
    droop: { round: 0.12, tall: 0.05, weeping: 1.5, umbrella: 0.3 }[form],
    bend: r(0.16, 0.3),
    trunkLean: new THREE.Vector3(r(-0.5, 0.5), 0, r(-0.5, 0.5)),
    childStart: form === 'tall' ? 0.35 : 0.5,
    roots: ri(5, 7),
    foliageFrom: 3,
  }
}
