import * as THREE from 'three'
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'

/**
 * Smooth, stable bloom (mip chain with a 13-tap downsample and a tent-filter upsample).
 * - round, soft halos instead of the boxy look of a truncated blur;
 * - Karis averaging on the first step: tiny very bright points do not flicker as they move.
 */

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

const DOWN = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uPrefilter;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// broken pixels (NaN / infinity) are ignored, so one bad pixel can never bloom into a white disc
vec3 S(vec2 o) {
  vec3 c = texture2D(tSrc, vUv + uTexel * o).rgb;
  if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);
  return min(c, vec3(256.0));
}
vec3 karis(vec3 a, vec3 b, vec3 c, vec3 d) {
  float wa = 1.0 / (1.0 + luma(a)), wb = 1.0 / (1.0 + luma(b)), wc = 1.0 / (1.0 + luma(c)), wd = 1.0 / (1.0 + luma(d));
  return (a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd);
}
void main() {
  vec3 a = S(vec2(-2.0, 2.0)), b = S(vec2(0.0, 2.0)), c = S(vec2(2.0, 2.0));
  vec3 d = S(vec2(-2.0, 0.0)), e = S(vec2(0.0, 0.0)), f = S(vec2(2.0, 0.0));
  vec3 g = S(vec2(-2.0, -2.0)), h = S(vec2(0.0, -2.0)), i = S(vec2(2.0, -2.0));
  vec3 j = S(vec2(-1.0, 1.0)), k = S(vec2(1.0, 1.0)), l = S(vec2(-1.0, -1.0)), m = S(vec2(1.0, -1.0));
  vec3 col;
  if (uPrefilter > 0.5) {
    col = karis(j, k, l, m) * 0.5
        + karis(a, b, d, e) * 0.125 + karis(b, c, e, f) * 0.125
        + karis(d, e, g, h) * 0.125 + karis(e, f, h, i) * 0.125;
    float br = max(col.r, max(col.g, col.b));
    float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    rq = rq * rq / (4.0 * uKnee + 1e-5);
    col *= max(rq, br - uThreshold) / max(br, 1e-5);
    col = min(col, vec3(64.0));
  } else {
    col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`

const UP = /* glsl */ `
uniform sampler2D tLow;
uniform sampler2D tHigh;
uniform vec2 uTexel;
uniform float uScatter;
varying vec2 vUv;
vec3 L(vec2 o) { return texture2D(tLow, vUv + uTexel * o).rgb; }
void main() {
  vec3 s = L(vec2(0.0)) * 4.0
    + (L(vec2(-1.0, 0.0)) + L(vec2(1.0, 0.0)) + L(vec2(0.0, -1.0)) + L(vec2(0.0, 1.0))) * 2.0
    + (L(vec2(-1.0, -1.0)) + L(vec2(1.0, -1.0)) + L(vec2(-1.0, 1.0)) + L(vec2(1.0, 1.0)));
  s /= 16.0;
  vec3 high = texture2D(tHigh, vUv).rgb;
  gl_FragColor = vec4(high + s * uScatter, 1.0);
}
`

const COMPOSITE = /* glsl */ `
uniform sampler2D tBase;
uniform sampler2D tBloom;
uniform float uStrength;
varying vec2 vUv;
void main() {
  vec3 base = texture2D(tBase, vUv).rgb;
  vec3 bloom = texture2D(tBloom, vUv).rgb;
  gl_FragColor = vec4(base + bloom * uStrength, 1.0);
}
`

const LEVELS = 6

export class SoftBloomPass extends Pass {
  strength = 1
  radius = 0.6
  threshold = 0.15
  private down: THREE.WebGLRenderTarget[] = []
  private up: THREE.WebGLRenderTarget[] = []
  private downMat: THREE.ShaderMaterial
  private upMat: THREE.ShaderMaterial
  private compMat: THREE.ShaderMaterial
  private quad: FullScreenQuad
  private resScale = 1

  constructor() {
    super()
    const opts = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }
    for (let i = 0; i < LEVELS; i++) {
      this.down.push(new THREE.WebGLRenderTarget(1, 1, opts))
      if (i < LEVELS - 1) this.up.push(new THREE.WebGLRenderTarget(1, 1, opts))
    }
    this.downMat = new THREE.ShaderMaterial({
      uniforms: {
        tSrc: { value: null },
        uTexel: { value: new THREE.Vector2() },
        uPrefilter: { value: 0 },
        uThreshold: { value: 0.15 },
        uKnee: { value: 0.1 },
      },
      vertexShader: VERT,
      fragmentShader: DOWN,
      depthTest: false,
      depthWrite: false,
    })
    this.upMat = new THREE.ShaderMaterial({
      uniforms: { tLow: { value: null }, tHigh: { value: null }, uTexel: { value: new THREE.Vector2() }, uScatter: { value: 0.7 } },
      vertexShader: VERT,
      fragmentShader: UP,
      depthTest: false,
      depthWrite: false,
    })
    this.compMat = new THREE.ShaderMaterial({
      uniforms: { tBase: { value: null }, tBloom: { value: null }, uStrength: { value: 1 } },
      vertexShader: VERT,
      fragmentShader: COMPOSITE,
      depthTest: false,
      depthWrite: false,
    })
    this.quad = new FullScreenQuad(this.downMat)
  }

  /** scale < 1 renders the glow at a lower resolution (cheaper on weak GPUs) */
  setResolutionScale(s: number) {
    this.resScale = s
  }

  setSize(width: number, height: number) {
    let w = Math.max(2, Math.round((width * this.resScale) / 2))
    let h = Math.max(2, Math.round((height * this.resScale) / 2))
    for (let i = 0; i < LEVELS; i++) {
      this.down[i].setSize(w, h)
      if (i < LEVELS - 1) this.up[i].setSize(w, h)
      w = Math.max(2, Math.round(w / 2))
      h = Math.max(2, Math.round(h / 2))
    }
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const autoClear = renderer.autoClear
    renderer.autoClear = false

    // downsample chain
    this.quad.material = this.downMat
    const du = this.downMat.uniforms
    du.uThreshold.value = this.threshold
    du.uKnee.value = Math.max(0.05, this.threshold * 0.6)
    let src: THREE.Texture = readBuffer.texture
    let sw = readBuffer.width, sh = readBuffer.height
    for (let i = 0; i < LEVELS; i++) {
      du.tSrc.value = src
      du.uTexel.value.set(1 / sw, 1 / sh)
      du.uPrefilter.value = i === 0 ? 1 : 0
      renderer.setRenderTarget(this.down[i])
      this.quad.render(renderer)
      src = this.down[i].texture
      sw = this.down[i].width
      sh = this.down[i].height
    }

    // upsample chain, accumulating every level
    this.quad.material = this.upMat
    const uu = this.upMat.uniforms
    uu.uScatter.value = 0.35 + this.radius * 0.6
    let low: THREE.WebGLRenderTarget = this.down[LEVELS - 1]
    for (let i = LEVELS - 2; i >= 0; i--) {
      uu.tLow.value = low.texture
      uu.tHigh.value = this.down[i].texture
      uu.uTexel.value.set(1 / low.width, 1 / low.height)
      renderer.setRenderTarget(this.up[i])
      this.quad.render(renderer)
      low = this.up[i]
    }

    // composite over the image
    this.quad.material = this.compMat
    this.compMat.uniforms.tBase.value = readBuffer.texture
    this.compMat.uniforms.tBloom.value = this.up[0].texture
    this.compMat.uniforms.uStrength.value = this.strength / (1 + (LEVELS - 1) * (0.35 + this.radius * 0.6) * 0.18)
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer)
    this.quad.render(renderer)

    renderer.autoClear = autoClear
  }

  dispose() {
    this.down.forEach((r) => r.dispose())
    this.up.forEach((r) => r.dispose())
    this.downMat.dispose()
    this.upMat.dispose()
    this.compMat.dispose()
    this.quad.dispose()
  }
}
