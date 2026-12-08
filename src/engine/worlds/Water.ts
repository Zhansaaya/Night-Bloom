import * as THREE from 'three'
import { NOISE } from '../shaders/common'
import type { SharedUniforms } from '../shaders/common'

export interface WaterOptions {
  reflectivity: number // base reflectance when looking straight down
  distortion: number
  waveAmp: number
  glitter: number
  base: THREE.Color
  haze: THREE.Color
  fogStart: number
  fogEnd: number
  moonDir: THREE.Vector3
  moonColor: THREE.Color
  gustScale: number
}

const RIPPLES = 10

const WATER_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const WATER_FRAG = /* glsl */ `
uniform sampler2D tReflect;
uniform mat4 uTexMat;
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uMoonDir;
uniform vec3 uMoonColor;
uniform float uReflectivity;
uniform float uDistortion;
uniform float uWaveAmp;
uniform float uGlitter;
uniform float uGust;
uniform float uGustScale;
uniform vec3 uBase;
uniform vec3 uHaze;
uniform float uFogStart;
uniform float uFogEnd;
uniform vec4 uRipples[${RIPPLES}];
varying vec3 vWorld;
${NOISE}

float waveH(vec2 p, float t) {
  float h = 0.0;
  h += 0.030 * sin(dot(p, vec2(0.62, 0.35)) * 1.0 + t * 0.85);
  h += 0.022 * sin(dot(p, vec2(-0.30, 0.80)) * 1.7 + t * 1.2);
  h += 0.015 * sin(dot(p, vec2(0.90, -0.20)) * 2.9 + t * 1.65);
  h += 0.010 * sin(dot(p, vec2(-0.70, -0.60)) * 4.3 + t * 2.1);
  h += 0.030 * (vnoise2(p * 0.8 + t * vec2(0.10, 0.04)) - 0.5);
  h += 0.012 * (vnoise2(p * 2.7 - t * vec2(0.17, 0.09)) - 0.5);
  h += 0.005 * (vnoise2(p * 7.0 + t * vec2(0.05, 0.3)) - 0.5);
  return h;
}

void main() {
  vec3 toCam = uCamPos - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec2 p = vWorld.xz;

  // wider finite differences far away = built-in filtering, so distant water never sparkles noisily
  float e = 0.03 + dist * 0.01;
  float gust = 1.0 + uGust * uGustScale * smoothstep(0.5, 0.8, vnoise2(p * 0.013 + uTime * vec2(0.018, 0.007)));
  float amp = uWaveAmp * gust;
  vec2 g = vec2(waveH(p + vec2(e, 0.0), uTime) - waveH(p - vec2(e, 0.0), uTime),
                waveH(p + vec2(0.0, e), uTime) - waveH(p - vec2(0.0, e), uTime)) / (2.0 * e) * amp;

  // expanding soft rings
  for (int i = 0; i < ${RIPPLES}; i++) {
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (r.w <= 0.0 || age < 0.0 || age > 9.0) continue;
    vec2 dv = p - r.xy;
    float d = length(dv) + 1e-4;
    float R = 0.15 + age * 0.75;
    float x = d - R;
    float env = exp(-x * x * 2.2) * exp(-age * 0.42) * r.w * smoothstep(0.0, 0.25, age);
    float trail = exp(-max(-x, 0.0) * 0.8) * step(x, 0.0) * 0.5 + step(0.0, x);
    float dh = cos(x * 8.0) * 8.0 * 0.010 * env * trail;
    g += dv / d * dh;
  }

  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  float ndv = max(dot(n, V), 0.0);
  float fres = mix(uReflectivity, 1.0, pow(1.0 - ndv, 5.0));

  vec4 tc = uTexMat * vec4(vWorld, 1.0);
  vec2 uv = tc.xy / tc.w + n.xz * uDistortion / (1.0 + dist * 0.035);
  vec3 refl = texture2D(tReflect, clamp(uv, 0.001, 0.999)).rgb;

  // moonlight glitter path
  vec3 H = normalize(uMoonDir + V);
  float shin = mix(1400.0, 70.0, smoothstep(3.0, 260.0, dist));
  float spec = pow(max(dot(n, H), 0.0), shin) * (shin + 8.0) / 25.13;
  spec *= smoothstep(-0.02, 0.08, uMoonDir.y) * uGlitter;

  vec3 col = mix(uBase, refl, fres) + uMoonColor * spec * 0.05;
  float fog = smoothstep(uFogStart, uFogEnd, dist);
  col = mix(col, uHaze, fog);
  gl_FragColor = vec4(col, 1.0);
}
`

/**
 * Infinite water plane with a real planar reflection: the scene is rendered a second time
 * from a mirrored camera into a texture, which the water shader distorts with its waves.
 */
