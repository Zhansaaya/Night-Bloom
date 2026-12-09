import * as THREE from 'three'
import { mulberry32 } from '../World'
import { COMMON, SPRITE_HEAD, SPRITE_TAIL, SPRITE_FRAG, instanced, type Inst } from './lib'
import { makeRetroBulb, makeFestoonBulb, makeFairyBulb } from './geometry'

/**
 * Endless strands of lights. Every strand is ONE continuous wire that runs through the whole
 * hall along X or Z, sagging between invisible hanging points, at its own height.
 * The pattern repeats seamlessly around the camera, so the strands never end.
 */

type C3 = [number, number, number]

export interface StrandKind {
  geo: () => THREE.BufferGeometry
  scale: number
  lines: number
  spacing: number
  scallops: number[] // distance between hanging points (divides the period)
  sag: [number, number] // sag as a share of the scallop length
  colors: C3[]
  body: number // brightness of the glass
  socket: C3
  wire: C3
  wireAlpha: number
  glowSize: number
  glowCore: number
  glowAlpha: number
  glowOffset: number // glow centre below the wire
  blink: number
}

export const STRAND_KINDS = {
  // old-fashioned coloured C9 bulbs
  retro: {
    geo: makeRetroBulb, scale: 1.2, lines: 30, spacing: 0.56, scallops: [7, 10, 14],
    sag: [0.06, 0.14], body: 1.3, socket: [0.02, 0.035, 0.02], wire: [0.05, 0.06, 0.045], wireAlpha: 0.8,
    colors: [[1.0, 0.68, 0.22], [1.0, 0.07, 0.04], [0.1, 0.28, 1.0], [0.08, 0.8, 0.22], [1.0, 0.33, 0.05]],
    glowSize: 0.24, glowCore: 1.2, glowAlpha: 1, glowOffset: -0.16, blink: 1,
  },
  // festoon: black sockets with clear round bulbs on a black cord
  festoon: {
    geo: makeFestoonBulb, scale: 1, lines: 26, spacing: 1.0, scallops: [7, 10, 14, 20],
    sag: [0.07, 0.15], body: 0.5, socket: [0.012, 0.012, 0.012], wire: [0.02, 0.02, 0.02], wireAlpha: 0.95,
    colors: [[1.0, 0.55, 0.22], [1.0, 0.6, 0.28], [1.0, 0.5, 0.2]],
    glowSize: 0.26, glowCore: 0.9, glowAlpha: 0.6, glowOffset: -0.135, blink: 0.6,
  },
  // warm fairy lights on a thin golden wire
  fairy: {
    geo: makeFairyBulb, scale: 1, lines: 34, spacing: 0.35, scallops: [10, 14, 20, 28],
    sag: [0.05, 0.12], body: 0.9, socket: [0.08, 0.06, 0.03], wire: [0.38, 0.27, 0.11], wireAlpha: 0.55,
    colors: [[1.0, 0.7, 0.36], [1.0, 0.64, 0.3], [1.0, 0.78, 0.48]],
    glowSize: 0.14, glowCore: 1.2, glowAlpha: 0.7, glowOffset: -0.042, blink: 0.4,
  },
} satisfies Record<string, StrandKind>

const PERIOD = new THREE.Vector3(140, 140, 140)

const STRAND = /* glsl */ `
uniform vec3 uSPeriod;
uniform float uBlink;
attribute vec3 aBase; // along-the-wire coordinate, height, lateral position
attribute vec4 aL;    // axis (0 = X, 1 = Z), sag, scallop length, strand seed
vec3 linePoint(float s) {
  float hang = -aL.y * abs(sin(3.14159265 * s / aL.z));
  return aL.x < 0.5 ? vec3(s, aBase.y + hang, aBase.z) : vec3(aBase.z, aBase.y + hang, s);
}
vec3 swayOf() { return vec3(0.04 * sin(uTime * 0.5 + aL.w * 30.0), 0.0, 0.04 * sin(uTime * 0.43 + aL.w * 17.0)); }
// strands that are about to wrap sideways are already invisible
float lateralFade(vec3 p) {
  vec3 d = p - uCamPos;
  float lat = aL.x < 0.5 ? length(d.yz) : length(d.xy);
  return 1.0 - smoothstep(50.0, 62.0, lat);
}
`

