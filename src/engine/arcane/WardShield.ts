import * as THREE from 'three'
import { PALETTE, type ArcaneColors } from './SpellRibbons'

/**
 * The ward: a translucent dome of hexagons and runes in front of the camera (hold Space or the
 * right mouse button). Every hit sends a ring wave over the surface with a flash at the impact.
 * Also the full-screen flash used when an enemy spell gets through.
 */

const CAP = 1.05 // angular radius of the dome, radians
export const SHIELD_RADIUS = 3.2

const VERT = /* glsl */ `
uniform float uSim;
uniform vec4 uHits[4];
varying vec3 vDir;
varying vec3 vWorld;
varying vec3 vNormalW;
float ripple(vec3 dir) {
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    float age = uSim - uHits[i].w;
    if (age < 0.0 || age > 2.0) continue;
    float a = acos(clamp(dot(dir, uHits[i].xyz), -1.0, 1.0));
    float front = age * 1.6;
    s += exp(-pow((a - front) * 9.0, 2.0)) * exp(-age * 2.2);
  }
  return s;
}
void main() {
  vec3 dir = normalize(position);
  vDir = dir;
  vec3 p = position + dir * ripple(dir) * 0.09;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vWorld = w.xyz;
  vNormalW = normalize(mat3(modelMatrix) * dir);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

const FRAG = /* glsl */ `
uniform float uSim;
uniform float uActive;
uniform float uGlow;
uniform vec4 uHits[4];
uniform vec3 uCamPos;
varying vec3 vDir;
varying vec3 vWorld;
varying vec3 vNormalW;
${PALETTE}
float h11(float x) { return fract(sin(x * 127.1) * 43758.5453); }
vec4 hexCell(vec2 p) {
  vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5;
  vec2 a = mod(p, r) - h;
  vec2 b = mod(p - h, r) - h;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  return vec4(g, p - g);
}
void main() {
  vec3 d = normalize(vDir);
  // angle from the centre of the dome (0) to its rim (1)
  float th = acos(clamp(-d.z, -1.0, 1.0)) / ${CAP.toFixed(3)};
  vec2 q = d.xy / max(-d.z, 0.2) * 13.0;
  vec4 hc = hexCell(q);
  vec2 g = abs(hc.xy);
  float edgeD = 0.5 - max(dot(g, normalize(vec2(1.0, 1.7320508))), g.x);
  float aa = fwidth(edgeD) * 1.2;
  float edges = 1.0 - smoothstep(0.0, 0.03 + aa, edgeD);
  // some cells shimmer
  float cellR = h11(dot(hc.zw, vec2(3.1, 7.7)));
  float shimmer = smoothstep(0.75, 1.0, sin(uSim * (1.0 + cellR * 2.0) + cellR * 40.0)) * 0.25;
  // a ring of runes near the rim
  float ang = atan(d.y, d.x);
  float band = smoothstep(0.78, 0.8, th) * (1.0 - smoothstep(0.92, 0.94, th));
  float seg = floor((ang / 6.2831853 + 0.5) * 36.0 + uSim * 0.15);
  float glyph = step(0.4, h11(seg)) * band * (0.5 + 0.5 * step(0.5, fract((th - 0.8) * 70.0 + h11(seg + 3.0))));
  float lines = (1.0 - smoothstep(0.0, 0.012, abs(th - 0.78))) + (1.0 - smoothstep(0.0, 0.012, abs(th - 0.94)));
  float fres = pow(clamp(th, 0.0, 1.0), 3.0);
  float fadeRim = 1.0 - smoothstep(0.96, 1.0, th);

  float rip = 0.0;
  float flash = 0.0;
  for (int i = 0; i < 4; i++) {
    float age = uSim - uHits[i].w;
    if (age < 0.0 || age > 2.0) continue;
    float a = acos(clamp(dot(d, uHits[i].xyz), -1.0, 1.0));
    rip += exp(-pow((a - age * 1.6) * 9.0, 2.0)) * exp(-age * 2.0);
    flash += exp(-a * a * 30.0) * exp(-age * 7.0);
  }
  float act = uActive;
  float a = act * (0.004 + edges * (0.008 + 0.05 * th * th) + shimmer * edges * 0.22 + glyph * 0.5 + lines * 0.35 + fres * 0.1);
  a += (rip * (0.6 + edges) + flash * 2.5) * max(act, 0.35);
  vec3 col = mix(uPrimary, uSecondary, clamp(th * 0.8 + rip * 0.4, 0.0, 1.0)) * a + vec3(1.0) * flash * 1.2;
  gl_FragColor = vec4(col * fadeRim * uGlow, 1.0);
}
`

const FLASH_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`
const FLASH_FRAG = /* glsl */ `
uniform float uFlash;
uniform vec3 uFlashCol;
varying vec2 vUv;
void main() {
  float r = length(vUv * vec2(1.0, 0.8));
  float v = smoothstep(0.35, 1.25, r);
  gl_FragColor = vec4(uFlashCol * uFlash * (0.15 + v), 1.0);
}
`