export class Water {
  readonly mesh: THREE.Mesh
  readonly rt: THREE.WebGLRenderTarget
  private mirrorCam = new THREE.PerspectiveCamera()
  private texMat = new THREE.Matrix4()
  private uniforms: Record<string, THREE.IUniform>
  private ripples: THREE.Vector4[] = []
  private rippleIdx = 0
  private scale = 0.5

  constructor(private shared: SharedUniforms, o: WaterOptions) {
    this.rt = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, depthBuffer: true })
    this.rt.texture.generateMipmaps = false
    for (let i = 0; i < RIPPLES; i++) this.ripples.push(new THREE.Vector4(0, 0, -100, 0))
    this.uniforms = {
      tReflect: { value: this.rt.texture },
      uTexMat: { value: this.texMat },
      uTime: shared.uTime,
      uCamPos: shared.uCamPos,
      uMoonDir: { value: o.moonDir.clone().normalize() },
      uMoonColor: { value: o.moonColor },
      uReflectivity: { value: o.reflectivity },
      uDistortion: { value: o.distortion },
      uWaveAmp: { value: o.waveAmp },
      uGlitter: { value: o.glitter },
      uGust: { value: 0 },
      uGustScale: { value: o.gustScale },
      uBase: { value: o.base },
      uHaze: { value: o.haze },
      uFogStart: { value: o.fogStart },
      uFogEnd: { value: o.fogEnd },
      uRipples: { value: this.ripples },
    }
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: WATER_VERT, fragmentShader: WATER_FRAG })
    const geo = new THREE.PlaneGeometry(2600, 2600, 1, 1)
    geo.rotateX(-Math.PI / 2)
    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 0
  }

  set gust(v: number) {
    this.uniforms.uGust.value = v
  }
  set waveAmp(v: number) {
    this.uniforms.uWaveAmp.value = v
  }

  addRipple(x: number, z: number, time: number, strength: number) {
    this.ripples[this.rippleIdx].set(x, z, time, strength)
    this.rippleIdx = (this.rippleIdx + 1) % RIPPLES
  }

  setScale(scale: number, w: number, h: number) {
    this.scale = scale
    this.rt.setSize(Math.max(64, Math.round(w * scale)), Math.max(64, Math.round(h * scale)))
  }

  get reflectionScale() {
    return this.scale
  }

  update(camPos: THREE.Vector3) {
    this.mesh.position.set(camPos.x, 0, camPos.z)
    this.mesh.updateMatrixWorld()
  }

  private plane = new THREE.Plane()
  private clip = new THREE.Vector4()
  private q = new THREE.Vector4()
  private normal = new THREE.Vector3(0, 1, 0)
  private v1 = new THREE.Vector3()
  private v2 = new THREE.Vector3()
  private rot = new THREE.Matrix4()

  /** Render the mirrored scene into the reflection texture. */
  renderReflection(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, projScale: number) {
    if (camera.position.y <= 0.01) return
    const mc = this.mirrorCam
    camera.updateMatrixWorld()
    this.rot.extractRotation(camera.matrixWorld)

    mc.position.set(camera.position.x, -camera.position.y, camera.position.z)
    const lookDir = this.v1.set(0, 0, -1).applyMatrix4(this.rot)
    const target = this.v2.copy(camera.position).add(lookDir)
    target.y = -target.y
    mc.up.set(0, 1, 0).applyMatrix4(this.rot).reflect(this.normal)
    mc.lookAt(target)
    mc.near = camera.near
    mc.far = camera.far
    mc.updateMatrixWorld()
    mc.projectionMatrix.copy(camera.projectionMatrix)
    mc.projectionMatrixInverse.copy(camera.projectionMatrixInverse)

    this.texMat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
    this.texMat.multiply(mc.projectionMatrix).multiply(mc.matrixWorldInverse)

    // oblique near plane = the water plane, so nothing under the water leaks into the reflection
    this.plane.setFromNormalAndCoplanarPoint(this.normal, new THREE.Vector3(0, 0, 0))
    this.plane.applyMatrix4(mc.matrixWorldInverse)
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant)
    const pm = mc.projectionMatrix.elements
    this.q.x = (Math.sign(this.clip.x) + pm[8]) / pm[0]
    this.q.y = (Math.sign(this.clip.y) + pm[9]) / pm[5]
    this.q.z = -1
    this.q.w = (1 + pm[10]) / pm[14]
    this.clip.multiplyScalar(2 / this.clip.dot(this.q))
    pm[2] = this.clip.x
    pm[6] = this.clip.y
    pm[10] = this.clip.z + 1
    pm[14] = this.clip.w

    const prevTarget = renderer.getRenderTarget()
    const prevProj = this.shared.uProjScale.value
    this.shared.uProjScale.value = projScale * this.scale
    this.mesh.visible = false
    renderer.setRenderTarget(this.rt)
    renderer.clear()
    renderer.render(scene, mc)
    renderer.setRenderTarget(prevTarget)
    this.mesh.visible = true
    this.shared.uProjScale.value = prevProj
  }

  dispose() {
    this.rt.dispose()
  }
}
