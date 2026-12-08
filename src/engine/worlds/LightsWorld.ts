import * as THREE from 'three'
import { World, mulberry32, type WorldContext } from './World'
import { NOISE, WRAP, GLOW_SPRITE_FRAG, POINT_SIZE } from '../shaders/common'

/**
 * INFINITE LIGHTS
 * Thousands of garlands live in a box that is wrapped around the camera on the GPU.
 * Garlands that leave the visible sphere re-enter on the other side long after they
 * have faded into the darkness, so the space has no edges and nothing ever pops.
 */

interface GarlandData {
  bulbs: { anchor: number[]; offset: number[]; data: number[] }
  wires: { anchor: number[]; offset: number[]; data: number[] }
  garlandBulbEnd: number[] // cumulative bulb count per garland (for density control)
  garlandWireEnd: number[]
}

type V3 = [number, number, number]

function buildGarlands(seed: number, count: number, period: number, scale: number, maxExtent: number): GarlandData {
  const rnd = mulberry32(seed)
  const r = (a: number, b: number) => a + (b - a) * rnd()
  const out: GarlandData = {
    bulbs: { anchor: [], offset: [], data: [] },
    wires: { anchor: [], offset: [], data: [] },
    garlandBulbEnd: [],
    garlandWireEnd: [],
  }

  for (let g = 0; g < count; g++) {
    const anchor: V3 = [(rnd() - 0.5) * period, (rnd() - 0.5) * period, (rnd() - 0.5) * period]
    const gseed = rnd()
    const spacing = r(0.36, 0.62) * scale
    // strands: list of polylines; each point: [x,y,z, sway, along]
    const strands: number[][][] = []
    const type = rnd()

    if (type < 0.32) {
      // freely hanging line (catenary-like)
      const L = r(14, 44) * scale
      const sag = L * r(0.05, 0.17)
      const dh = r(-3, 3) * scale
      const n = Math.max(6, Math.round(L / spacing))
      const s: number[][] = []
      for (let i = 0; i <= n; i++) {
        const u = i / n
        const x = (u - 0.5) * L
        const y = dh * (u - 0.5) - sag * (1 - Math.pow(2 * u - 1, 2))
        s.push([x, y, 0, 1 - Math.pow(2 * u - 1, 2), u * L])
      }
      strands.push(s)
    } else if (type < 0.46) {
      // curtain of vertical strands hanging from a top line
      const W = r(4, 13) * scale
      const H = r(8, 26) * scale
      const step = r(0.55, 0.95) * scale
      const top: number[][] = []
      const nTop = Math.max(4, Math.round(W / spacing))
      for (let i = 0; i <= nTop; i++) {
        const u = i / nTop
        top.push([(u - 0.5) * W, H * 0.5 - 0.25 * scale * Math.sin(Math.PI * u), 0, 0.1, u * W])
      }
      strands.push(top)
      for (let x = -W / 2; x <= W / 2 + 1e-3; x += step) {
        const len = H * r(0.45, 1)
        const n = Math.max(3, Math.round(len / spacing))
        const s: number[][] = []
        for (let i = 0; i <= n; i++) {
          const u = i / n
          s.push([x, H * 0.5 - u * len, 0, u * u, u * len])
        }
        strands.push(s)
      }
    } else if (type < 0.6) {
      // arches (1-3 concentric)
      const R = r(5, 15) * scale
      const rings = 1 + Math.floor(rnd() * 3)
      for (let k = 0; k < rings; k++) {
        const rr = R - k * 1.3 * scale
        if (rr < 2) break
        const n = Math.max(8, Math.round((Math.PI * rr) / spacing))
        const s: number[][] = []
        for (let i = 0; i <= n; i++) {
          const a = (i / n) * Math.PI
          s.push([Math.cos(a) * rr, Math.sin(a) * rr - R * 0.5, k * 0.9 * scale, 0.15, a * rr])
        }
        strands.push(s)
      }
    } else if (type < 0.76) {
      // waves
      const L = r(22, 58) * scale
      const A = r(0.8, 3.4) * scale
      const lambda = r(7, 15) * scale
      const ph = rnd() * 6.28
      const A2 = r(0, 1.5) * scale
      const n = Math.max(10, Math.round(L / spacing))
      const s: number[][] = []
      for (let i = 0; i <= n; i++) {
        const u = i / n
        const x = (u - 0.5) * L
        s.push([x, A * Math.sin((x / lambda) * 6.283 + ph), A2 * Math.cos((x / lambda) * 3.1 + ph), 0.5, u * L])
      }
      strands.push(s)
    } else if (type < 0.88) {
      // spiral wound around an invisible column
      const H = r(10, 30) * scale
      const rad = r(1.1, 3.0) * scale
      const pitchLen = r(1.6, 3.6) * scale
      const turns = H / pitchLen
      const n = Math.max(12, Math.round((turns * Math.PI * 2 * rad) / spacing))
      const s: number[][] = []
      for (let i = 0; i <= n; i++) {
        const u = i / n
        const a = u * turns * Math.PI * 2
        s.push([Math.cos(a) * rad, (u - 0.5) * H, Math.sin(a) * rad, 0.12, u * n * spacing])
      }
      strands.push(s)
    } else {
      // festoon: a chain of scallops
      const seg = r(3.5, 7) * scale
      const nSeg = 3 + Math.floor(rnd() * 5)
      const sag = seg * r(0.18, 0.35)
      const L = seg * nSeg
      const n = Math.max(10, Math.round(L / spacing))
      const s: number[][] = []
      for (let i = 0; i <= n; i++) {
        const x = (i / n) * L
        const ph = (x % seg) / seg
        s.push([x - L / 2, -sag * Math.sin(Math.PI * ph), 0, Math.sin(Math.PI * ph), x])
      }
      strands.push(s)
    }

    // random orientation
    const rotY = rnd() * Math.PI * 2
    const tilt = type >= 0.6 && type < 0.76 ? r(-0.5, 0.5) : r(-0.12, 0.12)
    const cy = Math.cos(rotY), sy = Math.sin(rotY), ct = Math.cos(tilt), st = Math.sin(tilt)
    let maxLen = 0
    for (const s of strands) {
      for (const p of s) {
        // tilt around Z, then rotate around Y
        const x1 = p[0] * ct - p[1] * st
        const y1 = p[0] * st + p[1] * ct
        const z1 = p[2]
        p[0] = x1 * cy + z1 * sy
        p[1] = y1
        p[2] = -x1 * sy + z1 * cy
        maxLen = Math.max(maxLen, Math.hypot(p[0], p[1], p[2]))
      }
    }
    // keep garlands inside the hidden wrap margin
    const k = maxLen > maxExtent ? maxExtent / maxLen : 1

    for (const s of strands) {
      for (let i = 0; i < s.length; i++) {
        const p = s[i]
        out.bulbs.anchor.push(anchor[0], anchor[1], anchor[2])
        out.bulbs.offset.push(p[0] * k, p[1] * k, p[2] * k)
        out.bulbs.data.push(rnd(), gseed, p[4], p[3])
        if (i > 0) {
          const q = s[i - 1]
          for (const v of [q, p]) {
            out.wires.anchor.push(anchor[0], anchor[1], anchor[2])
            out.wires.offset.push(v[0] * k, v[1] * k, v[2] * k)
            out.wires.data.push(0, gseed, v[4], v[3])
          }
        }
      }
    }
    out.garlandBulbEnd.push(out.bulbs.anchor.length / 3)
    out.garlandWireEnd.push(out.wires.anchor.length / 3)
  }
  return out
}

