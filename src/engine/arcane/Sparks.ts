import * as THREE from 'three'
import { PALETTE, type ArcaneColors } from './SpellRibbons'

/**
 * GPU sparks. A ring buffer of particles: JS writes only the NEW particles (origin, velocity,
 * birth time, life); their whole flight (drag, gravity, fading) happens in the vertex shader.
 * Also: glowing spell cores and the orbiting swarm around the cursor.
 */

const SPARK_VERT = /* glsl */ `
attribute vec4 aA; // origin, birth time
attribute vec4 aB; // velocity, life
attribute vec2 aC; // size, colour slot
uniform float uSim;
uniform float uProjScale;
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;
${PALETTE}
void main() {
  float age = uSim - aA.w;
  float life = aB.w;
  if (age < 0.0 || age > life || life <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    vColor = vec3(0.0);
    return;
  }
  float drag = 1.6;
  vec3 p = aA.xyz + aB.xyz * (1.0 - exp(-drag * age)) / drag;
  p.y -= 0.35 * age * age;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float x = age / life;
  float size = aC.x * (1.0 - 0.6 * x);
  float px = size * uProjScale / max(-mv.z, 0.1);
  float a = pow(1.0 - x, 1.3);
  float minPx = 1.6 * max(uPixelRatio, 0.6);
  if (px < minPx) { a *= px * px / (minPx * minPx); px = minPx; }
  gl_PointSize = min(px, 64.0);
  gl_Position = projectionMatrix * mv;
  vColor = mix(palette(aC.y), vec3(1.0), (1.0 - x) * 0.35);
  vAlpha = a * (0.75 + 0.25 * sin(uSim * 30.0 + aA.x * 13.0));
}
`

const POINT_FRAG = /* glsl */ `
uniform float uGlow;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  float core = exp(-r2 * 14.0);
  float halo = exp(-r2 * 4.0) * 0.35;
  gl_FragColor = vec4(vColor * (core + halo) * vAlpha * uGlow, 1.0);
}
`

const CORE_VERT = /* glsl */ `
attribute vec3 aCore; // size, colour slot, intensity
uniform float uProjScale;
uniform float uSim;
varying vec3 vColor;
varying float vAlpha;
${PALETTE}
void main() {
  if (aCore.z <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; vColor = vec3(0.0); return; }
  vec4 mv = viewMatrix * vec4(position, 1.0);
  float pulse = 1.0 + 0.12 * sin(uSim * 22.0 + position.x);
  float px = aCore.x * pulse * uProjScale / max(-mv.z, 0.1);
  gl_PointSize = clamp(px, 3.0, 260.0);
  gl_Position = projectionMatrix * mv;
  vColor = palette(aCore.y);
  vAlpha = aCore.z;
}
`

const CORE_FRAG = /* glsl */ `
uniform float uGlow;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  // a white-hot centre (for the bloom), coloured glow around it
  float hot = exp(-r2 * 60.0) * 3.5;
  float core = exp(-r2 * 16.0) * 1.4;
  float halo = exp(-r2 * 3.5) * 0.35;
  vec3 col = vec3(1.0, 0.97, 0.94) * hot + vColor * (core + halo);
  gl_FragColor = vec4(col * vAlpha * uGlow * (1.0 - smoothstep(0.7, 1.0, r2)), 1.0);
}
`

