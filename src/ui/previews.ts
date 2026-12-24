import type { WorldId } from '../state/store'

/**
 * Small animated preview scenes for the main menu. They are real perspective
 * projections of 3D point sets drawn on a 2D canvas, so they cost almost nothing.
 */

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number, hover: number) => void

const spriteCache = new Map<string, HTMLCanvasElement>()
function glow(color: string): HTMLCanvasElement {
  let c = spriteCache.get(color)
  if (c) return c
  c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  gr.addColorStop(0, 'rgba(255,255,255,1)')
  gr.addColorStop(0.12, color)
  gr.addColorStop(0.4, color.replace(/[\d.]+\)$/, '0.18)'))
  gr.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, 64, 64)
  spriteCache.set(color, c)
  return c
}

function rand(seed: number) {
  // mulberry32: well-mixed even for neighbouring seeds
  let a = (seed * 2654435761) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// --- INFINITE LIGHTS: flying through hanging garlands ---
const lightsPts: { x: number; y: number; z: number; gold: boolean; ph: number }[] = []
{
  const r = rand(7)
  for (let g = 0; g < 46; g++) {
    const cx = (r() - 0.5) * 40, cy = (r() - 0.5) * 22, cz = r() * 60
    const L = 6 + r() * 12, sag = 1 + r() * 3, rot = r() * Math.PI
    const gold = r() < 0.5
    const n = 22
    for (let i = 0; i <= n; i++) {
      const u = i / n
      const x = (u - 0.5) * L
      const y = -sag * (1 - (2 * u - 1) ** 2)
      lightsPts.push({ x: cx + x * Math.cos(rot), y: cy + y, z: cz + x * Math.sin(rot), gold: r() < 0.15 ? !gold : gold, ph: r() * 6.28 })
    }
  }
}
const drawLights: Draw = (ctx, w, h, t, hover) => {
  ctx.globalCompositeOperation = 'lighter'
  const f = h * 0.9
  const travel = (t * (2.2 + hover * 2)) % 60
  for (const p of lightsPts) {
    let z = p.z - travel
    if (z < 0.5) z += 60
    const sx = w / 2 + (p.x / z) * f
    const sy = h / 2 + (p.y / z) * f
    if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) continue
    const fade = Math.min(1, (60 - z) / 18) * Math.min(1, z / 2)
    const s = Math.max(3, (2.6 / z) * f * 0.12)
    const a = fade * (0.75 + 0.25 * Math.sin(t * 0.8 + p.ph))
    ctx.globalAlpha = Math.max(0, a)
    const img = glow(p.gold ? 'rgba(255,170,70,1)' : 'rgba(200,225,255,1)')
    ctx.drawImage(img, sx - s, sy - s, s * 2, s * 2)
  }
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
}

