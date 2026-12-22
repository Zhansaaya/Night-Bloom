import * as THREE from 'three'
import { NOISE } from '../shaders/common'
import type { SharedUniforms } from '../shaders/common'
import { mulberry32 } from './World'

export interface SkyOptions {
  moonDir: THREE.Vector3
  moonSize: number // angular radius, radians
  moonBright: number
  zenith: THREE.Color
  horizon: THREE.Color
  haze: THREE.Color
  nebula: number
  clouds: number
  stars: number
  starBright: number
  octaves: number
}

const CLOUDS = /* glsl */ `
uniform float uClouds;
uniform float uOct;
float cloudDensity(vec3 d, float t) {
  if (uClouds <= 0.0 || d.y <= 0.0) return 0.0;
  vec2 uv = d.xz / (d.y + 0.09) * 0.42 + vec2(t * 0.0035, t * 0.0012);
  float n = fbm2(uv * 1.15 + vec2(3.0, 7.0), int(uOct));
  float n2 = vnoise2(uv * 0.35 + vec2(t * 0.001, 0.0));
  float c = smoothstep(0.46, 0.78, n * 0.8 + n2 * 0.35);
  c *= smoothstep(0.02, 0.22, d.y);
  return c * uClouds;
}
`

const DOME_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const DOME_FRAG = /* glsl */ `
uniform vec3 uMoonDir;
uniform float uMoonSize;
uniform float uMoonBright;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uHaze;
uniform float uNebula;
uniform float uTime;
varying vec3 vDir;
${NOISE}
${CLOUDS}
void main() {
  vec3 d = normalize(vDir);
  float el = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(el, 0.0, 1.0), 0.42));

  // moon light scattering in the air
  float md = dot(d, uMoonDir);
  float ang = acos(clamp(md, -1.0, 1.0));
  vec3 glowCol = vec3(0.55, 0.65, 0.9);
  col += glowCol * (exp(-ang * ang * 30.0) * 0.06 + exp(-ang * 4.0) * 0.010) * uMoonBright;

  // faint nebulae along a galactic band
  if (uNebula > 0.0 && el > -0.05) {
    vec3 bandN = normalize(vec3(0.35, 0.55, 0.75));
    float band = exp(-pow(dot(d, bandN) / 0.3, 2.0));
    float n = fbm3(d * 2.4 + vec3(7.0), int(uOct));
    float n2 = fbm3(d * 5.1 + vec3(1.0, 3.0, 2.0), 3);
    float neb = smoothstep(0.38, 0.85, n) * band;
    vec3 nc = mix(vec3(0.018, 0.006, 0.03), vec3(0.003, 0.016, 0.028), n2);
    float dust = smoothstep(0.45, 0.7, n2) * band;
    col += (nc * neb * 1.4 + vec3(0.005, 0.006, 0.01) * band * (1.0 - dust * 0.8)) * uNebula * smoothstep(-0.02, 0.2, el);
  }

  // moon disc with soft surface details
  float pix = max(fwidth(ang), 1e-5) * 1.2;
  float disc = 1.0 - smoothstep(uMoonSize - pix, uMoonSize + pix, ang);
  if (disc > 0.0) {
    vec3 t1 = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
    vec3 t2 = cross(t1, uMoonDir);
    vec2 q = vec2(dot(d, t1), dot(d, t2)) / sin(uMoonSize);
    float r = length(q);
    float mu = sqrt(max(1.0 - r * r, 0.0));
    float maria = fbm3(vec3(q * 1.7, 2.0), 4);
    float crater = fbm3(vec3(q * 6.0, 9.0), 3);
    float tone = 0.72 + 0.28 * smoothstep(0.62, 0.38, maria) - 0.06 * smoothstep(0.5, 0.7, crater);
    vec3 mc = vec3(1.0, 0.96, 0.88) * tone * (0.5 + 0.5 * pow(mu, 0.6)) * uMoonBright * 0.95;
    col = mix(col, mc, disc);
  }

  // slow clouds, lit from the moon side
  float cd = cloudDensity(d, uTime);
  if (cd > 0.0) {
    float lit = pow(max(md, 0.0), 6.0);
    vec3 cc = mix(vec3(0.010, 0.013, 0.024), vec3(0.06, 0.07, 0.095), lit) * (0.8 + 0.4 * uMoonBright);
    cc += vec3(0.25, 0.28, 0.35) * exp(-ang * 5.0) * (1.0 - cd) * 0.25 * uMoonBright;
    col = mix(col, cc, cd * 0.92);
  }

  // dissolve into haze at the horizon and below it
  col = mix(col, uHaze, exp(-max(el, 0.0) * 16.0) * 0.85);
  col = mix(col, uHaze, smoothstep(0.02, -0.04, el));
  gl_FragColor = vec4(col, 1.0);
}
`

