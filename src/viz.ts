import { eqCurveDb } from './dsp'
import { BANDS, type EqState, type FocusEq, type ViewMode } from './types'

export interface VizModel {
  focus: FocusEq
  view: ViewMode
  eq1: EqState
  eq2: EqState
  selectedBand: number | null
  sampleRate: number
}

const F_MIN = 50
const F_MAX = 12800
const DB_MAX = 18

export function drawViz(canvas: HTMLCanvasElement, model: VizModel): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const rect = canvas.getBoundingClientRect()
  const width = Math.max(1, Math.round(rect.width * dpr))
  const height = Math.max(1, Math.round(rect.height * dpr))
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, width, height)
  const geo = geometry(width, height)
  drawGrid(ctx, geo)
  const focused = model.focus === 1 ? model.eq1 : model.eq2
  const other = model.focus === 1 ? model.eq2 : model.eq1
  if (model.view === 'stack') {
    drawBars(ctx, geo, other.bands, model.focus === 1 ? '#ffb020' : '#3ee6a0', 0.28, model.selectedBand, false)
  }
  drawBars(
    ctx,
    geo,
    focused.bands,
    model.focus === 1 ? '#3ee6a0' : '#ffb020',
    focused.enabled ? 0.9 : 0.35,
    model.selectedBand,
    true,
  )
  if (model.view === 'stack') {
    strokeCurve(ctx, geo, model.eq1, model.sampleRate, '#3ee6a0', 1.6 * dpr, model.eq1.enabled ? 0.95 : 0.35, !model.eq1.enabled)
    strokeCurve(ctx, geo, model.eq2, model.sampleRate, '#ffb020', 1.6 * dpr, model.eq2.enabled ? 0.95 : 0.35, !model.eq2.enabled)
    strokeSum(ctx, geo, model, 2.1 * dpr)
    drawLegend(ctx, geo, dpr)
  } else {
    strokeCurve(
      ctx,
      geo,
      focused,
      model.sampleRate,
      model.focus === 1 ? '#7dffe0' : '#ffd27a',
      2 * dpr,
      1,
      false,
    )
  }
  drawLabels(ctx, geo, model.selectedBand, dpr)
  if (model.view === 'focus' && !focused.enabled) {
    ctx.save()
    ctx.fillStyle = 'rgba(255, 90, 70, 0.85)'
    ctx.font = `700 ${Math.round(13 * dpr)}px ui-monospace, monospace`
    ctx.textAlign = 'center'
    ctx.fillText('BYPASS', geo.left + geo.plotW / 2, geo.top + 16 * dpr)
    ctx.restore()
  }
}

export function bandAt(canvas: HTMLCanvasElement, clientX: number, clientY: number): number | null {
  const rect = canvas.getBoundingClientRect()
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null
  const dpr = canvas.width / Math.max(1, rect.width)
  const x = (clientX - rect.left) * dpr
  const geo = geometry(canvas.width, canvas.height)
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < BANDS.length; i++) {
    const dist = Math.abs(x - geo.xOf(BANDS[i].hz))
    if (dist < bestDist) {
      bestDist = dist
      best = i
    }
  }
  return best
}

interface Geo {
  left: number
  top: number
  plotW: number
  plotH: number
  width: number
  height: number
  xOf: (freq: number) => number
  yOf: (db: number) => number
}

function geometry(width: number, height: number): Geo {
  const left = Math.round(width * 0.07)
  const right = Math.round(width * 0.02)
  const top = Math.round(height * 0.06)
  const bottom = Math.round(height * 0.16)
  const plotW = width - left - right
  const plotH = height - top - bottom
  const logMin = Math.log(F_MIN)
  const logMax = Math.log(F_MAX)
  return {
    left,
    top,
    plotW,
    plotH,
    width,
    height,
    xOf: (freq) => left + ((Math.log(freq) - logMin) / (logMax - logMin)) * plotW,
    yOf: (db) => top + ((DB_MAX - db) / (DB_MAX * 2)) * plotH,
  }
}

