import * as THREE from 'three'
import { World, mulberry32, type WorldContext } from './World'
import { makeChandelier, makeLightCone } from './hall/geometry'
import { COMMON, PIVOT, SPRITE_HEAD, SPRITE_TAIL, SPRITE_FRAG, instanced, type Inst } from './hall/lib'
import { StrandFamily, STRAND_KINDS } from './hall/strands'
import { EdisonPendants } from './hall/edison'

/**
 * THE CHANDELIER HALL
 * An endless dark hall: swaying antique chandeliers with crystal drops, endless strands of lights
 * on continuous wires at many levels (coloured retro bulbs, festoon bulbs, warm fairy lights),
 * vintage Edison pendants with glowing filaments, soft cones of light and floating dust.
 * From time to time an invisible presence passes by and the lights near it falter.
 * "Light writing": type a word and it is written in the air with glowing dust
 * while every light in the hall spells it in Morse code.
 */

// periods of the endless repetition; every glow fades out well before its object wraps around
const CH_PERIOD = new THREE.Vector3(160, 160, 160)

// ---------------- chandeliers ----------------
const CH_VERT = /* glsl */ `
${COMMON}
${PIVOT}
uniform float uLightY;
attribute float aPart;
varying float vPart;
varying vec3 vN;
varying vec3 vW;
varying vec3 vLight;
varying float vInten;
varying float vFade;
varying float vSeed;
void main() {
  mat3 S = swayRot();
  mat3 Y = rotY(aP.w * uTime + aP.z * 3.0);
  vec3 piv = pivotW();
  vec3 local = vec3(0.0, -aP.x, 0.0) + Y * (position * aP.y);
  vec3 wp = piv + S * local;
  vLight = piv + S * vec3(0.0, -aP.x + uLightY * aP.y, 0.0);
  vN = S * (Y * normal);
  vW = wp;
  vPart = aPart;
  vSeed = aQ.w;
  vInten = lightFx(aQ.w, vLight, 0.6);
  vFade = fadeOf(length(vLight - uCamPos), 56.0, 72.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  if (vFade <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`

