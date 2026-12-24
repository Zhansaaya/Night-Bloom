import * as THREE from 'three'
import { WRAP } from '../shaders/common'
import { PALETTE, type ArcaneColors } from './SpellRibbons'

/**
 * Endless obsidian floor with procedural rune circles and flowing ley lines, lit by the spells
 * flying above it; plus drifting motes of light. Both follow the camera without any seams.
 */

export const MAX_LIGHTS = 12

const FLOOR_VERT = /* glsl */ `
uniform vec2 uOrigin;
varying vec3 vW;
void main() {
  vec3 p = position + vec3(uOrigin.x, 0.0, uOrigin.y);
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`

const FLOOR_FRAG = /* glsl */ `
uniform vec3 uCamPos;
uniform float uSim;
uniform float uGlow;
uniform vec4 uL[${MAX_LIGHTS}];
uniform vec3 uLC[${MAX_LIGHTS}];
uniform float uShield;
varying vec3 vW;
${PALETTE}
#define CELL 18.0
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float stroke(float d, float w, float aa) { return 1.0 - smoothstep(w - aa, w + aa, d); }

/** one procedural rune circle: rings, a band of glyph strokes, an inner star */
float rune(vec2 d, float seed, float R, float aa) {
  float r = length(d);
  if (r > R * 1.08) return 0.0;
  float a = atan(d.y, d.x);
  float w = 0.05;
  float l = stroke(abs(r - R), w, aa);
  l = max(l, stroke(abs(r - R * 0.8), w * 0.7, aa));
  l = max(l, stroke(abs(r - R * 0.22), w, aa));
  // glyph band
  float n = floor(10.0 + seed * 14.0);
  float k = floor((a / 6.2831853 + 0.5) * n);
  float sa = fract((a / 6.2831853 + 0.5) * n);
  float g = h21(vec2(k, seed * 91.0));
  float band = step(R * 0.8, r) * step(r, R);
  float radial = stroke(abs(sa - 0.5) * r * 6.2831853 / n, w * 0.8, aa);
  float tick = stroke(abs(r - mix(R * 0.82, R * 0.98, g)), w * 0.7, aa) * step(abs(sa - 0.5), 0.3);
  l = max(l, band * (g > 0.45 ? radial : tick));
  // inner star polygon
  float m = floor(3.0 + seed * 5.0);
  float sp = fract((a / 6.2831853) * m + seed);
  float inner = step(R * 0.22, r) * step(r, R * 0.8);
  l = max(l, inner * stroke(abs(sp - 0.5) * r * 6.2831853 / m, w * 0.8, aa) * step(0.5, fract(seed * 7.0)));
  float poly = abs(r * cos(mod(a + seed * 6.28, 6.2831853 / m) - 3.14159 / m) - R * 0.62);
  l = max(l, inner * stroke(poly, w * 0.7, aa));
  return l;
}

void main() {
  vec2 p = vW.xz;
  float dist = length(vW - uCamPos);
  float aa = max(length(fwidth(p)) * 0.7, 0.01);
  vec3 col = vec3(0.006, 0.005, 0.01) * (0.7 + 0.6 * vn(p * 0.15)) ;

  // light of the spells above
  vec3 lit = vec3(0.0);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (uL[i].w <= 0.0) continue;
    vec3 dv = uL[i].xyz - vW;
    float d2 = dot(dv, dv);
    lit += uLC[i] * uL[i].w / (1.0 + d2 * 0.05);
  }
  col += lit * 0.05;

  // runes
  vec2 c = floor(p / CELL);
  vec2 f = p - c * CELL;
  float runeL = 0.0;
  float runeSeed = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 cc = c + vec2(i, j);
      float e = h21(cc * 1.7 + 3.1);
      if (e > 0.34) continue;
      vec2 ctr = (cc + 0.5 + (vec2(h21(cc + 7.0), h21(cc + 13.0)) - 0.5) * 0.4) * CELL;
      float seed = h21(cc + 29.0);
      float R = mix(3.0, 6.5, h21(cc + 41.0));
      float l = rune(p - ctr, seed, R, aa);
      if (l > runeL) { runeL = l; runeSeed = seed; }
    }
  }
  float pulse = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uSim * 0.7 + runeSeed * 20.0), 2.0);
  vec3 runeCol = mix(uPrimary, uSecondary, runeSeed) * runeL * (0.12 + 0.35 * pulse) + runeL * lit * 0.35;

  // ley lines with pulses of energy flowing along them
  vec2 gl = abs(mod(p + CELL * 0.5, CELL * 3.0) - CELL * 1.5);
  float lineX = stroke(gl.x, 0.025, aa);
  float lineZ = stroke(gl.y, 0.025, aa);
  float idX = floor((p.x + CELL * 0.5) / (CELL * 3.0));
  float idZ = floor((p.y + CELL * 0.5) / (CELL * 3.0));
  float flowX = pow(fract(p.y * 0.012 - uSim * 0.25 + h21(vec2(idX, 1.0))), 14.0);
  float flowZ = pow(fract(p.x * 0.012 + uSim * 0.2 + h21(vec2(idZ, 2.0))), 14.0);
  vec3 ley = uPrimary * (lineX * (0.04 + 0.9 * flowX) + lineZ * (0.04 + 0.9 * flowZ));

  // the ward lights the floor in front of the camera
  float sh = uShield * exp(-dot(vW.xz - uCamPos.xz, vW.xz - uCamPos.xz) * 0.004) * 0.03;
  col += runeCol + ley * 0.6 + uPrimary * sh;
  // glossy obsidian: a faint sheen of the magic colour at grazing angles
  vec3 V = normalize(uCamPos - vW);
  col += uPrimary * pow(1.0 - V.y, 6.0) * 0.012;
  float fade = exp(-dist * 0.0075) * (1.0 - smoothstep(420.0, 600.0, dist));
  gl_FragColor = vec4(col * fade * uGlow, 1.0);
}
`