const STAR_VERT = /* glsl */ `
uniform vec3 uCamPos;
uniform float uTime;
uniform float uProjScale;
uniform float uStarBright;
attribute vec4 aStar; // magnitude, seed, tint, unused
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
${NOISE}
${CLOUDS}
void main() {
  vec3 d = normalize(position);
  vec3 wp = uCamPos + d * 1400.0;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  float mag = aStar.x;
  float tw = 0.9 + 0.1 * sin(uTime * (0.35 + aStar.y * 0.9) + aStar.y * 90.0);
  float ext = smoothstep(-0.01, 0.16, d.y);
  float cloud = cloudDensity(d, uTime);
  vec3 cool = vec3(0.72, 0.82, 1.0);
  vec3 warm = vec3(1.0, 0.86, 0.66);
  vColor = aStar.z < 0.5 ? mix(cool, vec3(1.0), aStar.z * 2.0) : mix(vec3(1.0), warm, aStar.z * 2.0 - 1.0);
  float scale = uProjScale / 900.0;
  float px = mix(1.4, 4.2, mag * mag) * scale;
  float a = mix(0.18, 2.6, mag * mag * mag) * tw * ext * (1.0 - cloud * 0.97) * uStarBright;
  float minPx = 1.5 * max(scale, 0.5);
  if (px < minPx) { a *= px * px / (minPx * minPx); px = minPx; }
  vAlpha = a;
  vSoft = 0.0;
  gl_PointSize = px;
  gl_Position = projectionMatrix * mv;
}
`