const BULB_FX = /* glsl */ `
attribute vec4 aS; // bulb seed, tilt x, tilt z, unused
attribute vec3 aCol;
vec3 bulbPos() { return wrapAround(linePoint(aBase.x), uCamPos, uSPeriod) + swayOf(); }
float strandFx(vec3 p) {
  float b = lightFx(aS.x, p, uBlink);
  // now and then a whole strand blinks together
  float slot = floor(uTime * 0.28 + aL.w * 9.0);
  float ph = fract(uTime * 0.28 + aL.w * 9.0);
  float on = step(0.94, hash11(aL.w * 571.0 + slot));
  b *= mix(1.0, 0.35 + 0.65 * smoothstep(-0.3, 0.3, sin(ph * 60.0)), on * smoothstep(0.0, 0.1, ph) * (1.0 - smoothstep(0.5, 0.6, ph)));
  return b;
}
`

const BULB_VERT = /* glsl */ `
${COMMON}
${STRAND}
${BULB_FX}
uniform float uScale;
attribute float aPart;
varying float vPart;
varying vec3 vCol;
varying float vInten;
varying float vFade;
varying float vSeed;
varying vec3 vN;
varying vec3 vW;
void main() {
  vec3 c = bulbPos();
  mat3 R = rotX(aS.y) * rotZ(aS.z);
  vec3 wp = c + R * (position * uScale);
  vN = R * normal;
  vW = wp;
  vPart = aPart;
  vCol = aCol;
  vSeed = aS.x;
  vInten = strandFx(c);
  vFade = (1.0 - smoothstep(40.0, 54.0, length(c - uCamPos))) * lateralFade(c);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  if (vFade <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`

const BULB_FRAG = /* glsl */ `
uniform vec3 uCamPos;
uniform float uGlow;
uniform vec3 uSocket;
uniform float uBody;
varying float vPart;
varying vec3 vCol;
varying float vInten;
varying float vFade;
varying float vSeed;
varying vec3 vN;
varying vec3 vW;
void main() {
  if (vFade < fract(vSeed * 11.7) * 0.9 + 0.05) discard;
  vec3 col;
  if (vPart > 3.5) {
    col = uSocket * (0.6 + 0.8 * vInten) + vCol * 0.02 * vInten;
  } else {
    float ndv = abs(dot(normalize(vN), normalize(uCamPos - vW)));
    col = vCol * (0.55 + 0.9 * ndv) * vInten * uBody + vec3(1.0, 0.88, 0.65) * pow(ndv, 6.0) * vInten * 0.35;
  }
  gl_FragColor = vec4(col * uGlow, 1.0);
}
`

const GLOW_VERT = /* glsl */ `
${SPRITE_HEAD}
${STRAND}
${BULB_FX}
uniform float uGlowSize;
uniform float uGlowAlpha;
uniform float uGlowOffset;
void main() {
  vec3 center = bulbPos() + vec3(0.0, uGlowOffset, 0.0);
  float d = length(center - uCamPos);
  float size = uGlowSize;
  float alpha = uGlowAlpha * strandFx(center) * (1.0 - smoothstep(50.0, 60.0, d)) * lateralFade(center)
    * mix(0.35, 1.5, smoothstep(4.0, 45.0, d)) * smoothstep(0.3, 1.5, d);
  vColor = aCol;
${SPRITE_TAIL}
`

const WIRE_VERT = /* glsl */ `
${COMMON}
${STRAND}
attribute float aS2; // along-the-wire coordinate of this vertex (aBase.x is the segment start)
varying float vAlpha;
void main() {
  vec3 a = wrapAround(linePoint(aBase.x), uCamPos, uSPeriod);
  vec3 wp = a + (linePoint(aS2) - linePoint(aBase.x)) + swayOf();
  float d = length(wp - uCamPos);
  vAlpha = (1.0 - smoothstep(10.0, 46.0, d)) * lateralFade(wp);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`
const WIRE_FRAG = /* glsl */ `
uniform vec3 uWire;
uniform float uWireAlpha;
varying float vAlpha;
void main() {
  if (vAlpha < 0.01) discard;
  gl_FragColor = vec4(uWire, vAlpha * uWireAlpha);
}
`

export class StrandFamily {
  readonly objects: THREE.Object3D[] = []
  private bulbs: THREE.InstancedBufferGeometry
  private glows: THREE.InstancedBufferGeometry
  private wires: THREE.BufferGeometry
  private lineEnds: number[] = []
  private wireEnds: number[] = []

