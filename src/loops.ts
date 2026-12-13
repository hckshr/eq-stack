import type { LoopId } from './types'

/**
 * Self-contained guitar loops. Every sample is synthesized here (Karplus–Strong
 * plucked strings plus a short pick transient). No audio files are fetched.
 */

const TARGET_PEAK = 0.3

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function midiHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function pluck(
  freq: number,
  duration: number,
  sampleRate: number,
  decaySec: number,
  brightness: number,
  rand: () => number,
): Float32Array {
  const length = Math.max(1, Math.floor(duration * sampleRate))
  const out = new Float32Array(length)
  const period = sampleRate / Math.max(20, freq)
  const bufSize = Math.ceil(period) + 2
  const buf = new Float32Array(bufSize)
  let excite = 0
  const exciteMix = 0.35 + 0.45 * brightness
  for (let i = 0; i < bufSize; i++) {
    const noise = rand() * 2 - 1
    excite = excite * (1 - exciteMix) + noise * exciteMix
    const window = Math.sin((Math.PI * i) / bufSize)
    buf[i] = excite * window
  }
  const loss = Math.exp(-1 / (sampleRate * Math.max(0.02, decaySec)))
  const lowpass = 0.22 + 0.62 * brightness
  let previous = 0
  let cursor = 0
  for (let i = 0; i < length; i++) {
    const read = cursor - period
    const wrapped = ((read % bufSize) + bufSize) % bufSize
    const i0 = Math.floor(wrapped)
    const frac = wrapped - i0
    const s0 = buf[i0]
    const s1 = buf[(i0 + 1) % bufSize]
    const delayed = s0 + (s1 - s0) * frac
    const sample = loss * (lowpass * delayed + (1 - lowpass) * previous)
    previous = sample
    buf[cursor] = sample
    out[i] = sample
    cursor = cursor + 1 === bufSize ? 0 : cursor + 1
  }
  const attack = Math.min(length, Math.floor(sampleRate * 0.003))
  for (let i = 0; i < attack; i++) out[i] *= i / attack
  return out
}

function pickNoise(sampleRate: number, amp: number, rand: () => number): Float32Array {
  const length = Math.floor(sampleRate * 0.014)
  const out = new Float32Array(length)
  let low = 0
  for (let i = 0; i < length; i++) {
    const white = rand() * 2 - 1
    low += 0.82 * (white - low)
    const high = white - low
    const env = Math.exp(-i / (sampleRate * 0.0028))
    out[i] = high * env * amp
  }
  return out
}

function mixAt(destination: Float32Array, source: Float32Array, start: number, gain: number): void {
  const i0 = Math.max(0, Math.floor(start))
  for (let i = 0; i < source.length; i++) {
    const at = i0 + i
    if (at >= destination.length) break
    destination[at] += source[i] * gain
  }
}

interface Biquad {
  b0: number
  b1: number
  b2: number
  a1: number
  a2: number
  x1: number
  x2: number
  y1: number
  y2: number
}

function highpass(sampleRate: number, freq: number, q: number): Biquad {
  const w0 = (2 * Math.PI * freq) / sampleRate
  const cos = Math.cos(w0)
  const sin = Math.sin(w0)
  const alpha = sin / (2 * q)
  const a0 = 1 + alpha
  const b0 = (1 + cos) / 2 / a0
  return {
    b0,
    b1: -(1 + cos) / a0,
    b2: (1 + cos) / 2 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
    x1: 0,
    x2: 0,
    y1: 0,
    y2: 0,
  }
}

function runBiquad(filter: Biquad, x: Float32Array): void {
  for (let i = 0; i < x.length; i++) {
    const input = x[i]
    const y = filter.b0 * input + filter.b1 * filter.x1 + filter.b2 * filter.x2 - filter.a1 * filter.y1 - filter.a2 * filter.y2
    filter.x2 = filter.x1
    filter.x1 = input
    filter.y2 = filter.y1
    filter.y1 = y
    x[i] = y
  }
}

function finish(buffer: Float32Array, sampleRate: number): Float32Array {
  runBiquad(highpass(sampleRate, 75, 0.707), buffer)
  const fade = Math.floor(sampleRate * 0.012)
  for (let i = 0; i < fade && i < buffer.length; i++) {
    const gain = i / fade
    buffer[i] *= gain
    buffer[buffer.length - 1 - i] *= gain
  }
  let peak = 0
  for (let i = 0; i < buffer.length; i++) {
    const sample = buffer[i]
    if (!Number.isFinite(sample)) buffer[i] = 0
    else peak = Math.max(peak, Math.abs(sample))
  }
  const gain = peak > 1e-6 ? TARGET_PEAK / peak : 1
  for (let i = 0; i < buffer.length; i++) buffer[i] *= gain
  return buffer
}

function loopLength(bpm: number, beats: number, sampleRate: number): number {
  return Math.floor((60 / bpm) * beats * sampleRate)
}

function beatAt(bpm: number, beat: number, sampleRate: number): number {
  return (60 / bpm) * beat * sampleRate
}

interface Note {
  midi: number
  beat: number
  dur: number
  vel: number
  decay: number
  bright: number
}