// --- FIREFLY LAKE ---
const flies = Array.from({ length: 90 }, (_, i) => {
  const r = rand(100 + i)
  return { x: (r() - 0.5) * 30, y: 0.3 + r() * 3, z: 3 + r() * 30, a: r() * 6.28, b: r() * 6.28, s: 0.5 + r() }
})
const lotusP = Array.from({ length: 22 }, (_, i) => {
  const r = rand(300 + i)
  return { x: (r() - 0.5) * 26, z: 4 + r() * 26, s: 0.6 + r() * 0.6 }
})
const drawLake: Draw = (ctx, w, h, t, hover) => {
  const hor = h * 0.42
  const f = h * 0.9
  const camY = 1.6
  // sky
  const sky = ctx.createLinearGradient(0, 0, 0, hor)
  sky.addColorStop(0, '#000003')
  sky.addColorStop(1, '#03060d')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, hor)
  ctx.fillStyle = '#010205'
  ctx.fillRect(0, hor, w, h - hor)
  // moon + path
  const mx = w * 0.56, my = hor - h * 0.2, mr = h * 0.06
  ctx.globalCompositeOperation = 'lighter'
  const halo = ctx.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 5)
  halo.addColorStop(0, 'rgba(150,170,230,0.22)')
  halo.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = halo
  ctx.fillRect(mx - mr * 5, my - mr * 5, mr * 10, mr * 10)
  ctx.fillStyle = 'rgba(240,238,228,0.95)'
  ctx.beginPath()
  ctx.arc(mx, my, mr, 0, Math.PI * 2)
  ctx.fill()
  for (let y = hor + 1; y < h; y += 2) {
    const k = (y - hor) / (h - hor)
    const wob = Math.sin(y * 0.45 + t * 1.6) * (2 + k * 8) + Math.sin(y * 0.13 - t) * 3
    const wid = 2 + k * w * 0.11
    ctx.fillStyle = `rgba(200,210,240,${0.05 + 0.25 * (1 - k) * (0.6 + 0.4 * Math.sin(y * 1.7 + t * 3))})`
    ctx.fillRect(mx - wid / 2 + wob, y, wid * (0.3 + 0.7 * Math.abs(Math.sin(y * 0.7 + t))), 1)
  }
  ctx.globalCompositeOperation = 'source-over'
  // lotus silhouettes
  for (const l of lotusP) {
    const sx = w / 2 + (l.x / l.z) * f
    const sy = hor + (camY / l.z) * f
    const s = (l.s / l.z) * f * 0.35
    ctx.fillStyle = 'rgba(12,26,16,0.9)'
    ctx.beginPath()
    ctx.ellipse(sx, sy, s * 1.6, s * 0.35, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(200,150,175,0.55)'
    ctx.beginPath()
    ctx.ellipse(sx, sy - s * 0.35, s * 0.6, s * 0.45, 0, Math.PI, 0)
    ctx.fill()
  }
  // fireflies with reflections
  ctx.globalCompositeOperation = 'lighter'
  const img = glow('rgba(190,255,90,1)')
  for (const p of flies) {
    const x = p.x + Math.sin(t * 0.3 * p.s + p.a) * 1.5
    const y = p.y + Math.sin(t * 0.5 * p.s + p.b) * 0.4
    const z = p.z
    const blink = Math.pow(0.5 + 0.5 * Math.sin(t * (0.8 + p.s) + p.a * 3), 2)
    const sx = w / 2 + (x / z) * f
    const sy = hor + ((camY - y) / z) * f
    const ry = hor + ((camY + y) / z) * f
    const s = Math.max(2.5, (0.25 / z) * f)
    ctx.globalAlpha = blink * (0.7 + hover * 0.3)
    ctx.drawImage(img, sx - s, sy - s, s * 2, s * 2)
    ctx.globalAlpha = blink * 0.25
    ctx.drawImage(img, sx - s, ry - s, s * 2, s * 2)
  }
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
}