  constructor(U: (extra?: Record<string, THREE.IUniform>) => Record<string, THREE.IUniform>, kind: StrandKind, seed: number) {
    const rnd = mulberry32(seed)
    const r = (a: number, b: number) => a + (b - a) * rnd()
    const attrs: Inst = { aBase: { size: 3, data: [] }, aL: { size: 4, data: [] }, aS: { size: 4, data: [] }, aCol: { size: 3, data: [] } }
    const wBase: number[] = []
    const wL: number[] = []
    const wS2: number[] = []
    const wPos: number[] = []
    const n = Math.round(PERIOD.x / kind.spacing)
    const spacing = PERIOD.x / n
    for (let l = 0; l < kind.lines; l++) {
      const axis = rnd() < 0.5 ? 0 : 1
      const y = (rnd() - 0.5) * PERIOD.y
      const lat = (rnd() - 0.5) * PERIOD.x
      const scallop = kind.scallops[Math.floor(rnd() * kind.scallops.length)]
      const sag = scallop * r(kind.sag[0], kind.sag[1])
      const ls = rnd()
      const off = rnd() * scallop
      const L = [axis, sag, scallop, ls]
      // two neighbouring colours alternate on coloured strands, warm strands vary slightly
      const c0 = Math.floor(rnd() * kind.colors.length)
      for (let i = 0; i < n; i++) {
        const s = (off + i * spacing) % PERIOD.x
        attrs.aBase.data.push(s, y, lat)
        attrs.aL.data.push(...L)
        attrs.aS.data.push(rnd(), r(-0.2, 0.2), r(-0.2, 0.2), 0)
        const ci = kind.colors.length > 3 ? (rnd() < 0.7 ? (c0 + i) % kind.colors.length : Math.floor(rnd() * kind.colors.length)) : Math.floor(rnd() * kind.colors.length)
        attrs.aCol.data.push(...kind.colors[ci])
      }
      this.lineEnds.push(attrs.aBase.data.length / 3)
      // the continuous wire, finer than the bulb spacing so the sag looks smooth
      const seg = Math.min(0.5, spacing)
      const ns = Math.round(PERIOD.x / seg)
      const sl = PERIOD.x / ns
      for (let i = 0; i < ns; i++) {
        const s0 = i * sl
        for (const s of [s0, s0 + sl]) {
          wBase.push(s0, y, lat)
          wL.push(...L)
          wS2.push(s)
          wPos.push(0, 0, 0)
        }
      }
      this.wireEnds.push(wPos.length / 3)
    }
    const count = attrs.aBase.data.length / 3

    const bulbU = U({ uSPeriod: { value: PERIOD }, uBlink: { value: kind.blink }, uScale: { value: kind.scale }, uSocket: { value: new THREE.Color(...kind.socket) }, uBody: { value: kind.body } })
    this.bulbs = instanced(kind.geo(), attrs, count)
    const mesh = new THREE.Mesh(this.bulbs, new THREE.ShaderMaterial({ uniforms: bulbU, vertexShader: BULB_VERT, fragmentShader: BULB_FRAG }))
    this.objects.push(mesh)

    this.glows = instanced(new THREE.PlaneGeometry(1, 1), attrs, count)
    const glow = new THREE.Mesh(
      this.glows,
      new THREE.ShaderMaterial({
        uniforms: U({
          uSPeriod: { value: PERIOD },
          uBlink: { value: kind.blink },
          uCore: { value: kind.glowCore },
          uGlowSize: { value: kind.glowSize },
          uGlowAlpha: { value: kind.glowAlpha },
          uGlowOffset: { value: kind.glowOffset },
        }),
        vertexShader: GLOW_VERT,
        fragmentShader: SPRITE_FRAG,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    )
    glow.renderOrder = 5
    this.objects.push(glow)

    this.wires = new THREE.BufferGeometry()
    this.wires.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3))
    this.wires.setAttribute('aBase', new THREE.Float32BufferAttribute(wBase, 3))
    this.wires.setAttribute('aL', new THREE.Float32BufferAttribute(wL, 4))
    this.wires.setAttribute('aS2', new THREE.Float32BufferAttribute(wS2, 1))
    const wire = new THREE.LineSegments(
      this.wires,
      new THREE.ShaderMaterial({
        uniforms: U({ uSPeriod: { value: PERIOD }, uWire: { value: new THREE.Color(...kind.wire) }, uWireAlpha: { value: kind.wireAlpha } }),
        vertexShader: WIRE_VERT,
        fragmentShader: WIRE_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    )
    this.objects.push(wire)
  }

  setDensity(d: number) {
    const k = Math.max(1, Math.round(this.lineEnds.length * (0.4 + 0.6 * d)))
    this.bulbs.instanceCount = this.lineEnds[k - 1]
    this.glows.instanceCount = this.lineEnds[k - 1]
    this.wires.setDrawRange(0, this.wireEnds[k - 1])
  }
}