function drawGrid(ctx: CanvasRenderingContext2D, geo: Geo): void {
  ctx.save()
  ctx.lineWidth = 1
  for (const db of [15, 6, 0, -6, -15]) {
    const y = geo.yOf(db)
    ctx.strokeStyle = db === 0 ? 'rgba(180, 255, 210, 0.45)' : 'rgba(80, 160, 120, 0.22)'
    ctx.beginPath()
    ctx.moveTo(geo.left, y)
    ctx.lineTo(geo.left + geo.plotW, y)
    ctx.stroke()
    ctx.fillStyle = 'rgba(170, 220, 190, 0.55)'
    ctx.font = `${Math.max(9, Math.round(geo.width / 48))}px ui-monospace, monospace`
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.fillText(db > 0 ? `+${db}` : `${db}`, geo.left - 4, y)
  }
  ctx.restore()
}

function drawBars(
  ctx: CanvasRenderingContext2D,
  geo: Geo,
  bands: number[],
  color: string,
  alpha: number,
  selected: number | null,
  markSelected: boolean,
): void {
  const gap = geo.xOf(200) - geo.xOf(100)
  const barW = Math.max(4, gap * (markSelected ? 0.34 : 0.16))
  const zero = geo.yOf(0)
  ctx.save()
  ctx.globalAlpha = alpha
  bands.forEach((db, index) => {
    const x = geo.xOf(BANDS[index].hz)
    const y = geo.yOf(db)
    const top = Math.min(zero, y)
    const h = Math.max(1, Math.abs(y - zero))
    if (markSelected && selected === index) {
      ctx.fillStyle = 'rgba(232, 255, 244, 0.08)'
      ctx.fillRect(x - gap * 0.45, geo.top, gap * 0.9, geo.plotH)
    }
    ctx.fillStyle = markSelected && selected === index ? '#f4fff8' : color
    ctx.fillRect(x - barW / 2, top, barW, h)
  })
  ctx.restore()
}

function strokeCurve(
  ctx: CanvasRenderingContext2D,
  geo: Geo,
  eq: EqState,
  sampleRate: number,
  color: string,
  width: number,
  alpha: number,
  dashed: boolean,
): void {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.beginPath()
  const steps = 160
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const freq = F_MIN * Math.pow(F_MAX / F_MIN, t)
    const db = Math.max(-DB_MAX, Math.min(DB_MAX, eqCurveDb(eq.bands, freq, sampleRate)))
    const x = geo.xOf(freq)
    const y = geo.yOf(db)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.setLineDash(dashed ? [5, 4] : [])
  ctx.shadowColor = color
  ctx.shadowBlur = dashed ? 0 : 8
  ctx.stroke()
  ctx.restore()
}

function strokeSum(ctx: CanvasRenderingContext2D, geo: Geo, model: VizModel, width: number): void {
  ctx.save()
  ctx.beginPath()
  const steps = 160
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const freq = F_MIN * Math.pow(F_MAX / F_MIN, t)
    let db = 0
    if (model.eq1.enabled) db += eqCurveDb(model.eq1.bands, freq, model.sampleRate)
    if (model.eq2.enabled) db += eqCurveDb(model.eq2.bands, freq, model.sampleRate)
    db = Math.max(-DB_MAX, Math.min(DB_MAX, db))
    const x = geo.xOf(freq)
    const y = geo.yOf(db)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.strokeStyle = 'rgba(244, 247, 251, 0.92)'
  ctx.lineWidth = width
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.restore()
}

function drawLegend(ctx: CanvasRenderingContext2D, geo: Geo, dpr: number): void {
  const items: [string, string][] = [
    ['#3ee6a0', 'EQ1'],
    ['#ffb020', 'EQ2'],
    ['#f4f7fb', 'SUM'],
  ]
  ctx.save()
  ctx.font = `${Math.max(9, Math.round(10 * dpr))}px ui-monospace, monospace`
  ctx.textBaseline = 'middle'
  let x = geo.left + 4
  const y = geo.top + 8 * dpr
  for (const [color, label] of items) {
    ctx.strokeStyle = color
    ctx.lineWidth = 2 * dpr
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + 12 * dpr, y)
    ctx.stroke()
    ctx.fillStyle = 'rgba(220, 255, 236, 0.8)'
    ctx.textAlign = 'left'
    ctx.fillText(label, x + 15 * dpr, y)
    x += 46 * dpr
  }
  ctx.restore()
}