const STAR_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  float c = exp(-r2 * 7.0);
  gl_FragColor = vec4(vColor * c * vAlpha, 1.0);
}
`

const METEOR_VERT = /* glsl */ `
uniform vec3 uCamPos;
uniform vec3 uFrom;
uniform vec3 uTo;
uniform float uProgress;
uniform float uProjScale;
attribute float aK;
varying float vAlpha;
varying vec3 vColor;
varying float vSoft;
void main() {
  float head = uProgress;
  float p = clamp(head - aK * 0.22, 0.0, 1.0);
  vec3 d = normalize(mix(uFrom, uTo, p));
  vec3 wp = uCamPos + d * 1300.0;
  float env = smoothstep(0.0, 0.15, uProgress) * (1.0 - smoothstep(0.7, 1.0, uProgress));
  vAlpha = (1.0 - aK) * (1.0 - aK) * env * 1.8 * step(0.001, head - aK * 0.22);
  vColor = vec3(0.8, 0.88, 1.0);
  vSoft = 0.0;
  gl_PointSize = mix(3.0, 1.2, aK) * uProjScale / 900.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`

export class Sky {
  readonly group = new THREE.Group()
  readonly dome: THREE.Mesh
  readonly stars: THREE.Points
  private meteor?: THREE.Points
  private meteorU?: { uFrom: { value: THREE.Vector3 }; uTo: { value: THREE.Vector3 }; uProgress: { value: number } }
  private meteorT = -1
  private nextMeteor = 8
  private starCount: number
  private domeUniforms: Record<string, THREE.IUniform>
  /** uniforms of the stars (uStarBright, uClouds) for worlds that change the sky live */
  starUniforms: Record<string, THREE.IUniform> = {}

  constructor(shared: SharedUniforms, o: SkyOptions, withMeteors = false) {
    const cloudU = { uClouds: { value: o.clouds }, uOct: { value: o.octaves } }
    this.domeUniforms = {
      uTime: shared.uTime,
      uMoonDir: { value: o.moonDir.clone().normalize() },
      uMoonSize: { value: o.moonSize },
      uMoonBright: { value: o.moonBright },
      uZenith: { value: o.zenith },
      uHorizon: { value: o.horizon },
      uHaze: { value: o.haze },
      uNebula: { value: o.nebula },
      ...cloudU,
    }
    const domeMat = new THREE.ShaderMaterial({
      uniforms: this.domeUniforms,
      vertexShader: DOME_VERT,
      fragmentShader: DOME_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
    })
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 64, 32), domeMat)
    this.dome.renderOrder = -10
    this.dome.frustumCulled = false
    this.group.add(this.dome)

    // stars
    this.starCount = o.stars
    const rnd = mulberry32(777)
    const pos = new Float32Array(o.stars * 3)
    const st = new Float32Array(o.stars * 4)
    for (let i = 0; i < o.stars; i++) {
      // uniform direction on the upper hemisphere (slightly below the horizon too)
      const y = -0.03 + rnd() * 1.03
      const a = rnd() * Math.PI * 2
      const rr = Math.sqrt(Math.max(0, 1 - y * y))
      pos[i * 3] = Math.cos(a) * rr
      pos[i * 3 + 1] = y
      pos[i * 3 + 2] = Math.sin(a) * rr
      st[i * 4] = Math.pow(rnd(), 2.2)
      st[i * 4 + 1] = rnd()
      st[i * 4 + 2] = rnd()
      st[i * 4 + 3] = 0
    }
    const sg = new THREE.BufferGeometry()
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    sg.setAttribute('aStar', new THREE.BufferAttribute(st, 4))
    this.starUniforms = {
      uCamPos: shared.uCamPos,
      uTime: shared.uTime,
      uProjScale: shared.uProjScale,
      uStarBright: { value: o.starBright },
      ...cloudU,
    }
    const sm = new THREE.ShaderMaterial({
      uniforms: this.starUniforms,
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    })
    this.stars = new THREE.Points(sg, sm)
    this.stars.frustumCulled = false
    this.stars.renderOrder = -9
    this.group.add(this.stars)

    if (withMeteors) {
      const N = 40
      const k = new Float32Array(N)
      const p = new Float32Array(N * 3)
      for (let i = 0; i < N; i++) k[i] = i / (N - 1)
      const mg = new THREE.BufferGeometry()
      mg.setAttribute('position', new THREE.BufferAttribute(p, 3))
      mg.setAttribute('aK', new THREE.BufferAttribute(k, 1))
      this.meteorU = {
        uFrom: { value: new THREE.Vector3(0, 1, 0) },
        uTo: { value: new THREE.Vector3(0, 1, 0) },
        uProgress: { value: 0 },
      }
      const mm = new THREE.ShaderMaterial({
        uniforms: { uCamPos: shared.uCamPos, uProjScale: shared.uProjScale, ...this.meteorU },
        vertexShader: METEOR_VERT,
        fragmentShader: STAR_FRAG,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      })
      this.meteor = new THREE.Points(mg, mm)
      this.meteor.frustumCulled = false
      this.meteor.visible = false
      this.meteor.renderOrder = -8
      this.group.add(this.meteor)
    }
  }

  /** live sky uniforms: uMoonDir, uMoonSize, uMoonBright, uZenith, uHorizon, uHaze, uClouds */
  get uniforms(): Record<string, THREE.IUniform> {
    return this.domeUniforms
  }

  get moonDir(): THREE.Vector3 {
    return this.domeUniforms.uMoonDir.value as THREE.Vector3
  }

  setOctaves(o: number) {
    this.domeUniforms.uOct.value = o
  }

  setDensity(d: number) {
    this.stars.geometry.setDrawRange(0, Math.round(this.starCount * (0.35 + 0.65 * d)))
  }

  update(dt: number, camPos: THREE.Vector3) {
    this.dome.position.copy(camPos)
    if (this.meteor && this.meteorU) {
      if (this.meteorT < 0) {
        this.nextMeteor -= dt
        if (this.nextMeteor <= 0) {
          const a = Math.random() * Math.PI * 2
          const el = 0.35 + Math.random() * 0.45
          const from = new THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el))
          const b = a + (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.25)
          const el2 = el - 0.12 - Math.random() * 0.15
          const to = new THREE.Vector3(Math.cos(b) * Math.cos(el2), Math.sin(el2), Math.sin(b) * Math.cos(el2))
          this.meteorU.uFrom.value.copy(from)
          this.meteorU.uTo.value.copy(to)
          this.meteorT = 0
          this.meteor.visible = true
        }
      } else {
        this.meteorT += dt / 1.3
        this.meteorU.uProgress.value = this.meteorT
        if (this.meteorT >= 1.25) {
          this.meteorT = -1
          this.meteor.visible = false
          this.nextMeteor = 18 + Math.random() * 30
        }
      }
    }
  }
}
