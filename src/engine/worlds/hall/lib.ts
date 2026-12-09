import * as THREE from 'three'
import { WRAP } from '../../shaders/common'

/** Shared GLSL and helpers of THE CHANDELIER HALL. */

export const COMMON = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform float uGlow;
uniform vec4 uEvent;
uniform float uEventR;
uniform float uMorse;
uniform float uMorseActive;
uniform float uMains;
${WRAP}
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }

// brightness of one light: soft breathing, rare irregular blinks and surges,
// electrical fluctuation, the passing presence and Morse code light writing
float lightFx(float seed, vec3 pos, float blinkiness) {
  float t = uTime;
  float b = 0.84 + 0.16 * sin(t * (0.35 + seed * 0.8) + seed * 50.0);
  float ph = fract(t * 2.0 + seed * 13.0);
  float slot = floor(t * 2.0 + seed * 13.0);
  float win = smoothstep(0.0, 0.12, ph) * (1.0 - smoothstep(0.7, 1.0, ph));
  b *= mix(1.0, 0.15, step(1.0 - 0.012 * blinkiness, hash11(seed * 917.0 + slot)) * win);
  float ph2 = fract(t * 0.5 + seed * 7.0);
  b *= 1.0 + 0.55 * step(0.986, hash11(seed * 331.0 + floor(t * 0.5 + seed * 7.0))) * sin(ph2 * 3.14159);
  b *= uMains;
  float d = length(pos - uEvent.xyz);
  float k = (1.0 - smoothstep(uEventR * 0.45, uEventR, d)) * uEvent.w;
  float hard = 0.5 + 0.5 * sin(t * 21.0 + seed * 40.0) * sin(t * 29.0 + seed * 9.0);
  b *= mix(1.0, 0.12 + 0.7 * hard * hard, k);
  b *= mix(1.0, mix(0.3, 1.9, uMorse), uMorseActive);
  return b;
}
`

// things that hang from a pivot and swing like a pendulum
export const PIVOT = /* glsl */ `
uniform vec3 uPeriod;
attribute vec3 aPivot;
attribute vec4 aP; // length below pivot, scale, phase, spin
attribute vec4 aQ; // sway amplitude, sway frequency, warmth, seed
vec3 pivotW() { return wrapAround(aPivot, uCamPos, uPeriod); }
mat3 swayRot() {
  float amp = aQ.x * (1.0 + 2.5 * uEvent.w * (1.0 - smoothstep(uEventR * 0.4, uEventR * 1.2, length(pivotW() - uEvent.xyz))));
  return rotX(amp * sin(uTime * aQ.y + aP.z)) * rotZ(amp * 0.7 * sin(uTime * aQ.y * 0.83 + aP.z * 1.7));
}
float fadeOf(float d, float a, float b) { return 1.0 - smoothstep(a, b, d); }
`


export const SPRITE_HEAD = /* glsl */ `
${COMMON}
uniform float uProjScale;
uniform float uPixelRatio;
uniform float uCore;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vCore;
`
export const SPRITE_TAIL = /* glsl */ `
  vec4 mv = viewMatrix * vec4(center, 1.0);
  float z = max(-mv.z, 0.05);
  float px = size * uProjScale / z;
  float minPx = 1.7 * uPixelRatio;
  if (px < minPx) { alpha *= px * px / (minPx * minPx); size = minPx * z / uProjScale; }
  alpha *= smoothstep(0.15, 0.9, z);
  vUv = position.xy * 2.0;
  mv.xy += position.xy * 2.0 * size;
  vAlpha = alpha * uGlow;
  vCore = uCore;
  gl_Position = projectionMatrix * mv;
  if (vAlpha < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`
export const SPRITE_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vCore;
void main() {
  float r2 = dot(vUv, vUv);
  if (r2 > 1.0) discard;
  float g = exp(-r2 * 3.0) * 0.4 + exp(-r2 * 24.0) * vCore;
  gl_FragColor = vec4(vColor * g * vAlpha * (1.0 - smoothstep(0.8, 1.0, r2)), 1.0);
}
`


export type Inst = Record<string, { size: number; data: number[] }>

export function instanced(base: THREE.BufferGeometry, attrs: Inst, count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry()
  g.index = base.index
  for (const name of Object.keys(base.attributes)) g.setAttribute(name, base.getAttribute(name))
  for (const [name, a] of Object.entries(attrs)) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(a.data), a.size))
  g.instanceCount = count
  return g
}

