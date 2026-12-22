import * as THREE from 'three'
import { NOISE } from '../../shaders/common'
import type { SharedUniforms } from '../../shaders/common'
import { WINTER_COMMON, type WinterUniforms } from './common'
import { makeGroundGrid } from './geometry'

/**
 * Endless snow cover: a ring grid that follows the camera, lifted by the procedural terrain.
 * Moonlight with long tree shadows, warm lantern light pools, wind ripples and glittering
 * crystals, all computed per pixel.
 */

const VERT = /* glsl */ `
uniform vec2 uGridOrigin;
varying vec3 vW;
varying vec3 vN;
${NOISE}
${WINTER_COMMON}
void main() {
  vec2 xz = position.xz + uGridOrigin;
  float dist = length(position.xz);
  float flatten = 1.0 - smoothstep(900.0, 2600.0, dist);
  float h = terrainH(xz) * flatten;
  float e = max(0.5, dist * 0.03);
  float hx = terrainH(xz + vec2(e, 0.0)) * flatten;
  float hz = terrainH(xz + vec2(0.0, e)) * flatten;
  vN = normalize(vec3(h - hx, e, h - hz));
  vW = vec3(xz.x, h, xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`

const FRAG = /* glsl */ `
uniform float uSnowLight;
uniform vec2 uRippleDir;
uniform float uDetail;
varying vec3 vW;
varying vec3 vN;
${NOISE}
${WINTER_COMMON}
float ripple(vec2 q) {
  return vnoise2(vec2(q.x * 0.32, q.y * 1.5)) * 0.65 + vnoise2(vec2(q.x * 1.1, q.y * 4.2) + 7.3) * 0.35;
}
void main() {
  vec3 V = uCamPos - vW;
  float dist = length(V);
  V /= dist;
  vec3 n = normalize(vN);

  // wind ripples and soft drifts (only near, where they can be seen)
  float detail = (1.0 - smoothstep(20.0, 80.0, dist)) * uDetail;
  if (detail > 0.0) {
    vec2 wd = uRippleDir;
    vec2 q = vec2(dot(vW.xz, wd), dot(vW.xz, vec2(-wd.y, wd.x)));
    float e = 0.08;
    float r0 = ripple(q);
    float rx = ripple(q + vec2(e, 0.0));
    float rz = ripple(q + vec2(0.0, e));
    vec2 g = vec2(rx - r0, rz - r0) / e * 0.09 * detail;
    vec2 gw = wd * g.x + vec2(-wd.y, wd.x) * g.y;
    n = normalize(n - vec3(gw.x, 0.0, gw.y));
  }

  float sh = 1.0;
  if (dist < 150.0) sh = mix(treeShadow(vW), 1.0, smoothstep(110.0, 150.0, dist));
  vec3 albedo = vec3(0.9, 0.92, 0.95);
  vec3 col = moonLit(n, albedo, sh) * uSnowLight;
  // soft moon sheen on the snow surface
  vec3 Hm = normalize(uMoonDir + V);
  col += vec3(0.8, 0.87, 1.0) * uMoonLight * pow(max(dot(n, Hm), 0.0), 30.0) * 0.1 * sh;

  vec3 lights = vec3(0.0);
  if (dist < 240.0) lights = winterLights(vW, vW.y, n, 1.0, dist < 130.0, false) * (1.0 - smoothstep(200.0, 240.0, dist));
  col += albedo * lights;

  // glittering snow crystals: tiny facets that catch the moon or a lantern
  if (dist < 32.0) {
    vec2 gp = vW.xz * 7.0;
    vec2 gi = floor(gp);
    ivec2 gc = ivec2(gi);
    float r = r01(gc, 91u);
    if (r > 0.9) {
      vec2 o = vec2(r01(gc, 92u), r01(gc, 93u));
      vec2 f = gp - gi - (0.2 + 0.6 * o);
      float s = exp(-dot(f, f) * 140.0);
      vec3 fn = normalize(vec3(o.x - 0.5, 0.9, o.y - 0.5));
      float glint = pow(max(dot(reflect(-V, fn), uMoonDir), 0.0), 80.0);
      float tw = pow(fract(r * 97.0 + dot(V, vec3(11.0, 7.0, 13.0)) * 0.6), 18.0);
      float fade = 1.0 - dist / 32.0;
      col += (vec3(0.85, 0.92, 1.0) * uMoonLight * sh * glint * 7.0 + lights * tw * 3.0) * s * fade;
    }
  }
  col = winterFog(col, vW);
  gl_FragColor = vec4(col, 1.0);
}
`

export class Ground {
  readonly mesh: THREE.Mesh
  readonly u = {
    uGridOrigin: { value: new THREE.Vector2() },
    uRippleDir: { value: new THREE.Vector2(0, 1) },
    uDetail: { value: 1 },
  }

  constructor(shared: SharedUniforms, W: WinterUniforms, extra: Record<string, THREE.IUniform>) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime, uCamPos: shared.uCamPos, ...W, ...extra, ...this.u },
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.DoubleSide,
    })
    this.mesh = new THREE.Mesh(makeGroundGrid(), mat)
    this.mesh.frustumCulled = false
  }

  update(cam: THREE.Vector3) {
    const s = 2
    this.u.uGridOrigin.value.set(Math.round(cam.x / s) * s, Math.round(cam.z / s) * s)
  }
}