const COMMON_VERT = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform float uPeriod;
attribute vec3 aAnchor;
attribute vec4 aData; // bulb seed, garland seed, distance along strand, sway weight
${NOISE}
${WRAP}
vec3 garlandWorldPos(out vec3 anchorW) {
  anchorW = wrapAround(aAnchor, uCamPos, vec3(uPeriod));
  float gs = aData.y;
  float sw = aData.w;
  vec3 off = position;
  off.x += sw * 0.32 * sin(uTime * 0.42 + gs * 31.0);
  off.z += sw * 0.32 * sin(uTime * 0.36 + gs * 17.0 + 1.3);
  off.y += sw * 0.07 * sin(uTime * 0.55 + gs * 11.0);
  return anchorW + off;
}
// 0 = white zone, 1 = golden zone; slowly varies through space
float zoneOf(vec3 anchorW) {
  float z = vnoise3(anchorW * 0.0034 + vec3(11.3, 4.7, 2.1)) * 0.75 + vnoise3(anchorW * 0.009) * 0.25;
  z = smoothstep(0.34, 0.66, z);
  return clamp(z + (aData.y - 0.5) * 0.32, 0.0, 1.0);
}
`

const BULB_VERT = /* glsl */ `
${COMMON_VERT}
${POINT_SIZE}
uniform float uProjScale;
uniform float uPixelRatio;
uniform float uGlow;
uniform float uSize;
uniform vec4 uFade; // near0, near1, far0, far1
uniform float uBokeh;
uniform float uBright;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main() {
  vec3 anchorW;
  vec3 wp = garlandWorldPos(anchorW);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  float dist = length(wp - uCamPos);

  float zone = zoneOf(anchorW);
  float seed = aData.x;
  bool gold = fract(seed * 7.13 + 0.17) < zone;
  vec3 white = vec3(0.78, 0.88, 1.0);
  vec3 golden = vec3(1.0, 0.55, 0.16);
  vColor = gold ? golden : white;

  float inten = 0.6 + 0.8 * fract(seed * 13.7);
  inten *= 0.86 + 0.14 * sin(uTime * (0.22 + seed * 0.5) + seed * 60.0);
  float chase = step(0.74, fract(aData.y * 5.3));
  inten *= mix(1.0, 0.45 + 0.55 * (0.5 + 0.5 * sin(aData.z * 0.8 - uTime * 1.4)), chase);

  float fade = (1.0 - smoothstep(uFade.z, uFade.w, dist)) * smoothstep(uFade.x, uFade.y, dist);
  float atten = mix(1.0, 0.4, smoothstep(12.0, uFade.w, dist));

  float px = pointSizePx(uSize, mv.z, uProjScale);
  float bokeh = uBokeh * (1.0 - smoothstep(0.7, 5.5, -mv.z));
  float grow = 1.0 + bokeh * 1.8;
  px *= grow;
  float a = fade * atten * inten * uGlow * uBright / mix(1.0, grow * grow, 0.75);
  float minPx = 1.6 * uPixelRatio;
  if (px < minPx) {
    a *= (px * px) / (minPx * minPx);
    px = minPx;
  }
  px = min(px, 150.0 * uPixelRatio);
  vSoft = bokeh;
  vAlpha = a;
  gl_PointSize = px;
  gl_Position = projectionMatrix * mv;
  if (a < 0.0015) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`

const WIRE_VERT = /* glsl */ `
${COMMON_VERT}
uniform float uGlow;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec3 anchorW;
  vec3 wp = garlandWorldPos(anchorW);
  float dist = length(wp - uCamPos);
  float zone = zoneOf(anchorW);
  vColor = mix(vec3(0.05, 0.06, 0.07), vec3(0.08, 0.055, 0.03), zone) * uGlow;
  vAlpha = 1.0 - smoothstep(5.0, 28.0, dist);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`

const WIRE_FRAG = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  if (vAlpha < 0.01) discard;
  gl_FragColor = vec4(vColor, vAlpha * 0.85);
}
`

const DUST_VERT = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform float uProjScale;
uniform float uPixelRatio;
uniform float uGlow;
attribute vec4 aSeed;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
${WRAP}
void main() {
  vec3 p = position;
  p.x += sin(uTime * (0.05 + aSeed.x * 0.08) + aSeed.y * 30.0) * 1.5;
  p.y += sin(uTime * (0.04 + aSeed.y * 0.06) + aSeed.z * 30.0) * 1.2 + uTime * 0.03 * (aSeed.w - 0.5);
  p.z += sin(uTime * (0.06 + aSeed.z * 0.07) + aSeed.x * 30.0) * 1.5;
  vec3 wp = wrapAround(p, uCamPos, vec3(36.0));
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  float d = length(wp - uCamPos);
  float fade = smoothstep(0.6, 2.5, d) * (1.0 - smoothstep(10.0, 17.0, d));
  vColor = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.7, 0.35), step(0.5, aSeed.w));
  float px = 0.05 * uProjScale / max(-mv.z, 0.05);
  float a = fade * 0.22 * uGlow * (0.6 + 0.4 * sin(uTime * 0.3 + aSeed.x * 50.0));
  float minPx = 1.5 * uPixelRatio;
  if (px < minPx) { a *= px * px / (minPx * minPx); px = minPx; }
  vSoft = 0.6;
  vAlpha = a;
  gl_PointSize = min(px, 30.0 * uPixelRatio);
  gl_Position = projectionMatrix * mv;
}
`

interface Layer {
  points: THREE.Points
  wires?: THREE.LineSegments
  bulbEnds: number[]
  wireEnds: number[]
}

export class LightsWorld extends World {
  readonly id = 'lights' as const
  bloom = { strength: 1.8, radius: 0.65, threshold: 0.1 }
  start = {
    pos: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    pitch: 0.04,
    introOffset: new THREE.Vector3(0, -6, 34),
  }
  bounds = { minY: -Infinity, maxY: Infinity }
  autopilot = { speed: 4.2, climb: 0.45, wander: 0.55, pitch: 0.07 }
  moveSpeed = 6

  private layers: Layer[] = []
  private dust: THREE.Points

  constructor(ctx: WorldContext) {
    super(ctx)
    const near = this.makeLayer({
      seed: 1337, count: 1100, period: 320, scale: 1, maxExtent: 26,
      size: 0.5, fade: [0.0, 0.0, 55, 132], bokeh: 1, wires: true, bright: 1,
    })
    const far = this.makeLayer({
      seed: 4242, count: 900, period: 1800, scale: 2.4, maxExtent: 80,
      size: 1.05, fade: [150, 240, 420, 800], bokeh: 0, wires: false, bright: 2.2,
    })
    this.layers.push(near, far)

    // drifting specks of light near the camera: they make movement and parallax tangible
    const N = 700
    const rnd = mulberry32(99)
    const pos = new Float32Array(N * 3)
    const seed = new Float32Array(N * 4)
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (rnd() - 0.5) * 36
      pos[i * 3 + 1] = (rnd() - 0.5) * 36
      pos[i * 3 + 2] = (rnd() - 0.5) * 36
      for (let k = 0; k < 4; k++) seed[i * 4 + k] = rnd()
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4))
    const m = new THREE.ShaderMaterial({
      uniforms: { ...this.shared },
      vertexShader: DUST_VERT,
      fragmentShader: GLOW_SPRITE_FRAG,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    })
    this.dust = new THREE.Points(g, m)
    this.dust.frustumCulled = false
    this.scene.add(this.dust)

    this.setDensity(ctx.density)
  }

  private makeLayer(o: {
    seed: number; count: number; period: number; scale: number; maxExtent: number
    size: number; fade: [number, number, number, number]; bokeh: number; wires: boolean; bright: number
  }): Layer {
    const data = buildGarlands(o.seed, o.count, o.period, o.scale, o.maxExtent)
    const uniforms = {
      ...this.shared,
      uPeriod: { value: o.period },
      uSize: { value: o.size },
      uFade: { value: new THREE.Vector4(...o.fade) },
      uBokeh: { value: o.bokeh },
      uBright: { value: o.bright },
    }
    const bg = new THREE.BufferGeometry()
    bg.setAttribute('position', new THREE.Float32BufferAttribute(data.bulbs.offset, 3))
    bg.setAttribute('aAnchor', new THREE.Float32BufferAttribute(data.bulbs.anchor, 3))
    bg.setAttribute('aData', new THREE.Float32BufferAttribute(data.bulbs.data, 4))
    const bm = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: BULB_VERT,
      fragmentShader: GLOW_SPRITE_FRAG,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      transparent: true,
    })
    const points = new THREE.Points(bg, bm)
    points.frustumCulled = false
    points.renderOrder = 2
    this.scene.add(points)

    let wires: THREE.LineSegments | undefined
    if (o.wires) {
      const wg = new THREE.BufferGeometry()
      wg.setAttribute('position', new THREE.Float32BufferAttribute(data.wires.offset, 3))
      wg.setAttribute('aAnchor', new THREE.Float32BufferAttribute(data.wires.anchor, 3))
      wg.setAttribute('aData', new THREE.Float32BufferAttribute(data.wires.data, 4))
      const wm = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: WIRE_VERT,
        fragmentShader: WIRE_FRAG,
        transparent: true,
        depthWrite: false,
      })
      wires = new THREE.LineSegments(wg, wm)
      wires.frustumCulled = false
      wires.renderOrder = 1
      this.scene.add(wires)
    }
    return { points, wires, bulbEnds: data.garlandBulbEnd, wireEnds: data.garlandWireEnd }
  }

  setDensity(d: number) {
    for (const l of this.layers) {
      const n = Math.max(1, Math.round(l.bulbEnds.length * d))
      l.points.geometry.setDrawRange(0, l.bulbEnds[n - 1])
      l.wires?.geometry.setDrawRange(0, l.wireEnds[n - 1])
    }
    this.dust.geometry.setDrawRange(0, Math.round(700 * d))
  }
}