export class WardShield {
  readonly mesh: THREE.Mesh
  readonly flash: THREE.Mesh
  private u = {
    uActive: { value: 0 },
    uHits: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -1, -100)) },
  }
  private fu = { uFlash: { value: 0 }, uFlashCol: { value: new THREE.Color() } }
  private hitIdx = 0
  active = false
  /** 0..1, eased */
  level = 0

  constructor(colors: ArcaneColors, sim: THREE.IUniform, shared: { uGlow: THREE.IUniform; uCamPos: THREE.IUniform }) {
    const g = new THREE.SphereGeometry(SHIELD_RADIUS, 64, 24, 0, Math.PI * 2, 0, CAP)
    g.rotateX(-Math.PI / 2)
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...colors, ...this.u, uSim: sim, uGlow: shared.uGlow, uCamPos: shared.uCamPos },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 20

    this.flash = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: this.fu,
        vertexShader: FLASH_VERT,
        fragmentShader: FLASH_FRAG,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    this.flash.frustumCulled = false
    this.flash.renderOrder = 30
  }

  /** follows the camera; dt in real seconds */
  update(camera: THREE.Camera, dt: number) {
    this.mesh.position.copy(camera.position)
    this.mesh.quaternion.copy(camera.quaternion)
    const target = this.active ? 1 : 0
    this.level += (target - this.level) * (1 - Math.exp(-dt * (this.active ? 14 : 6)))
    this.u.uActive.value = this.level
    this.mesh.visible = this.level > 0.002 || this.u.uHits.value.some((h) => h.w > -50)
    this.fu.uFlash.value *= Math.exp(-dt * 5)
    this.flash.visible = this.fu.uFlash.value > 0.003
  }

  /** a hit at a world point; returns the point on the dome where it landed */
  hit(world: THREE.Vector3, camera: THREE.Camera, sim: number) {
    const local = world.clone().sub(camera.position).applyQuaternion(camera.quaternion.clone().invert()).normalize()
    this.u.uHits.value[this.hitIdx].set(local.x, local.y, local.z, sim)
    this.hitIdx = (this.hitIdx + 1) % 4
    return local.applyQuaternion(camera.quaternion).multiplyScalar(SHIELD_RADIUS).add(camera.position)
  }

  /** is a world point in front of the camera, inside the dome's cone? */
  covers(world: THREE.Vector3, camera: THREE.Camera): boolean {
    const local = world.clone().sub(camera.position).applyQuaternion(camera.quaternion.clone().invert()).normalize()
    return Math.acos(Math.max(-1, Math.min(1, -local.z))) < CAP * 0.98
  }

  screenFlash(color: THREE.Color, k: number) {
    this.fu.uFlashCol.value.copy(color)
    this.fu.uFlash.value = Math.max(this.fu.uFlash.value, k)
  }
}
