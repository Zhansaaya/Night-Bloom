import * as THREE from 'three'
import { World, mulberry32, type WorldContext } from './World'
import { WRAP } from '../shaders/common'

/**
 * INFINITE NEON
 * Hundreds of long garlands in parallel rows, symmetric around a central corridor,
 * running towards one vanishing point. Every LED is one GPU instance (a camera-facing quad),
 * so tens of thousands of lights cost a single draw call.
 * The rows repeat around the camera in every direction, so the space never ends.
 */

const LEN = 600 // garland period along Z (the pattern repeats seamlessly)
const PXY = 150 // period of the row grid across X/Y
const SPACING = 1.0

// neon palette in hue order (so neighbouring colours always look harmonious)
const PALETTE: [number, number, number][] = [
  [0.55, 0.08, 1.0], // neon purple
  [1.0, 0.12, 0.55], // bright pink
  [1.0, 0.05, 0.05], // red
  [1.0, 0.36, 0.04], // orange
  [1.0, 0.72, 0.1], // golden yellow
  [0.05, 1.0, 0.35], // emerald
  [0.04, 0.88, 0.85], // turquoise
  [0.1, 0.32, 1.0], // electric blue
]

const COMMON = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
${WRAP}
vec3 neonWorld(vec3 base) {
  vec3 p;
  p.xy = wrapAround2(base.xy, uCamPos.xy, ${PXY.toFixed(1)});
  p.z = uCamPos.z + mod(base.z - uCamPos.z + ${(LEN / 2).toFixed(1)}, ${LEN.toFixed(1)}) - ${(LEN / 2).toFixed(1)};
  return p;
}
// fade the rows that are about to wrap sideways, so nothing ever pops in or out
float lateralFade(vec3 p) {
  vec2 d = abs(p.xy - uCamPos.xy);
  return 1.0 - smoothstep(${(PXY * 0.38).toFixed(1)}, ${(PXY * 0.48).toFixed(1)}, max(d.x, d.y));
}
`

const LED_VERT = /* glsl */ `
${COMMON}
uniform float uProjScale;
uniform float uPixelRatio;
uniform float uGlow;
attribute vec3 aBase;   // x, y, z along the garland
attribute vec3 aColor;
attribute vec4 aData;   // bulb seed, garland seed, wave direction (+1/-1), wave amount
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main() {
  vec3 wp = neonWorld(aBase);
  // the garland sways very slightly
  wp.x += 0.05 * sin(uTime * 0.5 + aBase.x * 3.0 + aBase.y * 1.7 + aBase.z * 0.05);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  float dist = length(wp - uCamPos);

  // independent smooth twinkle of every LED
  float tw = 0.5 + 0.5 * sin(uTime * (0.45 + aData.x * 1.1) + aData.x * 60.0);
  tw = tw * tw * (3.0 - 2.0 * tw);
  // running light waves; each garland has its own speed and direction
  float wave = 0.5 + 0.5 * sin(aBase.z * (0.22 + 0.15 * aData.y) * aData.z - uTime * (1.1 + aData.y * 1.4) + aData.y * 30.0);
  wave = pow(wave, 3.0);
  float b = mix(tw, wave, aData.w);
  // never fully dark: LEDs breathe between 35% and 100%
  float inten = 0.35 + 0.65 * b;

  float fade = (1.0 - smoothstep(170.0, 290.0, dist)) * lateralFade(wp);
  float atten = mix(1.0, 0.55, smoothstep(10.0, 280.0, dist));

  float size = 0.34;
  float px = size * uProjScale / max(-mv.z, 0.05);
  float bokeh = 1.0 - smoothstep(0.8, 5.0, -mv.z);
  float grow = 1.0 + bokeh * 1.6;
  float a = fade * atten * inten * uGlow / mix(1.0, grow * grow, 0.75);
  float minPx = 1.7 * uPixelRatio;
  float s = size * grow;
  if (px < minPx) {
    a *= (px * px) / (minPx * minPx);
    s = minPx * max(-mv.z, 0.05) / uProjScale;
  }
  vUv = position.xy * 2.0;
  vColor = aColor;
  vAlpha = a;
  vSoft = bokeh;
  // camera-facing quad, a bit taller than wide (LEDs are slightly elongated)
  mv.xy += position.xy * vec2(1.0, 1.3) * s;
  gl_Position = projectionMatrix * mv;
  if (a < 0.002 || -mv.z < 0.05) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`

const LED_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main() {
  float r2 = dot(vUv, vUv);
  if (r2 > 1.0) discard;
  float core = exp(-r2 * mix(34.0, 4.0, vSoft));
  float halo = exp(-r2 * mix(5.5, 2.2, vSoft)) * 0.45;
  float edge = 1.0 - smoothstep(0.55, 1.0, r2);
  vec3 c = vColor * (core * 2.6 + halo) + vec3(1.0) * core * core * 0.8 * (1.0 - vSoft);
  gl_FragColor = vec4(c * vAlpha * edge, 1.0);
}
`

const WIRE_VERT = /* glsl */ `
${COMMON}
attribute vec3 aBase;
varying float vAlpha;
void main() {
  vec3 wp = neonWorld(aBase) + (position - aBase);
  wp.x += 0.05 * sin(uTime * 0.5 + aBase.x * 3.0 + aBase.y * 1.7 + aBase.z * 0.05);
  float dist = length(wp - uCamPos);
  vAlpha = (1.0 - smoothstep(4.0, 26.0, dist)) * lateralFade(wp);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`

const WIRE_FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  if (vAlpha < 0.01) discard;
  gl_FragColor = vec4(vec3(0.035, 0.035, 0.045), vAlpha * 0.8);
}
`

export class NeonWorld extends World {
  readonly id = 'neon' as const
  bloom = { strength: 1.7, radius: 0.7, threshold: 0.1 }
  start = {
    pos: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    pitch: 0,
    introOffset: new THREE.Vector3(0, 0, 40),
  }
  bounds = { minY: -Infinity, maxY: Infinity }
  autopilot = { speed: 3.2, climb: 0, altitude: { base: 0, amp: 0.9, period: 70 }, wander: 0.06, pitch: 0 }
  moveSpeed = 7

  private leds: THREE.Mesh
  private wires: THREE.LineSegments
  private garlandEnds: number[] = []
  private wireEnds: number[] = []

  constructor(ctx: WorldContext) {
    super(ctx)
    const rnd = mulberry32(8080)

    // --- rows of garlands: generated for one half and mirrored -> symmetric around the centre ---
    type G = { x: number; y: number; sagPeriod: number; sag: number }
    const half: G[] = []
    const step = 8
    const periods = [6, 7.5, 10, 12, 15]
    for (let gx = 0; gx < PXY / 2 / step; gx++) {
      for (let gy = -PXY / 2 / step; gy < PXY / 2 / step; gy++) {
        const x = 3.2 + gx * step + (rnd() - 0.5) * 2.5
        const y = gy * step + 2.2 + (rnd() - 0.5) * 3.0
        if (rnd() < 0.18) continue // irregular gaps make the volume read better
        half.push({ x, y, sagPeriod: periods[Math.floor(rnd() * periods.length)], sag: 0.4 + rnd() * 1.6 })
      }
    }
    // random order -> lowering the particle amount thins out evenly
    const garlands: G[] = []
    for (const g of half) garlands.push(g, { ...g, x: -g.x })
    for (let i = garlands.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      ;[garlands[i], garlands[j]] = [garlands[j], garlands[i]]
    }

    const n = Math.round(LEN / SPACING)
    const total = garlands.length * n
    const base = new Float32Array(total * 3)
    const color = new Float32Array(total * 3)
    const data = new Float32Array(total * 4)
    const wBase: number[] = []
    const wPos: number[] = []
    let k = 0
    const hang = (g: G, z: number) => g.y - g.sag * Math.abs(Math.sin((Math.PI * z) / g.sagPeriod))

    for (const g of garlands) {
      const gs = rnd()
      const mode = rnd()
      const c0 = Math.floor(rnd() * PALETTE.length)
      const dir = rnd() < 0.5 ? -1 : 1
      const waveAmt = 0.25 + rnd() * 0.6
      for (let i = 0; i < n; i++) {
        const z = -i * SPACING
        const y = hang(g, z)
        let ci: number
        if (mode < 0.4) ci = c0 // one colour
        else if (mode < 0.7) ci = (c0 + (i % 2)) % PALETTE.length // two neighbouring colours
        else ci = (c0 + Math.floor(i / 3)) % PALETTE.length // a slow rainbow along the line
        const col = PALETTE[ci]
        base.set([g.x, y, z], k * 3)
        color.set(col, k * 3)
        data.set([rnd(), gs, dir, waveAmt], k * 4)
        k++
        // wire to the next LED (the last one connects to the first of the next period)
        const z2 = z - SPACING
        wBase.push(g.x, y, z, g.x, y, z)
        wPos.push(g.x, y, z, g.x, hang(g, z2), z2)
      }
      this.garlandEnds.push(k)
      this.wireEnds.push(wBase.length / 3)
    }

    // one quad, instanced for every LED
    const geo = new THREE.InstancedBufferGeometry()
    const quad = new THREE.PlaneGeometry(1, 1)
    geo.index = quad.index
    geo.setAttribute('position', quad.getAttribute('position'))
    geo.setAttribute('aBase', new THREE.InstancedBufferAttribute(base, 3))
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(color, 3))
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(data, 4))
    geo.instanceCount = total
    this.leds = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: { ...this.shared },
        vertexShader: LED_VERT,
        fragmentShader: LED_FRAG,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
        transparent: true,
      }),
    )
    this.leds.frustumCulled = false
    this.leds.renderOrder = 2
    this.scene.add(this.leds)

    const wg = new THREE.BufferGeometry()
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3))
    wg.setAttribute('aBase', new THREE.Float32BufferAttribute(wBase, 3))
    this.wires = new THREE.LineSegments(
      wg,
      new THREE.ShaderMaterial({
        uniforms: { ...this.shared },
        vertexShader: WIRE_VERT,
        fragmentShader: WIRE_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    )
    this.wires.frustumCulled = false
    this.wires.renderOrder = 1
    this.scene.add(this.wires)

    this.setDensity(ctx.density)
  }

  setDensity(d: number) {
    const n = Math.max(1, Math.round(this.garlandEnds.length * (0.3 + 0.7 * d)))
    ;(this.leds.geometry as THREE.InstancedBufferGeometry).instanceCount = this.garlandEnds[n - 1]
    this.wires.geometry.setDrawRange(0, this.wireEnds[n - 1])
  }
}
