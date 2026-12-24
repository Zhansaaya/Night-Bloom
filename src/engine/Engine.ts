import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { SoftBloomPass } from './SoftBloomPass'
import { FlyControls } from './Controls'
import { Tweens, ease } from './tween'
import { resolveQuality, type QualityProfile } from './quality'
import type { World, WorldContext } from './worlds/World'
import { LightsWorld } from './worlds/LightsWorld'
import { LakeWorld } from './worlds/LakeWorld'
import { MirrorWorld } from './worlds/MirrorWorld'
import { NeonWorld } from './worlds/NeonWorld'
import { ForestWorld } from './worlds/ForestWorld'
import { LanternWorld } from './worlds/LanternWorld'
import { HallWorld } from './worlds/HallWorld'
import { WinterWorld } from './worlds/WinterWorld'
import { VoidWorld } from './worlds/VoidWorld'
import { ArcaneWorld } from './worlds/ArcaneWorld'
import { EchoesWorld } from './worlds/EchoesWorld'
import { OceanWorld } from './worlds/OceanWorld'
import { Ambience } from '../audio/Ambience'
import { appStore, settingsStore, type FlightMode, type Settings, type WorldId } from '../state/store'

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uFade: { value: 0 },
    uVignette: { value: 0.55 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uFade;
    uniform float uVignette;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec2 d = vUv - 0.5;
      c *= 1.0 - uVignette * dot(d, d) * 1.5;
      c *= uFade;
      // static ordered dither: removes banding in dark gradients without any flicker
      float n = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
      c += (n - 0.5) / 255.0;
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }
  `,
}

export class Engine {
  readonly renderer: THREE.WebGLRenderer
  readonly camera: THREE.PerspectiveCamera
  readonly controls: FlyControls
  readonly audio = new Ambience()
  private composer: EffectComposer
  private renderPass: RenderPass
  private bloom: SoftBloomPass
  private bloomVersion = 0
  private final: ShaderPass
  private world: World | null = null
  private tweens = new Tweens()
  private raf = 0
  private running = false
  private lastFrame = 0
  private time = 0
  private quality: QualityProfile
  private pixelRatio = 1
  private focused = true
  private busy = false
  private fpsFrames = 0
  private fpsTime = 0
  private perfAcc = 0
  private perfFrames = 0
  private perfGood = 0
  private unsubs: (() => void)[] = []
  private ro: ResizeObserver

  constructor(private canvas: HTMLCanvasElement) {
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
    })
    if (!renderer.capabilities.isWebGL2) throw new Error('webgl2')
    renderer.setClearColor(0x000000, 1)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer = renderer

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.05, 4000)
    this.quality = resolveQuality(settingsStore.get().quality)

    this.composer = new EffectComposer(renderer)
    this.renderPass = new RenderPass(new THREE.Scene(), this.camera)
    this.bloom = new SoftBloomPass()
    this.final = new ShaderPass(FinalShader)
    this.composer.addPass(this.renderPass)
    this.composer.addPass(this.bloom)
    this.composer.addPass(new OutputPass())
    this.composer.addPass(this.final)

    this.controls = new FlyControls(this.camera, canvas)
    this.controls.onModeChange = (m) => appStore.set({ mode: m })
    this.controls.onPointerLock = (l) => appStore.set({ pointerLocked: l })

    this.applySettings(settingsStore.get(), null)
    this.unsubs.push(
      settingsStore.subscribe(() => {
        const s = settingsStore.get()
        this.applySettings(s, this.prevSettings)
      }),
    )

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(canvas)
    window.addEventListener('focus', this.onFocus)
    window.addEventListener('blur', this.onBlur)
    document.addEventListener('visibilitychange', this.onVisibility)
    canvas.addEventListener('webglcontextlost', this.onContextLost)
    this.resize()
    // diagnostics for testing: GPU resources currently alive
    ;(window as unknown as { __dreamsCam?: () => unknown }).__dreamsCam = () => ({
      x: +this.camera.position.x.toFixed(2),
      y: +this.camera.position.y.toFixed(2),
      z: +this.camera.position.z.toFixed(2),
      yaw: +this.controls.yaw.toFixed(3),
      mode: this.controls.mode,
    })
    ;(window as unknown as { __dreamsInfo?: () => unknown }).__dreamsInfo = () => ({
      ...this.renderer.info.memory,
      programs: this.renderer.info.programs?.length ?? 0,
    })
    ;(window as unknown as { __dreamsPose?: (x: number, y: number, z: number, yaw: number, pitch: number) => void }).__dreamsPose = (x, y, z, yaw, pitch) => {
      this.setMode('observe')
      this.controls.setPose(new THREE.Vector3(x, y, z), yaw, pitch)
    }
  }

  private prevSettings: Settings | null = null

  private applySettings(s: Settings, prev: Settings | null) {
    this.prevSettings = s
    this.controls.speedMul = s.speed
    this.controls.sensitivity = s.sensitivity
    this.controls.invertY = s.invertY
    if (!prev || prev.quality !== s.quality) {
      this.quality = resolveQuality(s.quality)
      this.pixelRatio = Math.min(this.quality.maxPixelRatio, window.devicePixelRatio || 1)
      this.applyMsaa()
      this.world?.setQuality(this.quality)
      this.resize()
    }
    if (this.world) {
      if (!prev || prev.particles !== s.particles) this.world.setDensity(s.particles)
      if (!prev || prev.glow !== s.glow) this.world.setGlow(s.glow)
      this.applyBloom()
    }
    if (!prev || prev.volume !== s.volume) this.audio.setVolume(s.volume)
    if (!prev || prev.sound !== s.sound) this.audio.setEnabled(s.sound)
  }

  private applyMsaa() {
    const samples = this.quality.msaa
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (rt.samples !== samples) {
        rt.samples = samples
        rt.dispose()
      }
    }
  }

  private applyBloom() {
    if (!this.world) return
    const b = this.world.bloom
    const s = settingsStore.get()
    this.bloom.strength = b.strength * s.bloom
    this.bloom.radius = b.radius
    this.bloom.threshold = b.threshold
    this.bloom.enabled = s.bloom > 0.01
  }

  resize() {
    const w = Math.max(1, this.canvas.clientWidth)
    const h = Math.max(1, this.canvas.clientHeight)
    this.renderer.setPixelRatio(this.pixelRatio)
    this.renderer.setSize(w, h, false)
    this.bloom.setResolutionScale(this.quality.bloomScale)
    this.composer.setPixelRatio(this.pixelRatio)
    this.composer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    const dh = h * this.pixelRatio
    const projScale = dh / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2))
    if (this.world) {
      this.world.setProjScale(projScale, this.pixelRatio)
      this.world.setRenderSize(w * this.pixelRatio, h * this.pixelRatio)
    }
    appStore.set({ renderScale: Math.round(this.pixelRatio * 100) / 100 })
  }

  private onFocus = () => {
    this.focused = true
  }
  private onBlur = () => {
    this.focused = false
  }
  private onVisibility = () => {
    if (document.hidden) this.audio.suspend()
    else if (this.running) this.audio.resume()
  }
  private onContextLost = (e: Event) => {
    e.preventDefault()
    appStore.set({ error: 'WebGL context lost' })
  }

  get currentWorld(): WorldId | null {
    return this.world?.id ?? null
  }

  private createWorld(id: WorldId): World {
    const s = settingsStore.get()
    const ctx: WorldContext = {
      renderer: this.renderer,
      camera: this.camera,
      quality: this.quality,
      density: s.particles,
      glow: s.glow,
      onRipple: (x, z, k) => this.audio.drop(x, z, k),
      onSignal: (name) => this.audio.signal(name),
      onWeather: (w) => this.audio.weather(w),
      voidSound: () => this.audio.voidApi(),
      arcaneSound: () => this.audio.arcaneApi(),
      echoesSound: () => this.audio.echoesApi(),
      oceanSound: () => this.audio.oceanApi(),
      look: (y, p) => this.controls.nudge(y, p),
    }
    if (id === 'lights') return new LightsWorld(ctx)
    if (id === 'lake') return new LakeWorld(ctx)
    if (id === 'neon') return new NeonWorld(ctx)
    if (id === 'forest') return new ForestWorld(ctx)
    if (id === 'lanterns') return new LanternWorld(ctx)
    if (id === 'hall') return new HallWorld(ctx)
    if (id === 'winter') return new WinterWorld(ctx)
    if (id === 'void') return new VoidWorld(ctx)
    if (id === 'arcane') return new ArcaneWorld(ctx)
    if (id === 'echoes') return new EchoesWorld(ctx)
    if (id === 'ocean') return new OceanWorld(ctx)
    return new MirrorWorld(ctx)
  }

  /** Enter a world: fade out the old one, build the new one, glide in. */
  async enterWorld(id: WorldId, mode: FlightMode = appStore.get().mode) {
    if (this.busy) {
      // pressed during a transition: run it right after the current one
      this.pending = () => void this.enterWorld(id, mode)
      return
    }
    this.busy = true
    this.audio.unlock()
    this.start()
    try {
      if (this.world) {
        const from = this.final.uniforms.uFade.value as number
        await this.tweens.to(0.9, (k) => (this.final.uniforms.uFade.value = from * (1 - k)), ease.inOutSine)
        this.world.dispose()
        this.world = null
        this.controls.ground = null
        this.controls.avoid = null
        this.controls.cursorMode = false
      }
      this.final.uniforms.uFade.value = 0
      const w = this.createWorld(id)
      this.world = w
      this.renderPass.scene = w.scene
      this.resize()
      this.applyBloom()
      this.controls.bounds = w.bounds
      this.controls.autopilot = w.autopilot
      this.controls.moveSpeed = w.moveSpeed
      this.controls.ground = w.groundAt ? (x, z) => w.groundAt!(x, z) : null
      this.controls.avoid = w.avoid ? (p) => w.avoid!(p) : null
      this.controls.cursorMode = w.freeCursor
      if (w.freeCursor) this.controls.releasePointer()
      this.controls.mode = mode
      this.controls.setPose(w.start.pos, w.start.yaw, w.start.pitch)
      this.controls.startIntro(w.start.pos.clone().add(w.start.introOffset), w.start.pos, 4.2)
      this.controls.enabled = true
      appStore.set({ screen: 'world', world: id, mode })
      this.audio.play(id)
      // warm-up render so shaders compile while the screen is still black
      this.renderer.compile(w.scene, this.camera)
      await this.tweens.to(2.6, (k) => (this.final.uniforms.uFade.value = k), ease.inOutSine)
    } finally {
      this.busy = false
      this.runPending()
    }
  }

  private pending: (() => void) | null = null
  private runPending() {
    const p = this.pending
    this.pending = null
    p?.()
  }

  async exitToMenu() {
    if (this.busy) {
      this.pending = () => void this.exitToMenu()
      return
    }
    if (!this.world) return
    this.busy = true
    this.controls.releasePointer()
    this.controls.enabled = false
    this.audio.play(null)
    try {
      const from = this.final.uniforms.uFade.value as number
      await this.tweens.to(0.8, (k) => (this.final.uniforms.uFade.value = from * (1 - k)), ease.inOutSine)
    } finally {
      this.world?.dispose()
      this.world = null
      this.controls.ground = null
      this.controls.avoid = null
      this.controls.cursorMode = false
      this.renderPass.scene = new THREE.Scene()
      this.renderer.setRenderTarget(null)
      this.renderer.clear()
      this.stop()
      appStore.set({ screen: 'menu', world: null })
      this.busy = false
      this.runPending()
    }
  }

  /** Light writing (only in worlds that support it). */
  writeMessage(text: string) {
    this.world?.writeMessage?.(text, this.camera)
  }

  get canWrite() {
    return !!this.world?.writeMessage
  }

  setMode(m: FlightMode) {
    this.controls.setMode(m)
    appStore.set({ mode: m })
  }

  start() {
    if (this.running) return
    this.running = true
    this.lastFrame = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  stop() {
    this.running = false
    cancelAnimationFrame(this.raf)
  }

  private frame = (now: number) => {
    if (!this.running) return
    this.raf = requestAnimationFrame(this.frame)
    const s = settingsStore.get()
    // when the window is in the background, render at most 12 frames per second
    const limit = this.focused ? s.fpsLimit : 12
    const elapsed = now - this.lastFrame
    if (limit > 0 && elapsed < 1000 / limit - 1.5) return
    this.lastFrame = now
    const dt = Math.min(elapsed / 1000, 1 / 20)
    this.time += dt

    // transitions follow real time even when the frame rate is low
    this.tweens.update(Math.min(elapsed / 1000, 0.25))
    if (this.world) {
      this.controls.update(dt, this.time)
      this.world.update(dt, this.time, this.camera)
      if (this.world.bloomVersion !== this.bloomVersion) {
        this.bloomVersion = this.world.bloomVersion
        this.applyBloom()
      }
      this.world.beforeRender(this.renderer, this.camera)
    }
    if (this.world?.blackout) {
      // THE VOID: nothing is drawn at all, the screen stays perfectly black
      this.renderer.setRenderTarget(null)
      this.renderer.setClearColor(0x000000, 1)
      this.renderer.clear()
    } else this.composer.render(dt)

    // FPS counter + adaptive resolution
    this.fpsFrames++
    this.fpsTime += elapsed
    if (this.fpsTime >= 1000) {
      const fps = Math.round((this.fpsFrames * 1000) / this.fpsTime)
      appStore.set({ fps })
      this.fpsFrames = 0
      this.fpsTime = 0
    }
    if (this.focused && !this.busy && s.quality === 'auto') this.adapt(elapsed, limit)
  }

  private adapt(elapsedMs: number, limit: number) {
    this.perfAcc += elapsedMs
    this.perfFrames++
    if (this.perfAcc < 2000) return
    const fps = (this.perfFrames * 1000) / this.perfAcc
    this.perfAcc = 0
    this.perfFrames = 0
    const target = limit > 0 ? Math.min(limit, 60) : 60
    const max = Math.min(this.quality.maxPixelRatio, window.devicePixelRatio || 1)
    if (fps < target * 0.82 && this.pixelRatio > this.quality.minPixelRatio) {
      this.pixelRatio = Math.max(this.quality.minPixelRatio, Math.round((this.pixelRatio - 0.1) * 100) / 100)
      this.perfGood = 0
      this.resize()
    } else if (fps > target * 0.95) {
      this.perfGood++
      if (this.perfGood >= 4 && this.pixelRatio < max) {
        this.pixelRatio = Math.min(max, Math.round((this.pixelRatio + 0.05) * 100) / 100)
        this.perfGood = 0
        this.resize()
      }
    } else {
      this.perfGood = 0
    }
  }

  dispose() {
    this.stop()
    this.tweens.flush()
    this.unsubs.forEach((u) => u())
    this.ro.disconnect()
    window.removeEventListener('focus', this.onFocus)
    window.removeEventListener('blur', this.onBlur)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost)
    this.controls.dispose()
    this.world?.dispose()
    this.composer.dispose()
    this.renderer.dispose()
    this.audio.play(null)
  }
}
