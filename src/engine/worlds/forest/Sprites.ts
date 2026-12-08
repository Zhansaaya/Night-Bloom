import * as THREE from 'three'
import type { SharedUniforms } from '../../shaders/common'
import { WRAP } from '../../shaders/common'

/**
 * Instanced camera-facing sprites with procedural shapes (leaf, flower, sakura blossom,
 * sparkle, petal, halo). One quad geometry, one draw call per system.
 * Each system provides its own motion code (BODY) that sets:
 *   wp (world position), size, rot (in-plane rotation), flip (fake 3D tumbling), col, alpha.
 */

export const SHAPE = { leaf: 0, flower: 1, blossom: 2, sparkle: 3, petal: 4, halo: 5, orb: 6 } as const

const PREFIX = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform float uProjScale;
uniform float uPixelRatio;
uniform float uGlow;
uniform float uSwayY;
uniform float uNear;
uniform vec2 uFadeFar;
uniform float uAlphaMul;
attribute vec3 aA;
attribute vec4 aB;
attribute vec4 aC;
attribute vec3 aColor;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
${WRAP}
// same gentle crown sway as the branches, so flowers stay on their twigs
vec3 crownSway(vec3 p) {
  float h = max(0.0, p.y - uSwayY + 4.0);
  p.x += sin(uTime * 0.35 + p.y * 0.2) * 0.012 * h;
  p.z += sin(uTime * 0.3 + p.x * 0.2) * 0.01 * h;
  return p;
}
`

const MAIN_START = /* glsl */ `
void main() {
  vec3 wp = aA;
  float size = 0.2;
  float rot = 0.0;
  float flip = 1.0;
  vec3 col = aColor;
  float alpha = 1.0;
`

const MAIN_END = /* glsl */ `
  // distant trees dissolve into the darkness (new trees appear there unnoticed)
  alpha *= (1.0 - smoothstep(uFadeFar.x, uFadeFar.y, length(wp - uCamPos))) * uAlphaMul;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  float z = max(-mv.z, 0.05);
  float px = size * uProjScale / z;
  float minPx = 1.6 * uPixelRatio;
  if (px < minPx) {
    alpha *= (px * px) / (minPx * minPx);
    size = minPx * z / uProjScale;
  }
  // sprites that touch the lens fade out instead of filling the screen
  alpha *= smoothstep(0.15, 0.9, z);
  vec2 q = position.xy * 2.0;
  vUv = q;
  q.x *= flip;
  float c = cos(rot), s = sin(rot);
  q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  mv.xy += q * size;
  vColor = col;
  vAlpha = alpha * uGlow;
  gl_Position = projectionMatrix * mv;
  if (vAlpha < 0.003 || -mv.z < 0.02) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`

const FRAG = /* glsl */ `
uniform float uShape;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = vUv;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float r = sqrt(r2);
  float th = atan(p.y, p.x);
  vec3 col;
  if (uShape < 0.5) {
    // leaf: almond shape with a bright centre vein
    float w = 0.48 * pow(max(1.0 - p.y * p.y, 0.0), 0.85) * (1.0 - 0.25 * p.y);
    float m = 1.0 - smoothstep(-0.08, 0.02, abs(p.x) - w);
    float vein = exp(-p.x * p.x * 300.0) * 0.6;
    col = vColor * (m * (0.7 + vein) + exp(-r2 * 3.0) * 0.25);
  } else if (uShape < 1.5) {
    // five-petal flower with a light centre
    float k = pow(abs(cos(2.5 * th)), 0.7);
    float R = 0.36 + 0.56 * k;
    float m = 1.0 - smoothstep(R - 0.1, R, r);
    float inner = 1.0 - smoothstep(0.0, 0.22, r);
    col = vColor * m * (0.65 + 0.35 * r / R) + vec3(1.0, 0.92, 0.75) * inner * 0.9 + vColor * exp(-r2 * 2.5) * 0.3;
  } else if (uShape < 2.5) {
    // sakura blossom: five notched petals
    float k = abs(cos(2.5 * th));
    float R = 0.34 + 0.6 * pow(k, 0.5) - 0.2 * pow(k, 40.0);
    float m = 1.0 - smoothstep(R - 0.1, R, r);
    float inner = exp(-r2 * 30.0);
    col = vColor * m * (0.55 + 0.45 * r) + vec3(1.0, 0.75, 0.85) * inner * 0.8 + vColor * exp(-r2 * 2.0) * 0.35;
  } else if (uShape < 3.5) {
    // twinkling star dust: bright core with four soft rays
    float core = exp(-r2 * 22.0);
    float rays = exp(-abs(p.x) * 16.0) * exp(-p.y * p.y * 3.0) + exp(-abs(p.y) * 16.0) * exp(-p.x * p.x * 3.0);
    col = vColor * (core * 2.2 + rays * 0.45 + exp(-r2 * 4.0) * 0.25);
  } else if (uShape < 4.5) {
    // single petal with a small notch at its tip
    vec2 e = vec2(p.x / 0.46, (p.y + 0.05) / 0.92);
    float m = 1.0 - smoothstep(0.85, 1.0, dot(e, e));
    m *= 1.0 - smoothstep(0.55, 0.8, p.y) * (1.0 - smoothstep(0.0, 0.16, abs(p.x)));
    col = vColor * m * (0.6 + 0.4 * (1.0 - r)) + vColor * exp(-r2 * 2.0) * 0.2;
  } else if (uShape < 5.5) {
    // large soft halo of light around a crown
    col = vColor * exp(-r2 * 3.2);
  } else {
    // small glowing orb
    col = vColor * (exp(-r2 * 9.0) * 1.6 + exp(-r2 * 2.5) * 0.3);
  }
  gl_FragColor = vec4(col * vAlpha * (1.0 - smoothstep(0.85, 1.0, r2)), 1.0);
}
`

export interface SpriteAttrs {
  A: Float32Array // vec3 per instance
  B: Float32Array // vec4
  C: Float32Array // vec4
  color: Float32Array // vec3
}

export class SpriteSystem {
  readonly mesh: THREE.Mesh
  readonly count: number

  constructor(shared: SharedUniforms, attrs: SpriteAttrs, shape: number, body: string, swayY = 0, extraUniforms: Record<string, THREE.IUniform> = {}) {
    this.count = attrs.A.length / 3
    const quad = new THREE.PlaneGeometry(1, 1)
    const g = new THREE.InstancedBufferGeometry()
    g.index = quad.index
    g.setAttribute('position', quad.getAttribute('position'))
    g.setAttribute('aA', new THREE.InstancedBufferAttribute(attrs.A, 3))
    g.setAttribute('aB', new THREE.InstancedBufferAttribute(attrs.B, 4))
    g.setAttribute('aC', new THREE.InstancedBufferAttribute(attrs.C, 4))
    g.setAttribute('aColor', new THREE.InstancedBufferAttribute(attrs.color, 3))
    g.instanceCount = this.count
    const m = new THREE.ShaderMaterial({
      uniforms: {
        ...shared,
        uShape: { value: shape },
        uSwayY: { value: swayY },
        uFadeFar: { value: new THREE.Vector2(1e5, 2e5) },
        uAlphaMul: { value: 1 },
        ...extraUniforms,
      },
      vertexShader: PREFIX + MAIN_START + body + MAIN_END,
      fragmentShader: FRAG,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    })
    this.mesh = new THREE.Mesh(g, m)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
  }

  setDensity(d: number) {
    ;(this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.max(0, Math.round(this.count * d))
    this.mesh.visible = d > 0
  }

  setFade(near: number, far: number) {
    ;(this.mesh.material as THREE.ShaderMaterial).uniforms.uFadeFar.value.set(near, far)
  }

  set alphaMul(v: number) {
    ;(this.mesh.material as THREE.ShaderMaterial).uniforms.uAlphaMul.value = v
  }
}

export function attrs(n: number): SpriteAttrs {
  return { A: new Float32Array(n * 3), B: new Float32Array(n * 4), C: new Float32Array(n * 4), color: new Float32Array(n * 3) }
}