const SWARM_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uCenter;
uniform vec3 uLag;
uniform float uEnergy;
uniform float uSim;
uniform float uProjScale;
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;
${PALETTE}
void main() {
  // each spark orbits on its own tilted circle; fast gestures throw the swarm wider
  vec3 c = mix(uLag, uCenter, aSeed.x);
  float r = (0.12 + 0.5 * aSeed.y) * (0.6 + 2.2 * uEnergy);
  float a = uSim * (1.5 + 3.0 * aSeed.z) * (aSeed.w > 0.5 ? 1.0 : -1.0) + aSeed.w * 40.0;
  vec3 axis = normalize(vec3(sin(aSeed.w * 17.0), cos(aSeed.z * 23.0), sin(aSeed.y * 31.0)));
  vec3 t1 = normalize(cross(axis, vec3(0.0, 1.0, 0.1)));
  vec3 t2 = cross(axis, t1);
  vec3 p = c + (t1 * cos(a) + t2 * sin(a)) * r;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float px = (0.025 + 0.03 * aSeed.y) * uProjScale / max(-mv.z, 0.1);
  float alpha = (0.35 + 0.65 * uEnergy) * (0.5 + 0.5 * sin(uSim * 9.0 + aSeed.w * 50.0));
  float minPx = 1.6 * max(uPixelRatio, 0.6);
  if (px < minPx) { alpha *= px * px / (minPx * minPx); px = minPx; }
  gl_PointSize = min(px, 40.0);
  gl_Position = projectionMatrix * mv;
  vColor = mix(uPrimary, uSecondary, aSeed.z);
  vAlpha = alpha;
}
`

interface Shared {
  uProjScale: THREE.IUniform
  uPixelRatio: THREE.IUniform
  uGlow: THREE.IUniform
}

export class SparkPool {
  readonly points: THREE.Points
  private a: Float32Array
  private b: Float32Array
  private c: Float32Array
  private geo: THREE.BufferGeometry
  private cursor = 0
  private lo = Infinity
  private hi = -1
  private wrapped = false

  constructor(readonly capacity: number, colors: ArcaneColors, shared: Shared, sim: THREE.IUniform) {
    this.a = new Float32Array(capacity * 4)
    this.b = new Float32Array(capacity * 4)
    this.c = new Float32Array(capacity * 2)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3))
    g.setAttribute('aA', new THREE.BufferAttribute(this.a, 4).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aB', new THREE.BufferAttribute(this.b, 4).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aC', new THREE.BufferAttribute(this.c, 2).setUsage(THREE.DynamicDrawUsage))
    this.geo = g
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...colors, uSim: sim, uProjScale: shared.uProjScale, uPixelRatio: shared.uPixelRatio, uGlow: shared.uGlow },
        vertexShader: SPARK_VERT,
        fragmentShader: POINT_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    this.points.frustumCulled = false
    this.points.renderOrder = 7
  }

  emit(o: THREE.Vector3, v: THREE.Vector3, birth: number, life: number, size: number, color: number) {
    const i = this.cursor
    this.a.set([o.x, o.y, o.z, birth], i * 4)
    this.b.set([v.x, v.y, v.z, life], i * 4)
    this.c.set([size, color], i * 2)
    this.lo = Math.min(this.lo, i)
    this.hi = Math.max(this.hi, i)
    this.cursor = (i + 1) % this.capacity
    if (this.cursor === 0) this.wrapped = true
  }

  /** uploads only the part of the ring buffer written this frame */
  commit() {
    if (this.hi < 0) return
    for (const [name, size] of [['aA', 4], ['aB', 4], ['aC', 2]] as const) {
      const attr = this.geo.getAttribute(name) as THREE.BufferAttribute
      attr.clearUpdateRanges()
      if (!this.wrapped) attr.addUpdateRange(this.lo * size, (this.hi - this.lo + 1) * size)
      attr.needsUpdate = true
    }
    this.lo = Infinity
    this.hi = -1
    this.wrapped = false
  }
}

/** glowing heads of the spells (and the focus point at the cursor) */
export class CorePoints {
  readonly points: THREE.Points
  private pos: Float32Array
  private core: Float32Array
  private geo: THREE.BufferGeometry

  constructor(readonly count: number, colors: ArcaneColors, shared: Shared, sim: THREE.IUniform) {
    this.pos = new Float32Array(count * 3)
    this.core = new Float32Array(count * 3)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aCore', new THREE.BufferAttribute(this.core, 3).setUsage(THREE.DynamicDrawUsage))
    this.geo = g
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...colors, uSim: sim, uProjScale: shared.uProjScale, uGlow: shared.uGlow },
        vertexShader: CORE_VERT,
        fragmentShader: CORE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    this.points.frustumCulled = false
    this.points.renderOrder = 8
  }

  set(i: number, p: THREE.Vector3, size: number, color: number, intensity: number) {
    this.pos.set([p.x, p.y, p.z], i * 3)
    this.core.set([size, color, intensity], i * 3)
  }

  hide(i: number) {
    this.core[i * 3 + 2] = 0
  }

  commit() {
    this.geo.getAttribute('position').needsUpdate = true
    this.geo.getAttribute('aCore').needsUpdate = true
  }
}

/** the orbiting swarm of sparks that follows the cursor */
export class Swarm {
  readonly points: THREE.Points
  readonly u = {
    uCenter: { value: new THREE.Vector3() },
    uLag: { value: new THREE.Vector3() },
    uEnergy: { value: 0 },
  }

  constructor(count: number, colors: ArcaneColors, shared: Shared, sim: THREE.IUniform) {
    const seeds = new Float32Array(count * 4)
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
    g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4))
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...colors, ...this.u, uSim: sim, uProjScale: shared.uProjScale, uPixelRatio: shared.uPixelRatio, uGlow: shared.uGlow },
        vertexShader: SWARM_VERT,
        fragmentShader: POINT_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    this.points.frustumCulled = false
    this.points.renderOrder = 7
  }
}
