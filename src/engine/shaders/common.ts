// Shared GLSL helpers. Everything is procedural, so the app needs no texture files and works offline.

export const NOISE = /* glsl */ `
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash13(i);
  float b = hash13(i + vec3(1.0, 0.0, 0.0));
  float c = hash13(i + vec3(0.0, 1.0, 0.0));
  float d = hash13(i + vec3(1.0, 1.0, 0.0));
  float e = hash13(i + vec3(0.0, 0.0, 1.0));
  float g = hash13(i + vec3(1.0, 0.0, 1.0));
  float h = hash13(i + vec3(0.0, 1.0, 1.0));
  float k = hash13(i + vec3(1.0, 1.0, 1.0));
  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(h, k, f.x), f.y), f.z);
}
float vnoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm3(vec3 p, int oct) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 6; i++) {
    if (i >= oct) break;
    s += a * vnoise3(p);
    p = p * 2.03 + vec3(1.7, 9.2, 4.1);
    a *= 0.5;
  }
  return s;
}
float fbm2(vec2 p, int oct) {
  float s = 0.0;
  float a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 6; i++) {
    if (i >= oct) break;
    s += a * vnoise2(p);
    p = r * p * 2.02 + vec2(3.1, 1.7);
    a *= 0.5;
  }
  return s;
}
`

/** Wrap a world position into a box of size \`period\` centred on the camera: the world never ends. */
export const WRAP = /* glsl */ `
vec3 wrapAround(vec3 p, vec3 cam, vec3 period) {
  return cam + mod(p - cam + 0.5 * period, period) - 0.5 * period;
}
vec2 wrapAround2(vec2 p, vec2 cam, float period) {
  return cam + mod(p - cam + 0.5 * period, vec2(period)) - 0.5 * period;
}
`

/** Soft round glowing sprite. vSoft (0..1) widens the core for out-of-focus bokeh near the camera. */
export const GLOW_SPRITE_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  float core = exp(-r2 * mix(30.0, 4.0, vSoft));
  float halo = exp(-r2 * mix(6.0, 2.2, vSoft)) * 0.42;
  float edge = 1.0 - smoothstep(0.6, 1.0, r2);
  vec3 c = vColor * (core * 2.2 + halo);
  c += vec3(1.0) * core * core * 0.9 * (1.0 - vSoft);
  gl_FragColor = vec4(c * vAlpha * edge, 1.0);
}
`

/**
 * Point size from a world-space size, with a minimum on-screen size.
 * Points smaller than uPixelMin keep a stable size and lose brightness instead,
 * which removes the shimmering of tiny far-away lights.
 */
export const POINT_SIZE = /* glsl */ `
float pointSizePx(float worldSize, float viewZ, float projScale) {
  return worldSize * projScale / max(-viewZ, 0.05);
}
`

/** Uniforms shared by all materials of a world, updated once per frame. */
export interface SharedUniforms {
  uTime: { value: number }
  uCamPos: { value: import('three').Vector3 }
  uProjScale: { value: number }
  uPixelRatio: { value: number }
  uGlow: { value: number }
}
