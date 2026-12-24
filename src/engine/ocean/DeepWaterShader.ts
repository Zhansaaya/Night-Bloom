import * as THREE from 'three'
import { NOISE } from '../shaders/common'
import { SKY_FN, type OceanColors } from './CosmosDome'

/**
 * Deep ocean: a ring grid around the camera displaced by long swells (a sum of deep-water
 * waves). The same waves exist in JS (waveHeight) so the camera never dips into the water.
 * The surface reflects the same sky the dome shows (plus glints of stars), the deep body is
 * indigo to black, and under the surface glow threads of bioluminescent plankton with slow
 * rings of light; towards the horizon everything dissolves into the horizon glow.
 */

// direction angle, wavelength (m), amplitude (m), phase
const WAVES: [number, number, number, number][] = [
  [0.3, 160, 1.0, 0.0],
  [1.15, 95, 0.55, 1.7],
  [-0.55, 62, 0.32, 4.1],
  [2.2, 37, 0.16, 2.6],
  [0.85, 23, 0.07, 5.3],
]
const G = 9.81

export function waveHeight(x: number, z: number, t: number, swell: number): number {
  let h = 0
  for (const [a, l, amp, ph] of WAVES) {
    const k = (Math.PI * 2) / l
    const w = Math.sqrt(G * k) * 0.55 // a slow, calm sea
    h += amp * Math.sin(k * (Math.cos(a) * x + Math.sin(a) * z) - w * t + ph)
  }
  return h * swell
}

const WAVE_GLSL = /* glsl */ `
uniform float uSwell;
const int NW = ${WAVES.length};
const vec4 WV[${WAVES.length}] = vec4[](${WAVES.map(([a, l, amp, ph]) => `vec4(${a.toFixed(3)}, ${l.toFixed(1)}, ${amp.toFixed(3)}, ${ph.toFixed(3)})`).join(', ')});
// height and its gradient
vec3 waves(vec2 p, float t) {
  float h = 0.0;
  vec2 g = vec2(0.0);
  for (int i = 0; i < NW; i++) {
    vec4 w = WV[i];
    vec2 d = vec2(cos(w.x), sin(w.x));
    float k = 6.2831853 / w.y;
    float om = sqrt(${G} * k) * 0.55;
    float a = k * dot(d, p) - om * t + w.w;
    h += w.z * sin(a);
    g += w.z * k * cos(a) * d;
  }
  return vec3(h, g) * uSwell;
}
`

const VERT = /* glsl */ `
uniform vec2 uOrigin;
uniform float uTime;
varying vec3 vW;
varying vec2 vGrad;
${WAVE_GLSL}
void main() {
  vec2 xz = position.xz + uOrigin;
  float dist = length(position.xz);
  // far away the swell flattens out under the haze
  float keep = 1.0 - smoothstep(700.0, 2200.0, dist);
  vec3 w = waves(xz, uTime) * keep;
  vW = vec3(xz.x, w.x, xz.y);
  vGrad = w.yz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`