function renderNotes(
  notes: Note[],
  bpm: number,
  beats: number,
  sampleRate: number,
  seed: number,
): Float32Array {
  const rand = mulberry32(seed)
  const out = new Float32Array(loopLength(bpm, beats, sampleRate))
  for (const note of notes) {
    const cents = (rand() * 2 - 1) * 4
    const freq = midiHz(note.midi) * Math.pow(2, cents / 1200)
    const start = beatAt(bpm, note.beat, sampleRate)
    const tone = pluck(freq, note.dur, sampleRate, note.decay, note.bright, rand)
    mixAt(out, tone, start, note.vel)
    mixAt(out, pickNoise(sampleRate, 0.22 * note.vel, rand), start, 1)
  }
  return finish(out, sampleRate)
}

function renderClean(sampleRate: number): Float32Array {
  const bpm = 90
  const chords: number[][] = [
    [43, 47, 50, 55, 59, 67],
    [50, 57, 62, 66],
    [40, 47, 52, 55, 59, 64],
    [48, 52, 55, 60, 64],
  ]
  const notes: Note[] = []
  chords.forEach((chord, index) => {
    const downbeat = index * 2
    notes.push(...strumFixed(chord, downbeat, 0.92, 'down'))
    notes.push(...strumFixed(chord.slice(Math.max(0, chord.length - 4)), downbeat + 1, 0.7, 'up'))
  })
  return renderNotes(notes, bpm, 8, sampleRate, 0x51ac)
}

function strumFixed(midis: number[], beat: number, velocity: number, direction: 'down' | 'up'): Note[] {
  const order = direction === 'down' ? midis : [...midis].reverse()
  const staggerBeats = direction === 'down' ? 0.018 : 0.014
  return order.map((midi, index) => ({
    midi,
    beat: beat + index * staggerBeats,
    dur: direction === 'down' ? 1.65 : 1.05,
    vel: velocity * (direction === 'down' ? 1 : 0.58) * (1 - index * 0.07),
    decay: direction === 'down' ? 2.1 : 1.4,
    bright: direction === 'down' ? 0.64 : 0.76,
  }))
}

function renderBlues(sampleRate: number): Float32Array {
  const events: [number, number, number, number][] = [
    [40, 0, 0.42, 0.95],
    [40, 0.5, 0.18, 0.48],
    [43, 1, 0.4, 0.9],
    [45, 1.5, 0.38, 0.86],
    [46, 2, 0.36, 0.82],
    [45, 2.5, 0.32, 0.74],
    [43, 3, 0.36, 0.84],
    [40, 3.5, 0.42, 0.9],
    [40, 4, 0.34, 0.96],
    [43, 4.5, 0.28, 0.7],
    [45, 5, 0.32, 0.86],
    [47, 5.5, 0.36, 0.9],
    [52, 6, 0.42, 1],
    [47, 6.5, 0.3, 0.72],
    [45, 7, 0.32, 0.78],
    [40, 7.5, 0.7, 0.94],
  ]
  const notes: Note[] = events.map(([midi, beat, beats, vel]) => ({
    midi,
    beat,
    dur: beats * (60 / 96) * 1.35,
    vel,
    decay: beats > 0.5 ? 0.85 : 0.42,
    bright: 0.5,
  }))
  return renderNotes(notes, 96, 8, sampleRate, 0xb100)
}

function renderChug(sampleRate: number): Float32Array {
  const bpm = 112
  const pattern = [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1]
  const notes: Note[] = []
  for (let step = 0; step < 32; step++) {
    if (!pattern[step % 16]) continue
    const beat = step * 0.25
    const chord = step < 16 || step >= 24 ? [40, 47, 52] : [45, 52, 57]
    const accent = step % 4 === 0 ? 1 : 0.72
    chord.forEach((midi, index) => {
      notes.push({
        midi,
        beat,
        dur: 0.1,
        vel: accent * (index === 0 ? 0.9 : index === 1 ? 0.62 : 0.45),
        decay: 0.055,
        bright: 0.24,
      })
    })
  }
  return renderNotes(notes, bpm, 8, sampleRate, 0xc406)
}

function renderLead(sampleRate: number): Float32Array {
  const events: [number, number, number, number][] = [
    [64, 0, 0.5, 0.9],
    [67, 0.5, 0.5, 0.85],
    [69, 1, 0.25, 0.8],
    [71, 1.25, 0.25, 0.88],
    [69, 1.5, 0.5, 0.76],
    [64, 2, 0.5, 0.72],
    [62, 2.5, 0.5, 0.82],
    [64, 3, 0.25, 0.86],
    [67, 3.25, 0.25, 0.8],
    [69, 3.5, 1.15, 0.96],
    [71, 5, 0.25, 0.7],
    [74, 5.25, 0.45, 0.92],
    [71, 5.75, 0.25, 0.66],
    [69, 6, 0.5, 0.8],
    [67, 6.5, 0.5, 0.74],
    [64, 7, 0.95, 0.9],
  ]
  const notes: Note[] = events.map(([midi, beat, beats, vel]) => ({
    midi,
    beat,
    dur: beats * (60 / 100) * 1.25,
    vel,
    decay: beats > 0.8 ? 1.15 : 0.55,
    bright: 0.66,
  }))
  return renderNotes(notes, 100, 8, sampleRate, 0x1ead)
}

const cache = new Map<string, Float32Array>()

export function renderLoop(id: LoopId, sampleRate: number): Float32Array {
  const key = `${id}:${sampleRate}`
  const hit = cache.get(key)
  if (hit) return hit
  const buffer =
    id === 'clean'
      ? renderClean(sampleRate)
      : id === 'blues'
        ? renderBlues(sampleRate)
        : id === 'chug'
          ? renderChug(sampleRate)
          : renderLead(sampleRate)
  cache.set(key, buffer)
  return buffer
}