const MOTE_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uCamPos;
uniform float uSim;
uniform float uProjScale;
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;
${PALETTE}
${WRAP}
void main() {
  vec3 period = vec3(90.0, 24.0, 90.0);
  vec3 p = aSeed.xyz * period + vec3(sin(uSim * 0.2 + aSeed.w * 20.0), uSim * (0.15 + 0.3 * aSeed.w), cos(uSim * 0.17 + aSeed.w * 30.0));
  p = wrapAround(p, uCamPos + vec3(0.0, -2.0, 0.0), period);
  p.y = max(p.y, 0.3);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float d = -mv.z;
  float px = (0.03 + 0.04 * aSeed.w) * uProjScale / max(d, 0.1);
  float a = (0.25 + 0.75 * pow(0.5 + 0.5 * sin(uSim * (1.0 + aSeed.w * 2.0) + aSeed.x * 40.0), 3.0)) * (1.0 - smoothstep(30.0, 44.0, length(p.xz - uCamPos.xz)));
  float minPx = 1.4 * max(uPixelRatio, 0.6);
  if (px < minPx) { a *= px * px / (minPx * minPx); px = minPx; }
  gl_PointSize = min(px, 20.0);
  gl_Position = projectionMatrix * mv;
  vColor = mix(uPrimary, uSecondary, aSeed.w) * 0.6;
  vAlpha = a * 0.5;
}
`
const MOTE_FRAG = /* glsl */ `
uniform float uGlow;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(vColor * exp(-r2 * 5.0) * vAlpha * uGlow, 1.0);
}
`

export class Floor {
  readonly mesh: THREE.Mesh
  readonly motes: THREE.Points
  readonly lights = Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4(0, 0, 0, 0))
  readonly lightCols = Array.from({ length: MAX_LIGHTS }, () => new THREE.Color())
  readonly u = { uOrigin: { value: new THREE.Vector2() }, uShield: { value: 0 } }

  constructor(colors: ArcaneColors, sim: THREE.IUniform, shared: { uCamPos: THREE.IUniform; uGlow: THREE.IUniform; uProjScale: THREE.IUniform; uPixelRatio: THREE.IUniform }, motes: number) {
    const g = new THREE.PlaneGeometry(1300, 1300, 1, 1)
    g.rotateX(-Math.PI / 2)
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: {
          ...colors, ...this.u, uSim: sim, uCamPos: shared.uCamPos, uGlow: shared.uGlow,
          uL: { value: this.lights }, uLC: { value: this.lightCols },
        },
        vertexShader: FLOOR_VERT,
        fragmentShader: FLOOR_FRAG,
      }),
    )
    this.mesh.frustumCulled = false

    const seeds = new Float32Array(motes * 4)
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
    const mg = new THREE.BufferGeometry()
    mg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(motes * 3), 3))
    mg.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4))
    this.motes = new THREE.Points(
      mg,
      new THREE.ShaderMaterial({
        uniforms: { ...colors, uSim: sim, uCamPos: shared.uCamPos, uProjScale: shared.uProjScale, uPixelRatio: shared.uPixelRatio, uGlow: shared.uGlow },
        vertexShader: MOTE_VERT,
        fragmentShader: MOTE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    this.motes.frustumCulled = false
  }

  update(cam: THREE.Vector3) {
    const s = 3 * 18
    this.u.uOrigin.value.set(Math.round(cam.x / s) * s, Math.round(cam.z / s) * s)
  }
}
