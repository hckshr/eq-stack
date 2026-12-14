import { BAND_Q, BANDS } from './types'

/**
 * Asymmetric soft clip with a linear region through the origin so a Gain of 0
 * stays transparent. Drive gain (applied before the shaper) pushes peaks into
 * the knee. Positive and negative sides saturate differently, like an op-amp
 * that isn't perfectly symmetric.
 */
export function shapeSample(x: number): number {
  return softClip(x, 0.5, 0.98, 0.84, 1.35, 1.95)
}

/** Tube-leaning preamp curve. Linear until the knee, then asymmetric squash. */
export function ampSample(x: number): number {
  return softClip(x, 0.62, 0.96, 0.78, 1.25, 2.15)
}

/** Safety ceiling. Unity through most of the range, then a soft stop near full scale. */
export function safetySample(x: number): number {
  return softClip(x, 0.82, 0.98, 0.98, 1.6, 1.6)
}

function softClip(
  x: number,
  knee: number,
  posCeil: number,
  negCeil: number,
  posK: number,
  negK: number,
): number {
  const ax = Math.abs(x)
  if (ax <= knee || x === 0) return x
  const sign = x < 0 ? -1 : 1
  const over = ax - knee
  const room = 1 - knee
  const ceiling = sign > 0 ? posCeil : negCeil
  const k = sign > 0 ? posK : negK
  const shaped = knee + (ceiling - knee) * Math.tanh((over / room) * k)
  return sign * shaped
}

export function makeCurve(fn: (x: number) => number, samples = 8192): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(samples)
  const last = samples - 1
  for (let i = 0; i < samples; i++) {
    const x = (i / last) * 2 - 1
    const y = fn(x)
    curve[i] = Number.isFinite(y) ? Math.max(-1, Math.min(1, y)) : 0
  }
  return curve
}

/** Knob 0 is unity into the clipper. Knob 10 is a hard push past the knee. */
export function driveGain(knob: number): number {
  const t = Math.min(1, Math.max(0, knob / 10))
  return 1 + 6.5 * Math.pow(t, 1.5)
}

/** Partial peak compensation so adding drive still gets louder, just not 6× louder. */
export function driveMakeup(drive: number): number {
  return Math.pow(Math.max(drive, 1e-4), -0.18)
}

/**
 * Extra gain into the clipper while a footswitch is held.
 * 0 is unity. 1 (the default boost) is a small shove. 4 is obvious.
 */
export function boostPush(amount: number): number {
  const t = Math.min(4, Math.max(0, amount))
  return 1 + 0.35 * t
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20)
}

/** Magnitude in dB of one peaking biquad (Audio EQ Cookbook / Web Audio peaking). */
export function peakingDb(freq: number, center: number, gainDb: number, sampleRate: number): number {
  if (gainDb === 0 || freq <= 0) return 0
  const a = Math.pow(10, gainDb / 40)
  const w0 = (2 * Math.PI * center) / sampleRate
  const cos = Math.cos(w0)
  const sin = Math.sin(w0)
  const alpha = sin / (2 * BAND_Q)
  const b0 = 1 + alpha * a
  const b1 = -2 * cos
  const b2 = 1 - alpha * a
  const a0 = 1 + alpha / a
  const a1 = -2 * cos
  const a2 = 1 - alpha / a
  return biquadMagDb(b0, b1, b2, a0, a1, a2, freq, sampleRate)
}

export function biquadMagDb(
  b0: number,
  b1: number,
  b2: number,
  a0: number,
  a1: number,
  a2: number,
  freq: number,
  sampleRate: number,
): number {
  const w = (2 * Math.PI * freq) / sampleRate
  const c1 = Math.cos(w)
  const s1 = Math.sin(w)
  const c2 = Math.cos(2 * w)
  const s2 = Math.sin(2 * w)
  const nr = b0 + b1 * c1 + b2 * c2
  const ni = -(b1 * s1 + b2 * s2)
  const dr = a0 + a1 * c1 + a2 * c2
  const di = -(a1 * s1 + a2 * s2)
  const mag = Math.sqrt(nr * nr + ni * ni) / Math.max(1e-12, Math.sqrt(dr * dr + di * di))
  return 20 * Math.log10(Math.max(mag, 1e-8))
}

/** Cascaded peaking bands, summed in dB. This is the linear EQ curve, not the clipper. */
export function eqCurveDb(bands: number[], freq: number, sampleRate: number): number {
  let sum = 0
  for (let i = 0; i < BANDS.length; i++) {
    const gain = bands[i] ?? 0
    if (gain === 0) continue
    sum += peakingDb(freq, BANDS[i].hz, gain, sampleRate)
  }
  return sum
}
