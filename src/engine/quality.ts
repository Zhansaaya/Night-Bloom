import type { Quality } from '../state/store'

export interface QualityProfile {
  level: 'low' | 'medium' | 'high'
  maxPixelRatio: number
  minPixelRatio: number
  msaa: number
  reflectionScale: number
  octaves: number
  bloomScale: number
}

const PROFILES: Record<'low' | 'medium' | 'high', QualityProfile> = {
  low: { level: "low", maxPixelRatio: 0.85, minPixelRatio: 0.55, msaa: 0, reflectionScale: 0.35, octaves: 3, bloomScale: 0.75 },
  medium: { level: 'medium', maxPixelRatio: 1.25, minPixelRatio: 0.7, msaa: 0, reflectionScale: 0.5, octaves: 4, bloomScale: 1 },
  high: { level: 'high', maxPixelRatio: 2, minPixelRatio: 1, msaa: 4, reflectionScale: 0.7, octaves: 5, bloomScale: 1 },
}

export function resolveQuality(q: Quality): QualityProfile {
  if (q === 'auto') {
    // Auto starts at medium settings and then adapts the render resolution to the real frame rate.
    return { ...PROFILES.medium, maxPixelRatio: 1.5, minPixelRatio: 0.55 }
  }
  return PROFILES[q]
}