// --- MIRROR UNIVERSE ---
const stars = Array.from({ length: 260 }, (_, i) => {
  const r = rand(900 + i)
  return { x: r(), y: Math.pow(r(), 1.3), m: Math.pow(r(), 3), p: r() * 6.28 }
})
const drawMirror: Draw = (ctx, w, h, t, hover) => {
  const hor = h * 0.5
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, '#000002')
  g.addColorStop(0.5, '#060b1a')
  g.addColorStop(1, '#000002')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'lighter'
  // nebula glow
  const neb = ctx.createRadialGradient(w * 0.3, hor * 0.45, 0, w * 0.3, hor * 0.45, w * 0.35)
  neb.addColorStop(0, 'rgba(80,40,120,0.18)')
  neb.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = neb
  ctx.fillRect(0, 0, w, hor)
  const nebR = ctx.createRadialGradient(w * 0.3, h - hor * 0.45, 0, w * 0.3, h - hor * 0.45, w * 0.35)
  nebR.addColorStop(0, 'rgba(80,40,120,0.12)')
  nebR.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = nebR
  ctx.fillRect(0, hor, w, hor)
  const drift = t * 3
  for (const s of stars) {
    const x = ((s.x * w + drift * (0.3 + s.y)) % w + w) % w
    const y = hor - s.y * hor * 0.98
    const a = (0.25 + s.m * 0.75) * (0.85 + 0.15 * Math.sin(t + s.p))
    const size = 0.7 + s.m * 1.6
    ctx.fillStyle = `rgba(220,230,255,${a})`
    ctx.fillRect(x, y, size, size)
    const ry = h - y + Math.sin(t * 1.3 + x * 0.05) * (0.6 + hover)
    const rx = x + Math.sin(t * 0.9 + y * 0.2) * (0.5 + hover)
    ctx.fillStyle = `rgba(220,230,255,${a * 0.55})`
    ctx.fillRect(rx, ry, size, size)
  }
  const mx = w * 0.72, my = hor * 0.45, mr = h * 0.07
  for (const [yy, al] of [[my, 1], [h - my, 0.6]] as const) {
    const halo = ctx.createRadialGradient(mx, yy, mr, mx, yy, mr * 4)
    halo.addColorStop(0, `rgba(150,170,230,${0.2 * al})`)
    halo.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = halo
    ctx.fillRect(mx - mr * 4, yy - mr * 4, mr * 8, mr * 8)
    ctx.fillStyle = `rgba(240,238,228,${0.92 * al})`
    ctx.beginPath()
    ctx.arc(mx, yy, mr, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalCompositeOperation = 'source-over'
  const hz = ctx.createLinearGradient(0, hor - h * 0.06, 0, hor + h * 0.06)
  hz.addColorStop(0, 'rgba(6,10,22,0)')
  hz.addColorStop(0.5, 'rgba(10,16,32,0.9)')
  hz.addColorStop(1, 'rgba(6,10,22,0)')
  ctx.fillStyle = hz
  ctx.fillRect(0, hor - h * 0.06, w, h * 0.12)
}

// --- INFINITE NEON: rows of colourful garlands converging to the centre ---
const NEON = ['rgba(140,30,255,1)', 'rgba(255,40,150,1)', 'rgba(255,30,30,1)', 'rgba(255,110,20,1)', 'rgba(255,200,40,1)', 'rgba(20,255,100,1)', 'rgba(20,230,220,1)', 'rgba(40,90,255,1)']
const neonRows = (() => {
  const r = rand(55)
  const rows: { x: number; y: number; c: number; mode: number }[] = []
  for (let gx = 0; gx < 6; gx++)
    for (let gy = -4; gy < 4; gy++) {
      if (r() < 0.2) continue
      const x = 2 + gx * 3.2 + r() * 0.8
      const y = gy * 3 + 1.4 + r()
      const c = Math.floor(r() * 8)
      const mode = r()
      rows.push({ x, y, c, mode }, { x: -x, y, c, mode })
    }
  return rows
})()
const drawNeon: Draw = (ctx, w, h, t, hover) => {
  ctx.globalCompositeOperation = 'lighter'
  const f = h * 0.55
  const travel = (t * (3 + hover * 3)) % 1.5
  for (const row of neonRows) {
    for (let i = 0; i < 40; i++) {
      const z = 1 + i * 1.5 - travel
      if (z < 0.6) continue
      const sx = w / 2 + (row.x / z) * f
      const sy = h / 2 + ((row.y - 0.25 * Math.abs(Math.sin(i * 0.9))) / z) * f
      if (sx < -10 || sx > w + 10 || sy < -10 || sy > h + 10) continue
      const ci = row.mode < 0.4 ? row.c : row.mode < 0.7 ? (row.c + (i % 2)) % 8 : (row.c + Math.floor(i / 3)) % 8
      const wave = 0.5 + 0.5 * Math.sin(i * 0.6 - t * 2 + row.c)
      const s = Math.max(1.6, (0.5 / z) * f * 0.35)
      ctx.globalAlpha = (0.35 + 0.65 * wave * wave) * Math.min(1, (60 - z) / 30)
      ctx.drawImage(glow(NEON[ci]), sx - s, sy - s, s * 2, s * 2)
    }
  }
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
}

// --- ENCHANTED FOREST: three glowing trees with falling particles ---
const forestTrees = [
  { x: 0.2, col: 'rgba(255,205,110,1)', halo: 'rgba(255,190,90,', n: 70, spread: 0.13 },
  { x: 0.5, col: 'rgba(255,140,200,1)', halo: 'rgba(230,120,210,', n: 55, spread: 0.1 },
  { x: 0.8, col: 'rgba(255,150,190,1)', halo: 'rgba(255,110,170,', n: 90, spread: 0.16 },
].map((tr, ti) => {
  const r = rand(700 + ti)
  const dots = Array.from({ length: tr.n }, () => {
    const a = r() * Math.PI * 2
    const d = Math.sqrt(r())
    return { dx: Math.cos(a) * d * tr.spread, dy: Math.sin(a) * d * tr.spread * 0.7, p: r() * 6.28 }
  })
  const fall = Array.from({ length: 26 }, () => ({ dx: (r() - 0.5) * tr.spread * 2, ph: r(), sp: 0.5 + r() }))
  return { ...tr, dots, fall }
})
const drawForest: Draw = (ctx, w, h, t, hover) => {
  for (const tr of forestTrees) {
    const cx = tr.x * w, cy = h * 0.38
    ctx.globalCompositeOperation = 'lighter'
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, w * tr.spread * 1.6)
    g.addColorStop(0, tr.halo + (0.22 + hover * 0.1) + ')')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(cx - w * 0.3, cy - w * 0.3, w * 0.6, w * 0.6)
    ctx.globalCompositeOperation = 'source-over'
    ctx.strokeStyle = 'rgba(30,22,26,1)'
    ctx.lineWidth = Math.max(2, w * 0.012)
    ctx.beginPath()
    ctx.moveTo(cx, h * 0.82)
    ctx.quadraticCurveTo(cx + w * 0.02, h * 0.6, cx, cy + h * 0.05)
    ctx.stroke()
    ctx.globalCompositeOperation = 'lighter'
    const img = glow(tr.col)
    for (const d of tr.dots) {
      const s = 2.4
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t * 1.2 + d.p)
      ctx.drawImage(img, cx + d.dx * w - s, cy + d.dy * w - s, s * 2, s * 2)
    }
    for (const p of tr.fall) {
      const k = (t * 0.06 * p.sp + p.ph) % 1
      const x = cx + p.dx * w + Math.sin(t * p.sp + p.ph * 9) * 6
      const y = cy + k * h * 0.6
      ctx.globalAlpha = Math.sin(k * Math.PI) * 0.9
      ctx.drawImage(img, x - 2, y - 2, 4, 4)
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }
}