const CH_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform float uGlow;
varying float vPart;
varying vec3 vN;
varying vec3 vW;
varying vec3 vLight;
varying float vInten;
varying float vFade;
varying float vSeed;
void main() {
  // far chandeliers appear whole, each at its own distance, while their glow fades in
  if (vFade < fract(vSeed * 7.13) * 0.9 + 0.05) discard;
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 V = normalize(uCamPos - vW);
  vec3 L = vLight - vW;
  float d = length(L);
  L /= max(d, 1e-4);
  float fall = 1.0 / (1.0 + d * d * 0.9);
  float I = vInten * uGlow;
  vec3 warm = vec3(1.0, 0.68, 0.36);
  vec3 col;
  if (vPart < 0.5) {
    // old brass, lit by its own candles
    float diff = max(dot(n, L), 0.0) * 0.7 + 0.12;
    float spec = pow(max(dot(reflect(-L, n), V), 0.0), 36.0);
    vec3 brass = vec3(0.5, 0.33, 0.13);
    col = brass * warm * diff * fall * I * 1.6 + warm * spec * fall * I * 0.9 + brass * 0.012;
  } else if (vPart < 1.5) {
    // crystal drops: sharp sparkles and a hint of rainbow
    float sp = pow(max(dot(reflect(-V, n), L), 0.0), 50.0);
    float tw = 0.7 + 0.3 * sin(uTime * 3.0 + vW.x * 40.0 + vW.y * 30.0);
    vec3 rainbow = 0.5 + 0.5 * cos(6.2832 * (dot(n, V) * 1.5 + vec3(0.0, 0.33, 0.67)));
    col = (warm * 0.18 + mix(vec3(1.0), rainbow, 0.45) * sp * 3.0 * tw) * fall * I + vec3(0.02, 0.018, 0.015);
  } else if (vPart < 2.5) {
    // wax candle sleeves glowing near the flame
    col = vec3(0.95, 0.88, 0.72) * (0.15 + 0.55 * fall) * I;
  } else {
    // flame-shaped bulbs
    col = vec3(1.0, 0.62, 0.28) * 2.6 * I;
  }
  gl_FragColor = vec4(col, 1.0);
}
`

const CHAIN_VERT = /* glsl */ `
${COMMON}
${PIVOT}
uniform float uTop;
varying float vAlpha;
void main() {
  vec3 piv = pivotW();
  vec3 wp = position.x < 0.5 ? piv + swayRot() * vec3(0.0, -aP.x + uTop * aP.y, 0.0) : piv + vec3(0.0, 4.0, 0.0);
  float d = length(piv - uCamPos);
  vAlpha = fadeOf(d, 30.0, 60.0) * (position.x < 0.5 ? 1.0 : 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`
const CHAIN_FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  if (vAlpha < 0.01) discard;
  gl_FragColor = vec4(vec3(0.12, 0.08, 0.04), vAlpha * 0.55);
}
`

// soft cone of light under each chandelier
const CONE_VERT = /* glsl */ `
${COMMON}
${PIVOT}
uniform float uLightY;
varying float vAlpha;
varying vec3 vN;
varying vec3 vW;
varying float vV;
void main() {
  mat3 S = swayRot();
  vec3 piv = pivotW();
  vec3 base = vec3(0.0, -aP.x + uLightY * aP.y, 0.0);
  vec3 wp = piv + S * (base + position * aP.y);
  vec3 center = piv + S * base;
  vN = S * normal;
  vW = wp;
  vV = clamp(-position.y / 7.0, 0.0, 1.0);
  vAlpha = lightFx(aQ.w, center, 0.6) * fadeOf(length(center - uCamPos), 50.0, 70.0) * uGlow;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`
const CONE_FRAG = /* glsl */ `
uniform vec3 uCamPos;
varying float vAlpha;
varying vec3 vN;
varying vec3 vW;
varying float vV;
void main() {
  vec3 toCam = uCamPos - vW;
  float lc = length(toCam);
  float ln = length(vN);
  if (lc < 1e-4 || ln < 1e-4) discard;
  float edge = pow(clamp(abs(dot(vN / ln, toCam / lc)), 0.0, 1.0), 1.6);
  float v = clamp(vV, 0.0, 1.0);
  float a = edge * pow(1.0 - v, 1.6) * smoothstep(0.0, 0.08, v) * vAlpha * 0.05;
  a = clamp(a, 0.0, 0.2);
  if (!(a == a)) a = 0.0;
  gl_FragColor = vec4(vec3(1.0, 0.7, 0.42) * a, 1.0);
}
`

// ---------------- glow sprites ----------------
const CANDLE_GLOW_VERT = /* glsl */ `
${SPRITE_HEAD}
${PIVOT}
attribute vec3 aLocal;
void main() {
  mat3 S = swayRot();
  mat3 Y = rotY(aP.w * uTime + aP.z * 3.0);
  vec3 piv = pivotW();
  vec3 center = piv + S * (vec3(0.0, -aP.x, 0.0) + Y * (aLocal * aP.y));
  float size = 0.22 * aP.y;
  float d = length(center - uCamPos);
  float alpha = lightFx(aQ.w, center, 0.6) * (0.55 + 0.1 * sin(uTime * 9.0 + aLocal.x * 30.0)) * fadeOf(d, 60.0, 76.0);
  alpha *= mix(1.0, 2.0, smoothstep(20.0, 60.0, d)) * smoothstep(0.4, 2.0, d);
  vColor = vec3(1.0, 0.6, 0.27);
${SPRITE_TAIL}
`

const CH_HALO_VERT = /* glsl */ `
${SPRITE_HEAD}
${PIVOT}
uniform float uLightY;
uniform float uRadius;
void main() {
  vec3 center = pivotW() + swayRot() * vec3(0.0, -aP.x + uLightY * aP.y, 0.0);
  float size = uRadius * aP.y * 2.2;
  float d = length(center - uCamPos);
  float alpha = 0.14 * lightFx(aQ.w, center, 0.6) * fadeOf(d, 62.0, 78.0) * smoothstep(2.0, 7.0, d);
  vColor = vec3(1.0, 0.58, 0.28);
${SPRITE_TAIL}
`

// ---------------- dust and distant lights ----------------
const DUST_VERT = /* glsl */ `
${SPRITE_HEAD}
attribute vec4 aD;
void main() {
  vec3 p = position + vec3(sin(uTime * 0.05 + aD.x * 30.0) * 1.2, sin(uTime * 0.035 + aD.y * 30.0) * 0.8 + uTime * 0.02 * (aD.z - 0.5), cos(uTime * 0.045 + aD.z * 30.0) * 1.2);
  vec3 center = wrapAround(p, uCamPos, vec3(30.0));
  float d = length(center - uCamPos);
  float size = 0.018;
  float alpha = smoothstep(0.4, 1.5, d) * (1.0 - smoothstep(9.0, 14.5, d)) * 0.55 * (0.5 + 0.5 * sin(uTime * 0.6 + aD.w * 40.0));
  vColor = vec3(1.0, 0.82, 0.6);
${SPRITE_TAIL}
`
const FAR_VERT = /* glsl */ `
${SPRITE_HEAD}
attribute vec4 aD;
attribute vec3 aCol;
void main() {
  vec3 center = wrapAround(position, uCamPos, vec3(700.0, 400.0, 700.0));
  float d = length(center - uCamPos);
  float size = 1.4;
  float alpha = smoothstep(90.0, 140.0, d) * (1.0 - smoothstep(260.0, 340.0, d)) * (0.55 + 0.45 * sin(uTime * (0.2 + aD.x * 0.4) + aD.y * 40.0)) * 1.6;
  vColor = aCol;
${SPRITE_TAIL}
`

// ---------------- light writing ----------------
const TEXT_VERT = /* glsl */ `
${SPRITE_HEAD}
uniform float uT0;
attribute vec3 aStart;
attribute vec3 aSeed;
void main() {
  float age = uTime - uT0;
  float k = clamp((age - aSeed.x * 0.7) / 2.2, 0.0, 1.0);
  k = k * k * (3.0 - 2.0 * k);
  vec3 center = mix(aStart, position, k);
  float outT = max(age - 9.0 - aSeed.y * 1.5, 0.0);
  center += vec3(sin(aSeed.z * 30.0 + age * 0.7) * 0.35, 0.45, cos(aSeed.x * 20.0 + age * 0.6) * 0.35) * outT;
  center += vec3(sin(uTime * 2.0 + aSeed.z * 50.0), cos(uTime * 1.7 + aSeed.x * 40.0), 0.0) * 0.006;
  float size = 0.03;
  float tw = 0.75 + 0.25 * sin(uTime * 3.0 + aSeed.y * 60.0);
  float alpha = smoothstep(0.0, 1.0, age) * (1.0 - smoothstep(0.0, 3.5, outT)) * tw * (0.8 + 0.7 * uMorse * uMorseActive);
  vColor = mix(vec3(1.0, 0.75, 0.42), vec3(1.0, 0.95, 0.85), aSeed.z);
${SPRITE_TAIL}
`

const MORSE: Record<string, string> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
  N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-', '5': '.....', '6': '-....', '7': '--...', '8': '---..', '9': '----.',
  // Cyrillic (Russian Morse)
  А: '.-', Б: '-...', В: '.--', Г: '--.', Д: '-..', Е: '.', Ё: '.', Ж: '...-', З: '--..', И: '..', Й: '.---', К: '-.-', Л: '.-..', М: '--',
  Н: '-.', О: '---', П: '.--.', Р: '.-.', С: '...', Т: '-', У: '..-', Ф: '..-.', Х: '....', Ц: '-.-.', Ч: '---.', Ш: '----', Щ: '--.-',
  Ъ: '--.--', Ы: '-.--', Ь: '-..-', Э: '..-..', Ю: '..--', Я: '.-.-',
}

export class HallWorld extends World {
  readonly id = 'hall' as const
  bloom = { strength: 1.1, radius: 0.7, threshold: 0.3 }
  start = {
    pos: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    pitch: 0.05,
    introOffset: new THREE.Vector3(0, -4, 26),
  }
  bounds = { minY: -Infinity, maxY: Infinity }
  autopilot = { speed: 1.4, climb: 0, altitude: { base: 0, amp: 2.5, period: 90 }, wander: 0.6, pitch: 0.06 }
  moveSpeed = 4

  private fx = {
    uEvent: { value: new THREE.Vector4(0, -9999, 0, 0) },
    uEventR: { value: 14 },
    uMorse: { value: 0 },
    uMorseActive: { value: 0 },
    uMains: { value: 1 },
  }
  private scaled: { geo: THREE.InstancedBufferGeometry | THREE.BufferGeometry; count: number; min: number; instanced: boolean }[] = []
  private strands: StrandFamily[] = []
  private nextEvent = 18
  private event: { t: number; dur: number; from: THREE.Vector3; dir: THREE.Vector3 } | null = null
  private morse: { t0: number; on: [number, number][]; end: number } | null = null
  private morseOn = false
  private text: THREE.Points | null = null
  private textT0 = 0
  private time = 0

  constructor(ctx: WorldContext) {
    super(ctx)
    const rnd = mulberry32(1987)
    const r = (a: number, b: number) => a + (b - a) * rnd()
    const U = (extra: Record<string, THREE.IUniform> = {}) => ({ ...this.shared, ...this.fx, ...extra })

    // ---------------- chandeliers ----------------
    const models = ([0, 1, 2] as const).map((k) => makeChandelier(k))
    const per: Inst[] = models.map(() => ({ aPivot: { size: 3, data: [] }, aP: { size: 4, data: [] }, aQ: { size: 4, data: [] } }))
    const CH = 170
    for (let i = 0; i < CH; i++) {
      const k = rnd() < 0.4 ? 0 : rnd() < 0.6 ? 1 : 2
      const piv = [(rnd() - 0.5) * CH_PERIOD.x, (rnd() - 0.5) * CH_PERIOD.y, (rnd() - 0.5) * CH_PERIOD.z]
      if (Math.hypot(piv[0], piv[2]) < 4 && Math.abs(piv[1]) < 12) continue
      per[k].aPivot.data.push(...piv)
      per[k].aP.data.push(r(2.5, 9), r(0.9, 1.5), rnd() * 6.28, rnd() < 0.25 ? r(-0.05, 0.05) : 0)
      per[k].aQ.data.push(r(0.012, 0.035), r(0.3, 0.55), rnd(), rnd())
    }
    const line = new THREE.BufferGeometry()
    line.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3))
    const quad = new THREE.PlaneGeometry(1, 1)
    const cone = makeLightCone()
    models.forEach((m, k) => {
      const n = per[k].aP.data.length / 4
      if (!n) return
      const pu = { uPeriod: { value: CH_PERIOD }, uLightY: { value: m.lightY }, uTop: { value: m.top }, uRadius: { value: m.radius } }
      const mesh = new THREE.Mesh(instanced(m.geo, per[k], n), new THREE.ShaderMaterial({ uniforms: U(pu), vertexShader: CH_VERT, fragmentShader: CH_FRAG, side: THREE.DoubleSide }))
      this.add(mesh)
      const chain = new THREE.LineSegments(instanced(line, per[k], n), new THREE.ShaderMaterial({ uniforms: U(pu), vertexShader: CHAIN_VERT, fragmentShader: CHAIN_FRAG, transparent: true, depthWrite: false }))
      this.add(chain)
      const coneMesh = new THREE.Mesh(
        instanced(cone, per[k], n),
        new THREE.ShaderMaterial({ uniforms: U(pu), vertexShader: CONE_VERT, fragmentShader: CONE_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      )
      coneMesh.renderOrder = 4
      this.add(coneMesh)
      // one glow per candle
      const cAttr: Inst = { aPivot: { size: 3, data: [] }, aP: { size: 4, data: [] }, aQ: { size: 4, data: [] }, aLocal: { size: 3, data: [] } }
      for (let i = 0; i < n; i++) {
        for (const c of m.candles) {
          cAttr.aPivot.data.push(...per[k].aPivot.data.slice(i * 3, i * 3 + 3))
          cAttr.aP.data.push(...per[k].aP.data.slice(i * 4, i * 4 + 4))
          cAttr.aQ.data.push(...per[k].aQ.data.slice(i * 4, i * 4 + 4))
          cAttr.aLocal.data.push(c.x, c.y, c.z)
        }
      }
      this.sprite(instanced(quad, cAttr, n * m.candles.length), CANDLE_GLOW_VERT, U({ ...pu, uCore: { value: 1.3 } }), true)
      this.sprite(instanced(quad, per[k], n), CH_HALO_VERT, U({ ...pu, uCore: { value: 0 } }), false)
    })

    // ---------------- endless strands of lights on continuous wires ----------------
    ;(['retro', 'festoon', 'fairy'] as const).forEach((k, i) => {
      const f = new StrandFamily(U, STRAND_KINDS[k], 3100 + i * 17)
      f.objects.forEach((o) => this.add(o))
      this.strands.push(f)
    })

    // ---------------- vintage Edison pendants ----------------
    new EdisonPendants(U, 170, 777).objects.forEach((o) => this.add(o))

    // ---------------- dust ----------------
    const DN = 1600
    const dpos: number[] = []
    const dd: number[] = []
    for (let i = 0; i < DN; i++) {
      dpos.push(r(-15, 15), r(-15, 15), r(-15, 15))
      dd.push(rnd(), rnd(), rnd(), rnd())
    }
    const dust = instanced(quad, { aD: { size: 4, data: dd } }, DN)
    dust.setAttribute('aDustPos', new THREE.InstancedBufferAttribute(new Float32Array(dpos), 3))
    this.sprite(dust, DUST_VERT.replace('vec3 p = position +', 'vec3 p = aDustPos +').replace('attribute vec4 aD;', 'attribute vec4 aD;\nattribute vec3 aDustPos;'), U({ uCore: { value: 0.6 } }), false)
    this.scaled.push({ geo: dust, count: DN, min: 0.3, instanced: true })

    // ---------------- distant warm lights ----------------
    const FN = 700
    const fpos: number[] = []
    const fd: number[] = []
    const fc: number[] = []
    const farCols: [number, number, number][] = [[1.0, 0.6, 0.25], [1.0, 0.45, 0.15], [1.0, 0.75, 0.4], [0.9, 0.2, 0.12], [0.25, 0.4, 1.0], [0.2, 0.75, 0.3]]
    for (let i = 0; i < FN; i++) {
      fpos.push(r(-350, 350), r(-200, 200), r(-350, 350))
      fd.push(rnd(), rnd(), 0, 0)
      fc.push(...farCols[rnd() < 0.75 ? Math.floor(rnd() * 3) : 3 + Math.floor(rnd() * 3)])
    }
    const far = instanced(quad, { aD: { size: 4, data: fd }, aCol: { size: 3, data: fc } }, FN)
    far.setAttribute('aFarPos', new THREE.InstancedBufferAttribute(new Float32Array(fpos), 3))
    this.sprite(far, FAR_VERT.replace('wrapAround(position,', 'wrapAround(aFarPos,').replace('attribute vec4 aD;', 'attribute vec4 aD;\nattribute vec3 aFarPos;'), U({ uCore: { value: 1.0 } }), false)
    this.scaled.push({ geo: far, count: FN, min: 0.4, instanced: true })

    // test hook: the chandelier closest to the start
    let best = Infinity
    for (const k of [0, 1, 2]) {
      const pv = per[k].aPivot.data
      for (let i = 0; i < pv.length / 3; i++) {
        const y = pv[i * 3 + 1] - per[k].aP.data[i * 4]
        const d = Math.hypot(pv[i * 3], y, pv[i * 3 + 2])
        if (d < best) {
          best = d
          ;(window as unknown as { __dreamsChandelier?: number[] }).__dreamsChandelier = [pv[i * 3], y, pv[i * 3 + 2]]
        }
      }
    }

    this.setDensity(ctx.density)
  }

  private add(o: THREE.Object3D) {
    o.frustumCulled = false
    this.scene.add(o)
  }

  private sprite(geo: THREE.InstancedBufferGeometry, vert: string, uniforms: Record<string, THREE.IUniform>, depthTest: boolean) {
    const m = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: vert,
        fragmentShader: SPRITE_FRAG,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        depthTest,
      }),
    )
    m.renderOrder = 5
    this.add(m)
    return m
  }

  setDensity(d: number) {
    for (const f of this.strands) f.setDensity(d)
    for (const s of this.scaled) {
      const n = Math.max(1, Math.round(s.count * (s.min + (1 - s.min) * d)))
      if (s.instanced) (s.geo as THREE.InstancedBufferGeometry).instanceCount = n
    }
  }

  /** Light writing: the word appears in glowing dust and every light spells it in Morse code. */
  writeMessage(raw: string, camera: THREE.PerspectiveCamera) {
    const text = raw.trim().slice(0, 24)
    if (!text) return

    // 1) letters of dust: draw the word on a small canvas and turn lit pixels into particles
    const fontPx = 120
    const c = document.createElement('canvas')
    const g = c.getContext('2d')
    if (g) {
      const font = `600 ${fontPx}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`
      g.font = font
      const w = Math.ceil(g.measureText(text).width) + 40
      c.width = w
      c.height = 170
      g.font = font
      g.fillStyle = '#fff'
      g.textBaseline = 'middle'
      g.fillText(text, 20, 85)
      const img = g.getImageData(0, 0, c.width, c.height).data
      const pts: [number, number][] = []
      for (let y = 0; y < c.height; y += 3) for (let x = 0; x < c.width; x += 3) if (img[(y * c.width + x) * 4 + 3] > 128) pts.push([x, y])
      const rnd = Math.random
      while (pts.length > 4200) pts.splice(Math.floor(rnd() * pts.length), 1)
      const s = 0.95 / fontPx
      const fwd = new THREE.Vector3()
      camera.getWorldDirection(fwd)
      const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize()
      const up = new THREE.Vector3().crossVectors(right, fwd).normalize()
      const origin = camera.position.clone().addScaledVector(fwd, 6.5)
      const pos = new Float32Array(pts.length * 3)
      const start = new Float32Array(pts.length * 3)
      const seed = new Float32Array(pts.length * 3)
      pts.forEach(([x, y], i) => {
        const t = origin.clone().addScaledVector(right, (x - c.width / 2) * s).addScaledVector(up, (c.height / 2 - y) * s)
        pos.set([t.x, t.y, t.z], i * 3)
        const rv = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(2 + rnd() * 4)
        start.set([t.x + rv.x, t.y + rv.y, t.z + rv.z], i * 3)
        seed.set([rnd(), rnd(), rnd()], i * 3)
      })
      if (this.text) {
        this.text.geometry.dispose()
        ;(this.text.material as THREE.Material).dispose()
        this.scene.remove(this.text)
      }
      const quad = new THREE.PlaneGeometry(1, 1)
      const tg = new THREE.InstancedBufferGeometry()
      tg.index = quad.index
      tg.setAttribute('position', quad.getAttribute('position'))
      tg.setAttribute('aTarget', new THREE.InstancedBufferAttribute(pos, 3))
      tg.setAttribute('aStart', new THREE.InstancedBufferAttribute(start, 3))
      tg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 3))
      tg.instanceCount = pts.length
      this.textT0 = this.time
      const vert = TEXT_VERT.replace('vec3 center = mix(aStart, position, k);', 'vec3 center = mix(aStart, aTarget, k);').replace('attribute vec3 aStart;', 'attribute vec3 aStart;\nattribute vec3 aTarget;')
      const mesh = new THREE.Mesh(
        tg,
        new THREE.ShaderMaterial({
          uniforms: { ...this.shared, ...this.fx, uT0: { value: this.textT0 }, uCore: { value: 1.2 } },
          vertexShader: vert,
          fragmentShader: SPRITE_FRAG,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false,
          depthTest: false,
        }),
      )
      mesh.frustumCulled = false
      mesh.renderOrder = 9
      this.scene.add(mesh)
      this.text = mesh as unknown as THREE.Points
    }

    // 2) Morse code schedule (unit = 0.17 s)
    const u = 0.17
    let t = 1.0
    const on: [number, number][] = []
    for (const ch of text.toUpperCase()) {
      if (ch === ' ') {
        t += 4 * u
        continue
      }
      const code = MORSE[ch]
      if (!code) continue
      for (const sym of code) {
        const len = sym === '.' ? u : 3 * u
        on.push([t, t + len])
        t += len + u
      }
      t += 2 * u
    }
    this.morse = { t0: this.time, on, end: t + 0.6 }
  }

  update(dt: number, time: number, camera: THREE.PerspectiveCamera) {
    super.update(dt, time, camera)
    this.time = time
    // the mains hum: a barely visible electrical fluctuation of all lights
    this.fx.uMains.value = 0.96 + 0.03 * Math.sin(time * 7.1) * Math.sin(time * 2.3) + 0.01 * Math.sin(time * 31.0)

    // the presence passing by
    if (!this.event) {
      this.nextEvent -= dt
      if (this.nextEvent <= 0) {
        const fwd = new THREE.Vector3()
        camera.getWorldDirection(fwd)
        const side = new THREE.Vector3(fwd.z, 0, -fwd.x).normalize()
        const from = camera.position.clone().addScaledVector(fwd, 10 + Math.random() * 12).addScaledVector(side, (Math.random() < 0.5 ? -1 : 1) * 18)
        const dir = side.clone().multiplyScalar(from.clone().sub(camera.position).dot(side) > 0 ? -1 : 1)
        this.event = { t: 0, dur: 9, from, dir }
        this.ctx.onSignal?.('presence')
      }
    } else {
      const e = this.event
      e.t += dt
      const k = e.t / e.dur
      const p = e.from.clone().addScaledVector(e.dir, e.t * 4)
      this.fx.uEvent.value.set(p.x, p.y, p.z, Math.sin(Math.min(1, k) * Math.PI))
      if (k >= 1) {
        this.event = null
        this.fx.uEvent.value.w = 0
        this.nextEvent = 25 + Math.random() * 25
      }
    }

    // Morse code light writing
    let target = 0
    if (this.morse) {
      const m = this.morse
      const t = time - m.t0
      const isOn = m.on.some(([a, b]) => t >= a && t < b)
      target = isOn ? 1 : 0
      if (isOn !== this.morseOn) {
        this.morseOn = isOn
        this.ctx.onSignal?.(isOn ? 'morse-on' : 'morse-off')
      }
      this.fx.uMorseActive.value += ((t < m.end ? 1 : 0) - this.fx.uMorseActive.value) * (1 - Math.exp(-dt * 4))
      if (t >= m.end + 2) this.morse = null
    } else {
      this.fx.uMorseActive.value += (0 - this.fx.uMorseActive.value) * (1 - Math.exp(-dt * 4))
    }
    this.fx.uMorse.value += (target - this.fx.uMorse.value) * (1 - Math.exp(-dt * 30))

    if (this.text && time - this.textT0 > 16) {
      this.text.geometry.dispose()
      ;(this.text.material as THREE.Material).dispose()
      this.scene.remove(this.text)
      this.text = null
    }
  }
}