/** Compact live curve for the Play face. Selected bands get a tick. */
export function drawPlayCurve(
  canvas: HTMLCanvasElement,
  eq: EqState,
  sampleRate: number,
  color: string,
  selected: number[],
): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const rect = canvas.getBoundingClientRect()
  const width = Math.max(1, Math.round(rect.width * dpr))
  const height = Math.max(1, Math.round(rect.height * dpr))
  if (width < 2 || height < 2) return
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, width, height)
  const padX = Math.round(width * 0.04)
  const padY = Math.round(height * 0.16)
  const plotW = width - padX * 2
  const plotH = height - padY * 2
  const logMin = Math.log(F_MIN)
  const logMax = Math.log(F_MAX)
  const xOf = (freq: number) => padX + ((Math.log(freq) - logMin) / (logMax - logMin)) * plotW
  const yOf = (db: number) => padY + ((DB_MAX - db) / (DB_MAX * 2)) * plotH
  const mid = yOf(0)

  ctx.save()
  ctx.strokeStyle = 'rgba(140, 190, 165, 0.28)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(padX, mid)
  ctx.lineTo(width - padX, mid)
  ctx.stroke()

  ctx.beginPath()
  const steps = Math.max(24, Math.round(plotW / 2))
  for (let i = 0; i <= steps; i++) {
    const freq = Math.exp(logMin + ((logMax - logMin) * i) / steps)
    const db = eqCurveDb(eq.bands, freq, sampleRate)
    const x = xOf(freq)
    const y = yOf(db)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.strokeStyle = color
  ctx.globalAlpha = eq.enabled ? 0.95 : 0.35
  ctx.lineWidth = 2 * dpr
  ctx.lineJoin = 'round'
  ctx.setLineDash(eq.enabled ? [] : [4 * dpr, 3 * dpr])
  ctx.stroke()
  ctx.setLineDash([])
  ctx.globalAlpha = 1

  for (const index of selected) {
    const band = BANDS[index]
    if (!band) continue
    const x = xOf(band.hz)
    const y = yOf(eqCurveDb(eq.bands, band.hz, sampleRate))
    ctx.fillStyle = '#f4fff9'
    ctx.strokeStyle = color
    ctx.lineWidth = 1.5 * dpr
    ctx.beginPath()
    ctx.arc(x, y, 3.4 * dpr, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }

  if (!eq.enabled) {
    ctx.fillStyle = 'rgba(255, 120, 90, 0.9)'
    ctx.font = `800 ${Math.max(10, Math.round(11 * dpr))}px ui-monospace, monospace`
    ctx.textAlign = 'right'
    ctx.textBaseline = 'top'
    ctx.fillText('BYP', width - padX, 2 * dpr)
  }
  ctx.restore()
}

/** Nearest of the seven bands to a tap on a Play curve. */
export function playBandAt(canvas: HTMLCanvasElement, clientX: number, clientY: number): number | null {
  const rect = canvas.getBoundingClientRect()
  if (rect.width < 2 || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
    return null
  }
  const pad = rect.width * 0.04
  const plot = Math.max(1, rect.width - pad * 2)
  const x = clientX - rect.left - pad
  const logMin = Math.log(F_MIN)
  const logMax = Math.log(F_MAX)
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < BANDS.length; i++) {
    const bx = ((Math.log(BANDS[i].hz) - logMin) / (logMax - logMin)) * plot
    const dist = Math.abs(x - bx)
    if (dist < bestDist) {
      bestDist = dist
      best = i
    }
  }
  return best
}

function drawLabels(ctx: CanvasRenderingContext2D, geo: Geo, selected: number | null, dpr: number): void {
  ctx.save()
  ctx.font = `${Math.max(9, Math.round(10 * dpr))}px ui-monospace, monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  BANDS.forEach((band, index) => {
    const x = geo.xOf(band.hz)
    const y = geo.top + geo.plotH + 4 * dpr
    if (selected === index) {
      ctx.fillStyle = '#e8fff4'
    } else {
      ctx.fillStyle = 'rgba(160, 210, 180, 0.7)'
    }
    ctx.fillText(band.short, x, y)
  })
  ctx.restore()
}