// --- INFINITE LANTERNS: hanging red lanterns and sky lanterns rising ---
const hangs = Array.from({ length: 9 }, (_, i) => {
  const r = rand(1300 + i)
  return { x: r(), y: 0.15 + r() * 0.45, s: 0.6 + r() * 0.6, ph: r() * 6.28 }
})
const rising = Array.from({ length: 70 }, (_, i) => {
  const r = rand(1500 + i)
  return { x: r(), ph: r(), sp: 0.5 + r(), s: 0.3 + r() * r() }
})
const drawLanterns: Draw = (ctx, w, h, t, hover) => {
  ctx.globalCompositeOperation = 'lighter'
  const img = glow('rgba(255,140,50,1)')
  for (const p of rising) {
    const k = (p.ph + t * 0.025 * p.sp * (1 + hover)) % 1
    const x = p.x * w + Math.sin(t * 0.4 + p.ph * 9) * 4
    const y = h * (1.05 - k * 1.15)
    const s = 2 + p.s * 7
    ctx.globalAlpha = Math.sin(k * Math.PI) * (0.4 + p.s)
    ctx.drawImage(img, x - s, y - s, s * 2, s * 2)
  }
  ctx.globalAlpha = 1
  for (const l of hangs) {
    const sw = Math.sin(t * 0.8 + l.ph) * 0.05
    const cx = l.x * w + sw * 30
    const cy = l.y * h
    const rw = h * 0.07 * l.s, rh = h * 0.06 * l.s
    ctx.globalCompositeOperation = 'lighter'
    const hg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rw * 3)
    hg.addColorStop(0, 'rgba(255,60,20,0.35)')
    hg.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = hg
    ctx.fillRect(cx - rw * 3, cy - rw * 3, rw * 6, rw * 6)
    ctx.globalCompositeOperation = 'source-over'
    const body = ctx.createRadialGradient(cx - rw * 0.2, cy, 0, cx, cy, rw)
    body.addColorStop(0, 'rgba(255,170,90,1)')
    body.addColorStop(0.5, 'rgba(240,40,20,1)')
    body.addColorStop(1, 'rgba(120,10,5,1)')
    ctx.fillStyle = body
    ctx.beginPath()
    ctx.ellipse(cx, cy, rw, rh, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(230,170,60,1)'
    ctx.fillRect(cx - rw * 0.4, cy - rh - 2, rw * 0.8, 3)
    ctx.fillRect(cx - rw * 0.4, cy + rh - 1, rw * 0.8, 3)
    ctx.strokeStyle = 'rgba(220,40,30,0.9)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(cx, cy + rh + 2)
    ctx.lineTo(cx + sw * 20, cy + rh + rh * 1.2)
    ctx.stroke()
  }
  ctx.globalCompositeOperation = 'source-over'
}

