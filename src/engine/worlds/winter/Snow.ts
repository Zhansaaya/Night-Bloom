import * as THREE from 'three'
import { NOISE, WRAP } from '../../shaders/common'
import type { SharedUniforms } from '../../shaders/common'
import { mulberry32 } from '../World'
import { WINTER_COMMON, type WinterUniforms } from './common'

/**
 * Snowfall on the GPU. Every flake is one instanced quad; its position is
 *   start + integrated wind offset - integrated fall offset + swirling turbulence,
 * wrapped into a box around the camera. No flake is ever created or destroyed and JS never
 * touches a single flake: only a few uniforms change per frame. Fast flakes are drawn as
 * short motion-blurred streaks, flakes near lanterns catch their warm light.
 */

const VERT = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uPeriod;
uniform float uFallOff;
uniform float uFall;
uniform float uSize;
uniform float uAlpha;
uniform float uStreak;
uniform float uTurb;
uniform float uDrift;
uniform float uWindMul;
uniform float uProjScale;
uniform float uPixelRatio;
uniform vec2 uRes;
uniform float uSnowLight;
uniform float uLightTrees;
uniform float uLightFloat;
varying vec2 vQ;
varying float vLen;
varying float vSoft;
varying vec3 vColor;
varying float vAlpha;
${NOISE}
${WRAP}
${WINTER_COMMON}
void hide() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vAlpha = 0.0; vColor = vec3(0.0); vQ = vec2(0.0); vLen = 0.0; vSoft = 0.0; }
void main() {
  float w = aSeed.w;
  // speed factors come in steps, so the (periodically reset) offsets never make flakes jump
  float fallK = 0.6 + 0.15 * floor(fract(w * 13.7) * 5.999);
  float windK = (0.8 + 0.1 * floor(fract(w * 7.31) * 4.999)) * uWindMul;
  vec3 p = aSeed.xyz * uPeriod;
  p.xz += uWindOff * windK;
  if (uDrift < 0.5) p.y -= uFallOff * fallK;
  vec3 center = uCamPos + vec3(0.0, uPeriod.y * 0.15, 0.0);
  p = wrapAround(p, center, uPeriod);
  // swirling turbulence (and its velocity, for the streaks)
  float ph = w * 60.0;
  vec3 q = p * 0.11;
  float a1 = uTime * 0.9 + q.y * 2.0 + q.z + ph;
  float a2 = uTime * 0.7 + q.x * 1.7 + ph * 1.3;
  float a3 = uTime * 0.8 + q.z * 2.1 - q.x + ph * 0.7;
  vec3 tb = vec3(sin(a1), sin(a2) * 0.45, cos(a3)) * uTurb;
  vec3 tv = vec3(cos(a1) * 0.9, cos(a2) * 0.7 * 0.45, -sin(a3) * 0.8) * uTurb;
  float fl = fract(w * 31.0);
  tb += vec3(sin(uTime * 2.7 + ph * 3.0), 0.0, cos(uTime * 2.3 + ph * 2.0)) * 0.07 * fl;
  p += tb;
  float gy = terrainH(p.xz);
  if (uDrift > 0.5) p.y = gy + 0.03 + aSeed.y * aSeed.y * 1.6 + tb.y * 0.3;
  vec3 v = vec3(uWindVel.x * windK, uDrift > 0.5 ? 0.0 : -uFall * fallK, uWindVel.y * windK) + tv;

  // flakes sink into the snow cover
  float ground = smoothstep(gy - 0.05, gy + 0.2, p.y);
  // soft edges of the box: no flake pops in or out
  vec3 rel = abs(p - center) / (uPeriod * 0.5);
  float edge = 1.0 - smoothstep(0.72, 0.98, max(rel.x, max(rel.y, rel.z)));
  if (ground * edge <= 0.0) { hide(); return; }

  vec4 c0 = projectionMatrix * viewMatrix * vec4(p, 1.0);
  vec4 c1 = projectionMatrix * viewMatrix * vec4(p - v * uStreak, 1.0);
  if (c0.w < 0.08 || c1.w < 0.08) { hide(); return; }
  vec2 px0 = c0.xy / c0.w * 0.5 * uRes;
  vec2 px1 = c1.xy / c1.w * 0.5 * uRes;
  float size = mix(0.009, 0.026, w * w) * uSize;
  float rpx = size * uProjScale / c0.w;
  float minPx = 0.8 * max(uPixelRatio, 0.6);
  float alpha = uAlpha * mix(0.55, 1.0, fract(w * 3.7));
  if (rpx < minPx) { alpha *= (rpx * rpx) / (minPx * minPx); rpx = minPx; }
  // very close flakes are big and out of focus
  float soft = smoothstep(14.0, 60.0, rpx);
  rpx = min(rpx, 70.0);
  alpha *= mix(1.0, 0.35, soft);
  alpha *= smoothstep(0.12, 0.6, c0.w);
  vec2 d = px1 - px0;
  float L = length(d);
  vec2 dir = L > 1e-3 ? d / L : vec2(0.0, 1.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float along = position.y * (L + 2.0 * rpx) - rpx;
  vec2 pix = px0 + dir * along + nrm * position.x * rpx;
  // a streak spreads the same light over a longer path
  alpha *= rpx / (rpx + L * 0.55);
  vQ = vec2(position.x, along / rpx);
  vLen = L / rpx;
  vSoft = soft;
  gl_Position = vec4(pix / (0.5 * uRes) * c0.w, c0.z, c0.w);

  vec3 lights = winterLights(p, gy, vec3(0.0, 1.0, 0.0), 0.0, uLightTrees > 0.5, uLightFloat > 0.5);
  vec3 moon = vec3(0.8, 0.86, 1.0) * uMoonLight * 0.5 + uSkyAmb * 1.6;
  vec3 col = vec3(0.9, 0.93, 1.0) * moon * uSnowLight + lights * 1.6;
  vColor = winterFog(col, p);
  vAlpha = alpha * ground * edge;
}
`

const FRAG = /* glsl */ `
varying vec2 vQ;
varying float vLen;
varying float vSoft;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float dy = max(0.0, max(-vQ.y, vQ.y - vLen));
  float d2 = vQ.x * vQ.x + dy * dy;
  if (d2 > 1.0) discard;
  float a = exp(-d2 * mix(3.2, 1.6, vSoft)) * (1.0 - smoothstep(0.7, 1.0, d2)) * vAlpha;
  gl_FragColor = vec4(vColor * a, a);
}
`

export interface SnowLayerOptions {
  max: number
  period: THREE.Vector3
  size: number
  alpha: number
  drift?: boolean
  windMul?: number
  lightTrees?: boolean
  lightFloat?: boolean
  seed: number
}

export class SnowLayer {
  readonly mesh: THREE.Mesh
  readonly geo: THREE.InstancedBufferGeometry
  readonly u: Record<string, THREE.IUniform>
  readonly max: number

  constructor(shared: SharedUniforms, W: WinterUniforms, extra: Record<string, THREE.IUniform>, o: SnowLayerOptions) {
    this.max = o.max
    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3))
    geo.setIndex([0, 1, 2, 1, 3, 2])
    const rnd = mulberry32(o.seed)
    const seeds = new Float32Array(o.max * 4)
    for (let i = 0; i < o.max * 4; i++) seeds[i] = rnd()
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4))
    geo.instanceCount = o.max
    this.geo = geo
    this.u = {
      uPeriod: { value: o.period },
      uSize: { value: o.size },
      uAlpha: { value: o.alpha },
      uDrift: { value: o.drift ? 1 : 0 },
      uWindMul: { value: o.windMul ?? 1 },
      uLightTrees: { value: o.lightTrees ? 1 : 0 },
      uLightFloat: { value: o.lightFloat ? 1 : 0 },
    }
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: shared.uTime,
        uCamPos: shared.uCamPos,
        uProjScale: shared.uProjScale,
        uPixelRatio: shared.uPixelRatio,
        ...W,
        ...extra,
        ...this.u,
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    })
    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 5
  }

  setCount(share: number) {
    this.geo.instanceCount = Math.max(0, Math.min(this.max, Math.round(this.max * share)))
    this.mesh.visible = this.geo.instanceCount > 0
  }
}
