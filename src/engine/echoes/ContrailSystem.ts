import * as THREE from 'three'

/**
 * Contrails behind every ghost light, like the condensation trails of planes.
 * Each trail is a ring buffer of points stored in ONE float texture (row = trail, column = point,
 * plus three columns of trail info). JS writes only the newest point of each trail; the vertex
 * shader reads its point and both neighbours with texelFetch, ages it, widens it as it diffuses,
 * makes trembling trails shiver and turns it into a soft camera-facing ribbon. One draw call.
 */

export const TRAIL_POINTS = 48

const VERT = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D uTrail;
uniform float uTime;
uniform float uProjScale;
uniform vec2 uHalfRes;
attribute vec3 aIdx; // trail, point (0 = newest), side
varying float vX;
varying float vU;
varying float vI;
varying vec3 vC;
#define N ${TRAIL_POINTS}
vec4 T(int x, int y) { return texelFetch(uTrail, ivec2(x, y), 0); }
int phys(int head, int k) { return (head - k + N * 8) % N; }
void hide() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vI = 0.0; vX = 0.0; vU = 1.0; vC = vec3(0.0); }
void main() {
  int t = int(aIdx.x + 0.5);
  int k = int(aIdx.y + 0.5);
  vec4 info = T(N, t); // head, count, max age, visibility
  int head = int(info.x + 0.5);
  int count = int(info.y + 0.5);
  if (count < 2 || info.w <= 0.0) { hide(); return; }
  int kk = min(k, count - 1);
  vec4 p = T(phys(head, kk), t);
  vec4 pp = T(phys(head, max(kk - 1, 0)), t);
  vec4 pn = T(phys(head, min(kk + 1, count - 1)), t);
  vec4 style = T(N + 1, t); // colour, width
  vec4 ext = T(N + 2, t); // jitter
  float age = max(uTime - p.w, 0.0);
  float u = clamp(age / max(info.z, 0.05), 0.0, 1.0);
  vec3 pos = p.xyz;
  // trembling trails (the crying lights) shiver more as they age
  if (ext.x > 0.0) {
    float fk = float(kk);
    pos += ext.x * u * vec3(sin(uTime * 11.0 + fk * 1.7 + float(t)), cos(uTime * 13.0 + fk * 2.3), sin(uTime * 9.0 + fk * 1.1 + float(t) * 0.7)) * 0.35;
  }
  vec4 c = projectionMatrix * viewMatrix * vec4(pos, 1.0);
  if (c.w < 0.05) { hide(); return; }
  vec4 cp = projectionMatrix * viewMatrix * vec4(pp.xyz, 1.0);
  vec4 cn = projectionMatrix * viewMatrix * vec4(pn.xyz, 1.0);
  vec2 d = cn.xy / max(cn.w, 0.05) * uHalfRes - cp.xy / max(cp.w, 0.05) * uHalfRes;
  d = length(d) < 1e-3 ? vec2(1.0, 0.0) : normalize(d);
  vec2 nrm = vec2(-d.y, d.x);
  // the trail is thin at the light and widens as it diffuses
  float w = style.w * (0.3 + 2.4 * u);
  float wpx = w * uProjScale / c.w;
  float minPx = 0.9;
  float thin = 1.0;
  if (wpx < minPx) { thin = wpx / minPx; wpx = minPx; }
  gl_Position = c + vec4(nrm * aIdx.z * wpx / uHalfRes * c.w, 0.0, 0.0);
  vX = aIdx.z;
  vU = u;
  vI = (k < count ? 1.0 : 0.0) * info.w * pow(1.0 - u, 1.7) * thin * (u >= 1.0 ? 0.0 : 1.0);
  vC = style.rgb;
}
`

const FRAG = /* glsl */ `
uniform float uGlow;
varying float vX;
varying float vU;
varying float vI;
varying vec3 vC;
void main() {
  float x2 = vX * vX;
  // a bright thread when fresh, a soft cloud when old
  float sharp = mix(10.0, 1.6, vU);
  float prof = exp(-x2 * sharp) * (1.0 - smoothstep(0.8, 1.0, x2));
  vec3 col = vC * prof + vec3(1.0) * exp(-x2 * 18.0) * (1.0 - vU) * 0.25;
  gl_FragColor = vec4(col * vI * uGlow * 0.55, 1.0);
}
`

export class ContrailSystem {
  readonly mesh: THREE.Mesh
  readonly halfRes = { value: new THREE.Vector2(640, 360) }
  private data: Float32Array<ArrayBuffer>
  private tex: THREE.DataTexture
  private width: number
  private heads: Int32Array
  private counts: Int32Array
  private lastSample: Float64Array

  constructor(readonly maxTrails: number, shared: { uProjScale: THREE.IUniform; uGlow: THREE.IUniform }, time: THREE.IUniform) {
    const N = TRAIL_POINTS
    this.width = N + 3
    this.data = new Float32Array(new ArrayBuffer(this.width * maxTrails * 16))
    this.tex = new THREE.DataTexture(this.data, this.width, maxTrails, THREE.RGBAFormat, THREE.FloatType)
    this.tex.minFilter = THREE.NearestFilter
    this.tex.magFilter = THREE.NearestFilter
    this.tex.needsUpdate = true
    this.heads = new Int32Array(maxTrails)
    this.counts = new Int32Array(maxTrails)
    this.lastSample = new Float64Array(maxTrails)

    const idx: number[] = []
    const attr = new Float32Array(maxTrails * N * 2 * 3)
    let v = 0
    for (let t = 0; t < maxTrails; t++) {
      for (let k = 0; k < N; k++) {
        for (const side of [-1, 1]) {
          attr.set([t, k, side], v * 3)
          v++
        }
        if (k < N - 1) {
          const a = (t * N + k) * 2
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
        }
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxTrails * N * 2 * 3), 3))
    g.setAttribute('aIdx', new THREE.BufferAttribute(attr, 3))
    g.setIndex(idx)
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uTrail: { value: this.tex }, uTime: time, uProjScale: shared.uProjScale, uGlow: shared.uGlow, uHalfRes: this.halfRes },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 5
  }

  private texel(x: number, y: number) {
    return (y * this.width + x) * 4
  }

  /** start a fresh trail at a point (on spawn, or after the light wrapped around the camera) */
  reset(t: number, p: THREE.Vector3, time: number) {
    this.heads[t] = 0
    this.counts[t] = 1
    this.lastSample[t] = time
    this.data.set([p.x, p.y, p.z, time], this.texel(0, t))
  }

  /**
   * moves the head of a trail to the light's position; every `interval` seconds the head is
   * left behind as a fixed point and a new head starts
   */
  update(t: number, p: THREE.Vector3, time: number, interval: number) {
    if (time - this.lastSample[t] >= interval) {
      this.lastSample[t] = time
      this.heads[t] = (this.heads[t] + 1) % TRAIL_POINTS
      this.counts[t] = Math.min(TRAIL_POINTS, this.counts[t] + 1)
    }
    this.data.set([p.x, p.y, p.z, time], this.texel(this.heads[t], t))
  }

  /** colour, width (world units), lifetime of a point (s), trembling, visibility 0..1 */
  style(t: number, color: THREE.Color, width: number, maxAge: number, jitter: number, vis: number) {
    this.data.set([this.heads[t], this.counts[t], maxAge, vis], this.texel(TRAIL_POINTS, t))
    this.data.set([color.r, color.g, color.b, width], this.texel(TRAIL_POINTS + 1, t))
    this.data[this.texel(TRAIL_POINTS + 2, t)] = jitter
  }

  hide(t: number) {
    this.data[this.texel(TRAIL_POINTS, t) + 3] = 0
  }

  commit() {
    this.tex.needsUpdate = true
  }

  dispose() {
    this.tex.dispose()
  }
}