// --- THE CHANDELIER HALL: chandeliers, strings of old bulbs and dust ---
const hallChand = [
  { x: 0.22, y: 0.32, s: 1.0, ph: 0.3 },
  { x: 0.62, y: 0.22, s: 0.7, ph: 1.7 },
  { x: 0.84, y: 0.45, s: 0.5, ph: 2.9 },
]
const hallBulbs = (() => {
  const r = rand(2100)
  const out: { x: number; y: number; c: string; p: number }[] = []
  const cols = ['rgba(255,180,70,1)', 'rgba(255,40,30,1)', 'rgba(60,110,255,1)', 'rgba(40,220,90,1)', 'rgba(255,110,30,1)']
  for (let s = 0; s < 3; s++) {
    const y0 = 0.55 + s * 0.14, sag = 0.05 + r() * 0.05
    for (let i = 0; i <= 14; i++) {
      const u = i / 14
      out.push({ x: u, y: y0 + sag * (1 - (2 * u - 1) ** 2), c: cols[Math.floor(r() * cols.length)], p: r() * 6.28 })
    }
  }
  return out
})()
const drawHall: Draw = (ctx, w, h, t, hover) => {
  ctx.globalCompositeOperation = 'lighter'
  for (const c of hallChand) {
    const sw = Math.sin(t * 0.6 + c.ph) * 0.01
    const cx = (c.x + sw) * w, cy = c.y * h, R = h * 0.16 * c.s
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 2.4)
    g.addColorStop(0, `rgba(255,170,90,${0.25 + hover * 0.1})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(cx - R * 2.4, cy - R * 2.4, R * 4.8, R * 4.8)
    const cone = ctx.createLinearGradient(cx, cy, cx, cy + R * 3)
    cone.addColorStop(0, 'rgba(255,190,120,0.12)')
    cone.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = cone
    ctx.beginPath()
    ctx.moveTo(cx - R * 0.3, cy)
    ctx.lineTo(cx + R * 0.3, cy)
    ctx.lineTo(cx + R * 1.4, cy + R * 3)
    ctx.lineTo(cx - R * 1.4, cy + R * 3)
    ctx.fill()
    const img = glow('rgba(255,170,80,1)')
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      const bx = cx + Math.cos(a) * R, by = cy + Math.sin(a) * R * 0.25
      const s = 4 * c.s + 2
      ctx.globalAlpha = 0.8 + 0.2 * Math.sin(t * 5 + i)
      ctx.drawImage(img, bx - s, by - s, s * 2, s * 2)
    }
    ctx.globalAlpha = 1
  }
  for (const b of hallBulbs) {
    const blink = Math.sin(t * 0.9 + b.p) > 0.97 ? 0.2 : 1
    ctx.globalAlpha = (0.55 + 0.45 * Math.sin(t * 0.7 + b.p)) * blink
    const s = 5
    ctx.drawImage(glow(b.c), b.x * w - s, b.y * h - s, s * 2, s * 2)
  }
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
}

// --- WINTER DREAMS: moonlit snow, firs, warm lanterns and falling snow ---
const winterFlakes = (() => {
  const r = rand(808)
  return Array.from({ length: 140 }, () => ({ x: r(), y: r(), s: 0.5 + r() * 1.6, v: 0.04 + r() * 0.06, p: r() * 6.28 }))
})()
const winterFirs = (() => {
  const r = rand(909)
  return Array.from({ length: 9 }, (_, i) => ({ x: (i + 0.2 + r() * 0.6) / 9, s: 0.5 + r() * 0.6 })).sort((a, b) => a.s - b.s)
})()
const winterLamps = [
  { x: 0.3, y: 0.66, s: 1 },
  { x: 0.71, y: 0.6, s: 0.7 },
  { x: 0.52, y: 0.57, s: 0.5 },
]
const drawWinter: Draw = (ctx, w, h, t, hover) => {
  const sky = ctx.createLinearGradient(0, 0, 0, h)
  sky.addColorStop(0, '#01030b')
  sky.addColorStop(0.62, '#0d1628')
  sky.addColorStop(1, '#0d1628')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  // moon
  const mx = w * 0.74, my = h * 0.2, mr = h * 0.06
  const mg = ctx.createRadialGradient(mx, my, 0, mx, my, mr * 6)
  mg.addColorStop(0, 'rgba(170,190,240,0.35)')
  mg.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = mg
  ctx.fillRect(mx - mr * 6, my - mr * 6, mr * 12, mr * 12)
  ctx.fillStyle = '#f2efe6'
  ctx.beginPath()
  ctx.arc(mx, my, mr, 0, Math.PI * 2)
  ctx.fill()
  // snowy hills
  const horizon = h * 0.62
  const gr = ctx.createLinearGradient(0, horizon, 0, h)
  gr.addColorStop(0, '#5d6b86')
  gr.addColorStop(1, '#b9c4d8')
  ctx.fillStyle = gr
  ctx.beginPath()
  ctx.moveTo(0, h)
  for (let i = 0; i <= 20; i++) ctx.lineTo((i / 20) * w, horizon + Math.sin(i * 0.7) * h * 0.015)
  ctx.lineTo(w, h)
  ctx.fill()
  // firs with snow
  for (const f of winterFirs) {
    const bx = f.x * w, by = horizon + h * 0.03 * f.s, H = h * 0.38 * f.s, W = H * 0.28
    for (let k = 0; k < 4; k++) {
      const y0 = by - (H * k) / 4.5, ww = W * (1 - k / 4.6)
      ctx.fillStyle = `rgba(${6 + f.s * 6},${14 + f.s * 8},${18 + f.s * 10},1)`
      ctx.beginPath()
      ctx.moveTo(bx - ww, y0)
      ctx.lineTo(bx, y0 - H * 0.36)
      ctx.lineTo(bx + ww, y0)
      ctx.fill()
      ctx.fillStyle = `rgba(215,225,240,${0.5 + f.s * 0.3})`
      ctx.beginPath()
      ctx.moveTo(bx - ww * 0.55, y0 - H * 0.16)
      ctx.lineTo(bx, y0 - H * 0.36)
      ctx.lineTo(bx + ww * 0.3, y0 - H * 0.2)
      ctx.fill()
    }
  }
  // lanterns: post, warm glow and a pool of light on the snow
  ctx.globalCompositeOperation = 'lighter'
  for (const l of winterLamps) {
    const lx = l.x * w, ly = l.y * h, s = l.s
    const fl = 0.9 + 0.1 * Math.sin(t * 7 + l.x * 20)
    const pool = ctx.createRadialGradient(lx, ly + h * 0.12 * s, 0, lx, ly + h * 0.12 * s, h * 0.18 * s)
    pool.addColorStop(0, `rgba(255,160,70,${0.32 * fl})`)
    pool.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = pool
    ctx.fillRect(lx - h * 0.3, ly - h * 0.1, h * 0.6, h * 0.5)
    const sz = (10 + hover * 4) * s * fl
    ctx.drawImage(glow('rgba(255,170,80,1)'), lx - sz * 2, ly - sz * 2, sz * 4, sz * 4)
  }
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = '#05070b'
  for (const l of winterLamps) {
    const lx = l.x * w, ly = l.y * h, s = l.s
    ctx.fillRect(lx - 1, ly + 5 * s, 2, h * 0.12 * s)
  }
  // falling snow
  ctx.fillStyle = 'rgba(235,240,255,0.85)'
  for (const f of winterFlakes) {
    const y = ((f.y + t * f.v) % 1) * h
    const x = ((f.x + Math.sin(t * 0.8 + f.p) * 0.01 + t * 0.006) % 1) * w
    ctx.beginPath()
    ctx.arc(x, y, f.s, 0, Math.PI * 2)
    ctx.fill()
  }
}

// --- THE VOID: nothing to see; only faint rings of sound pass through the dark ---
const drawVoid: Draw = (ctx, w, h, t, hover) => {
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)
  const cx = w / 2, cy = h / 2
  ctx.lineWidth = 1
  for (let i = 0; i < 4; i++) {
    const k = ((t * 0.12 + i / 4) % 1)
    const a = (1 - k) * (0.05 + hover * 0.06)
    ctx.strokeStyle = `rgba(150,160,175,${a})`
    ctx.beginPath()
    ctx.arc(cx + Math.sin(t * 0.3 + i) * w * 0.12, cy, k * h * 0.55, 0, Math.PI * 2)
    ctx.stroke()
  }
}

// --- ARCANE ABYSS: a rune circle, a ribbon of light and a spell flying into the dark ---
const drawArcane: Draw = (ctx, w, h, t, hover) => {
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)
  const cx = w / 2, cy = h * 0.74
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(1, 0.32)
  ctx.rotate(t * 0.12)
  ctx.strokeStyle = 'rgba(155,92,255,0.55)'
  ctx.lineWidth = 1.5
  for (const r of [h * 0.42, h * 0.33, h * 0.1]) {
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2
    if ((i * 7) % 3 === 0) continue
    ctx.beginPath()
    ctx.moveTo(Math.cos(a) * h * 0.33, Math.sin(a) * h * 0.33)
    ctx.lineTo(Math.cos(a) * h * 0.42, Math.sin(a) * h * 0.42)
    ctx.stroke()
  }
  ctx.beginPath()
  for (let i = 0; i <= 5; i++) {
    const a = (i / 5) * Math.PI * 4
    ctx.lineTo(Math.cos(a) * h * 0.33, Math.sin(a) * h * 0.33)
  }
  ctx.stroke()
  ctx.restore()
  ctx.globalCompositeOperation = 'lighter'
  // the wand ribbon
  ctx.lineCap = 'round'
  for (let k = 0; k < 2; k++) {
    ctx.strokeStyle = k ? 'rgba(255,255,255,0.8)' : 'rgba(170,110,255,0.5)'
    ctx.lineWidth = k ? 1.5 : 6
    ctx.beginPath()
    for (let i = 0; i <= 30; i++) {
      const u = i / 30
      const x = w * (0.2 + 0.5 * u) + Math.sin(t * 2 + u * 5) * 8
      const y = h * (0.55 - 0.2 * Math.sin(u * 3 + t * 1.3))
      if (i) ctx.lineTo(x, y)
      else ctx.moveTo(x, y)
    }
    ctx.stroke()
  }
  // a spell flying away
  const u = (t * 0.45) % 1
  const sx = w * (0.62 + 0.15 * u), sy = h * (0.5 - 0.3 * u)
  const sz = (12 + hover * 6) * (1 - u * 0.7)
  ctx.drawImage(glow('rgba(190,130,255,1)'), sx - sz * 2, sy - sz * 2, sz * 4, sz * 4)
  ctx.drawImage(glow('rgba(255,255,255,1)'), sx - sz * 0.6, sy - sz * 0.6, sz * 1.2, sz * 1.2)
  ctx.globalCompositeOperation = 'source-over'
}

// --- ECHOES: ghost lights with long contrails ---
const echoGhosts = (() => {
  const r = rand(1111)
  const cols = ['106,168,255', '255,179,71', '255,126,182', '159,232,240', '198,255,90', '232,246,255']
  return Array.from({ length: 9 }, (_, i) => ({ c: cols[i % cols.length], y: 0.2 + r() * 0.6, s: 0.3 + r() * 1.2, ph: r() * 6.28, sz: 0.5 + r() * 1.5, amp: 0.02 + r() * 0.08 }))
})()
const drawEchoes: Draw = (ctx, w, h, t, hover) => {
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  for (const g of echoGhosts) {
    const head = ((t * g.s * 0.12 + g.ph) % 1.4) - 0.2
    const pos = (u: number) => [w * (head - u * 0.35 * g.s), h * (g.y + Math.sin((head - u * 0.35 * g.s) * 9 + g.ph) * g.amp)]
    for (let i = 0; i < 24; i++) {
      const [x0, y0] = pos(i / 24)
      const [x1, y1] = pos((i + 1) / 24)
      ctx.strokeStyle = `rgba(${g.c},${0.45 * (1 - i / 24)})`
      ctx.lineWidth = 0.8 + (i / 24) * 3
      ctx.beginPath()
      ctx.moveTo(x0, y0)
      ctx.lineTo(x1, y1)
      ctx.stroke()
    }
    const [hx, hy] = pos(0)
    const sz = (3 + hover * 2) * g.sz
    ctx.drawImage(glow(`rgba(${g.c},1)`), hx - sz * 2, hy - sz * 2, sz * 4, sz * 4)
  }
  ctx.globalCompositeOperation = 'source-over'
}

// --- DEEP OCEAN: a calm night sea under an endless starry sky ---
const oceanStars = (() => {
  const r = rand(1212)
  return Array.from({ length: 70 }, () => ({ x: r(), y: r() * 0.55, s: 0.3 + r() * 1.1, p: r() * 6.28 }))
})()
const drawOcean: Draw = (ctx, w, h, t, hover) => {
  const hz = h * 0.58
  const sky = ctx.createLinearGradient(0, 0, 0, hz)
  sky.addColorStop(0, '#01030a')
  sky.addColorStop(0.7, '#061528')
  sky.addColorStop(1, '#123a56')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, hz)
  const sea = ctx.createLinearGradient(0, hz, 0, h)
  sea.addColorStop(0, '#0d2c44')
  sea.addColorStop(0.25, '#06121f')
  sea.addColorStop(1, '#010309')
  ctx.fillStyle = sea
  ctx.fillRect(0, hz, w, h - hz)
  ctx.globalCompositeOperation = 'lighter'
  for (const s of oceanStars) {
    const a = 0.4 + 0.4 * Math.sin(t * 1.3 + s.p)
    ctx.fillStyle = `rgba(220,232,255,${a})`
    ctx.fillRect(s.x * w, s.y * h, s.s, s.s)
  }
  // a faint nebula and the horizon glow
  const neb = ctx.createRadialGradient(w * 0.3, h * 0.2, 0, w * 0.3, h * 0.2, w * 0.4)
  neb.addColorStop(0, 'rgba(40,90,140,0.25)')
  neb.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = neb
  ctx.fillRect(0, 0, w, hz)
  // swell lines catching the light
  ctx.lineWidth = 1
  for (let i = 0; i < 9; i++) {
    const y0 = hz + Math.pow(i / 9, 1.6) * (h - hz)
    ctx.strokeStyle = `rgba(120,190,230,${0.12 - i * 0.01})`
    ctx.beginPath()
    for (let x = 0; x <= w; x += 6) {
      const y = y0 + Math.sin(x * 0.03 * (1 + i * 0.2) + t * 0.8 + i) * (1 + i * 0.5)
      if (x) ctx.lineTo(x, y)
      else ctx.moveTo(x, y)
    }
    ctx.stroke()
  }
  // bioluminescent plankton and a high beacon
  for (let i = 0; i < 24; i++) {
    const x = ((i * 0.618 + t * 0.01) % 1) * w
    const y = hz + ((i * 0.37) % 1) * (h - hz) * 0.9 + 6
    const a = 0.3 + 0.3 * Math.sin(t * 2 + i)
    ctx.fillStyle = `rgba(56,224,208,${a})`
    ctx.fillRect(x, y, 1.6, 1.6)
  }
  const bx = w * 0.72, by = h * 0.24 + Math.sin(t * 0.4) * 3
  const sz = 9 + hover * 4
  ctx.drawImage(glow('rgba(120,240,230,1)'), bx - sz * 2, by - sz * 2, sz * 4, sz * 4)
  ctx.globalCompositeOperation = 'source-over'
}

export const PREVIEWS: Record<WorldId, Draw> = { ocean: drawOcean, echoes: drawEchoes, arcane: drawArcane, void: drawVoid, lights: drawLights, lake: drawLake, mirror: drawMirror, neon: drawNeon, forest: drawForest, lanterns: drawLanterns, hall: drawHall, winter: drawWinter }