const FRAG = /* glsl */ `
uniform vec3 uCamPos;
uniform float uTime;
uniform int uOct;
varying vec3 vW;
varying vec2 vGrad;
${NOISE}
${SKY_FN}
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// small moving waves on top of the swell (three layers drifting in different directions)
vec2 ripples(vec2 p, float t) {
  vec2 g = vec2(0.0);
  float fr = 0.22;
  float amp = 1.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 q = p * fr + vec2(t * 0.09 * (1.0 + fi * 0.7), t * 0.06 * (1.0 - fi * 0.8)) + fi * 13.1;
    float e = 0.1;
    float a = vnoise2(q);
    g += vec2(vnoise2(q + vec2(e, 0.0)) - a, vnoise2(q + vec2(0.0, e)) - a) / e * fr * amp;
    fr *= 2.4;
    amp *= 0.5;
  }
  return g;
}
void main() {
  vec3 V = uCamPos - vW;
  float dist = length(V);
  V /= dist;
  // normal: swell gradient + fine ripples near the camera
  vec2 grad = vGrad;
  float detail = 1.0 - smoothstep(40.0, 700.0, dist);
  vec2 rg = detail > 0.0 ? ripples(vW.xz, uTime) : vec2(0.0);
  // the swell + small waves for the reflections; even finer for the glitter of the moon path
  vec3 n = normalize(vec3(-(grad.x + rg.x * 0.35 * detail), 1.0, -(grad.y + rg.y * 0.35 * detail)));
  vec3 nf = normalize(vec3(-(grad.x + rg.x * 0.9 * detail), 1.0, -(grad.y + rg.y * 0.9 * detail)));
  float ndv = max(dot(n, V), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, n);
  R.y = abs(R.y);
  vec3 refl = skyColor(R, uTime, uOct);
  // glints of stars in the moving water
  vec2 sc = R.xz / (R.y + 0.15) * 220.0;
  float star = step(0.9965 - 0.002 * uDensity, h21(floor(sc))) * (1.0 - smoothstep(0.0, 0.45, length(fract(sc) - 0.5)));
  refl += uStarCol * star * 1.2 * (1.0 - smoothstep(80.0, 400.0, dist)) * uBright;

  // the deep body of the water
  float crest = clamp(vW.y * 0.25 + 0.5, 0.0, 1.0);
  vec3 body = mix(uDeep, uWater * 0.45, crest * 0.7 + pow(1.0 - ndv, 2.0) * 0.3);

  // bioluminescence just below the surface (parallax: seen through the water)
  vec3 bio = vec3(0.0);
  float bioNear = 1.0 - smoothstep(60.0, 260.0, dist);
  if (bioNear > 0.0) {
    vec2 below = vW.xz - V.xz / max(V.y, 0.2) * 1.6 + grad * 0.8;
    vec2 q = below * 0.11 + vec2(uTime * 0.01, -uTime * 0.008);
    float f = 1.0 - abs(fbm2(q, 3) * 2.0 - 1.0);
    // thin threads, only in drifting patches
    float patchy = smoothstep(0.58, 0.85, vnoise2(below * 0.013 + vec2(uTime * 0.003, 7.0)));
    float threads = pow(f, 26.0) * 0.15 * patchy;
    // tiny plankton sparks
    vec2 pc = below * 2.2;
    float hc = h21(floor(pc));
    float sp = step(1.0 - 0.045 * uDensity, hc) * (1.0 - smoothstep(0.05, 0.3, length(fract(pc) - 0.5)));
    sp *= 0.5 + 0.5 * sin(uTime * (1.0 + hc * 3.0) + hc * 60.0);
    // slow rings of light rolling through the plankton
    vec2 cell = floor(below / 90.0);
    vec2 ctr = (cell + 0.5 + (vec2(h21(cell), h21(cell + 3.7)) - 0.5) * 0.6) * 90.0;
    float age = fract(uTime * 0.025 + h21(cell + 9.1));
    float rad = age * 70.0;
    float ring = exp(-pow(length(below - ctr) - rad, 2.0) * 0.012) * (1.0 - age) * step(0.4, h21(cell + 1.3));
    bio = uGlowCol * (threads * (0.4 + 2.2 * ring) + sp * (0.45 + 2.2 * ring) + ring * 0.04) * bioNear * uDensity;
  }

  // a living sheen: the faces of the waves catch the horizon glow
  float face = pow(clamp(1.0 - abs(n.y), 0.0, 1.0), 0.8);
  body += uHorizon * face * 0.35 + uWater * pow(crest, 3.0) * 0.12;
  vec3 col = mix(body + bio * (1.0 - fres), refl, clamp(fres * 1.3, 0.0, 1.0));
  // the moon path: thousands of tiny glints on the moving water
  vec3 Rf = reflect(-V, nf);
  float mdot = max(dot(Rf, uMoonDir), 0.0);
  float glitter = pow(mdot, 260.0) * 5.0 + pow(mdot, 40.0) * 0.18 + pow(max(dot(R, uMoonDir), 0.0), 12.0) * 0.06;
  col += uMoonCol * glitter * uBright;
  // seamless horizon: the water dissolves into the same glow as the sky
  float fog = 1.0 - exp(-dist * 0.0014);
  col = mix(col, uHorizon * 1.15 + uHorizon * exp(-abs(R.y) * 12.0) * 0.2, fog * fog);
  gl_FragColor = vec4(col, 1.0);
}
`

function ringGrid(): THREE.BufferGeometry {
  const radii: number[] = [0]
  let r = 0
  while (r < 3500) {
    r += r < 10 ? 0.5 : r * 0.045
    radii.push(r)
  }
  const SEG = 220
  const pos: number[] = []
  for (const rad of radii) for (let s = 0; s <= SEG; s++) {
    const a = (s / SEG) * Math.PI * 2
    pos.push(Math.cos(a) * rad, 0, Math.sin(a) * rad)
  }
  const idx: number[] = []
  for (let i = 0; i < radii.length - 1; i++) for (let s = 0; s < SEG; s++) {
    const a = i * (SEG + 1) + s
    const b = a + SEG + 1
    idx.push(a, b, a + 1, a + 1, b, b + 1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  return g
}

export class DeepWater {
  readonly mesh: THREE.Mesh
  readonly u = { uOrigin: { value: new THREE.Vector2() }, uSwell: { value: 1 }, uOct: { value: 4 } }

  constructor(colors: OceanColors, shared: { uCamPos: THREE.IUniform; uTime: THREE.IUniform }) {
    this.mesh = new THREE.Mesh(
      ringGrid(),
      new THREE.ShaderMaterial({
        uniforms: { ...colors, ...this.u, uCamPos: shared.uCamPos, uTime: shared.uTime },
        vertexShader: VERT,
        fragmentShader: FRAG,
        side: THREE.DoubleSide,
      }),
    )
    this.mesh.frustumCulled = false
  }

  update(cam: THREE.Vector3) {
    const s = 4
    this.u.uOrigin.value.set(Math.round(cam.x / s) * s, Math.round(cam.z / s) * s)
  }
}
