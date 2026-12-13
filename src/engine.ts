import { ampSample, dbToGain, driveGain, driveMakeup, makeCurve, safetySample, shapeSample } from './dsp'
import { BAND_Q, BANDS, type EqState, type Order } from './types'

export interface EngineSnapshot {
  order: Order
  amp: boolean
  eq1: EqState
  eq2: EqState
}

interface EqBlock {
  input: GainNode
  drive: GainNode
  shaper: WaveShaperNode
  makeup: GainNode
  bands: BiquadFilterNode[]
  level: GainNode
  output: GainNode
  enabled: boolean
}

interface AmpBlock {
  input: GainNode
  output: GainNode
}

const TAU = 0.012

/**
 * Pedal signal chain, built once per AudioContext:
 *
 *   source → input meter
 *     → EQ A → EQ B          (order is 1→2 or 2→1; a bypassed EQ is a wire)
 *     → optional amp + cab
 *     → output meter → safety clip → speakers
 *
 * Each EQ block is:
 *   Gain (drive) → asymmetric tanh WaveShaper (4× oversample)
 *     → 7 peaking bands → Level (dB)
 *
 * The microphone, when recording, is never attached to this graph.
 */
export class PedalEngine {
  private ctx: AudioContext | null = null
  private snapshot: EngineSnapshot | null = null
  private inputTrim: GainNode | null = null
  private inAnalyser: AnalyserNode | null = null
  private outAnalyser: AnalyserNode | null = null
  private eq1: EqBlock | null = null
  private eq2: EqBlock | null = null
  private amp: AmpBlock | null = null
  private source: AudioBufferSourceNode | null = null
  private buffer: AudioBuffer | null = null
  private playing = false
  private inHold = -96
  private outHold = -96
  private inFrame: Float32Array<ArrayBuffer> | null = null
  private outFrame: Float32Array<ArrayBuffer> | null = null
  private recorder: MediaRecorder | null = null
  private recTimer = 0
  private stopRec: (() => void) | null = null
  private stopRequested = false

  get sampleRate(): number {
    return this.ctx?.sampleRate ?? 48000
  }

  get isPlaying(): boolean {
    return this.playing
  }

  get isRecording(): boolean {
    return this.recorder !== null
  }

  get running(): boolean {
    return this.ctx?.state === 'running'
  }

  sync(snapshot: EngineSnapshot, structural: boolean): void {
    this.snapshot = snapshot
    if (!this.ctx || !this.eq1 || !this.eq2) return
    this.applyParams(snapshot)
    if (structural) this.route(snapshot)
  }

  ensure(): AudioContext {
    if (this.ctx) {
      void this.ctx.resume()
      return this.ctx
    }
    const ctx = new AudioContext()
    this.ctx = ctx
    const curve = makeCurve(shapeSample)
    const ampCurve = makeCurve(ampSample)
    const safety = makeCurve(safetySample)

    const inputTrim = ctx.createGain()
    const inAnalyser = ctx.createAnalyser()
    inAnalyser.fftSize = 1024
    inAnalyser.smoothingTimeConstant = 0.25
    const outAnalyser = ctx.createAnalyser()
    outAnalyser.fftSize = 1024
    outAnalyser.smoothingTimeConstant = 0.25
    const safetyNode = ctx.createWaveShaper()
    safetyNode.curve = safety
    safetyNode.oversample = '2x'
    const master = ctx.createGain()
    master.gain.value = 0.9

    inputTrim.connect(inAnalyser)
    outAnalyser.connect(safetyNode)
    safetyNode.connect(master)
    master.connect(ctx.destination)

    this.inputTrim = inputTrim
    this.inAnalyser = inAnalyser
    this.outAnalyser = outAnalyser
    this.inFrame = new Float32Array(inAnalyser.fftSize)
    this.outFrame = new Float32Array(outAnalyser.fftSize)
    this.eq1 = buildEq(ctx, curve)
    this.eq2 = buildEq(ctx, curve)
    this.amp = buildAmp(ctx, ampCurve)
    wireBypass(this.eq1)
    wireBypass(this.eq2)
    if (this.snapshot) {
      this.applyParams(this.snapshot)
      this.route(this.snapshot)
    }
    void ctx.resume()
    return ctx
  }

  loadSamples(samples: Float32Array, sampleRate: number): void {
    const ctx = this.ensure()
    const data = sampleRate === ctx.sampleRate ? samples : resample(samples, sampleRate, ctx.sampleRate)
    const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate)
    buffer.getChannelData(0).set(data)
    this.buffer = buffer
    if (this.playing) this.startSource()
  }

  play(): void {
    this.ensure()
    if (!this.buffer) return
    this.startSource()
  }

  stop(): void {
    this.stopSource()
    this.playing = false
  }

  meters(): { inDb: number; outDb: number } {
    if (!this.inAnalyser || !this.outAnalyser || !this.inFrame || !this.outFrame || !this.playing) {
      this.inHold = this.inHold * 0.9 + -96 * 0.1
      this.outHold = this.outHold * 0.9 + -96 * 0.1
      return { inDb: this.inHold, outDb: this.outHold }
    }
    this.inAnalyser.getFloatTimeDomainData(this.inFrame)
    this.outAnalyser.getFloatTimeDomainData(this.outFrame)
    const inPeak = peakDb(this.inFrame)
    const outPeak = peakDb(this.outFrame)
    this.inHold = inPeak > this.inHold ? inPeak : this.inHold * 0.86 + inPeak * 0.14
    this.outHold = outPeak > this.outHold ? outPeak : this.outHold * 0.86 + outPeak * 0.14
    return { inDb: this.inHold, outDb: this.outHold }
  }

  /**
   * Record a short take from the mic, then hand back a buffer for looping.
   * The stream is never connected to the pedal or to the speakers.
   */
  recordTake(onElapsed: (seconds: number) => void): Promise<AudioBuffer> {
    if (this.recorder || typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return Promise.reject(new Error('unsupported'))
    }
    const mime = pickMime()
    return new Promise((resolve, reject) => {
      navigator.mediaDevices
        .getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
          video: false,
        })
        .then((stream) => {
          let rec: MediaRecorder
          try {
            rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
          } catch (error) {
            stream.getTracks().forEach((track) => track.stop())
            reject(error instanceof Error ? error : new Error('record failed'))
            return
          }
          const chunks: Blob[] = []
          const started = performance.now()
          let settled = false
          const cleanup = () => {
            window.clearInterval(this.recTimer)
            this.recTimer = 0
            stream.getTracks().forEach((track) => track.stop())
            this.recorder = null
            this.stopRec = null
            this.stopRequested = false
          }
          const finish = () => {
            if (rec.state === 'recording') rec.stop()
          }
          rec.ondataavailable = (event) => {
            if (event.data.size > 0) chunks.push(event.data)
          }
          rec.onerror = () => {
            if (settled) return
            settled = true
            cleanup()
            reject(new Error('record failed'))
          }
          rec.onstop = () => {
            if (settled) return
            settled = true
            cleanup()
            const blob = new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' })
            blob
              .arrayBuffer()
              .then((bytes) => {
                const ctx = this.ensure()
                return ctx.decodeAudioData(bytes)
              })
              .then((decoded) => resolve(toMono(this.ctx!, decoded)))
              .catch((error: unknown) => reject(error instanceof Error ? error : new Error('decode failed')))
          }
          this.stopRec = finish
          this.recorder = rec
          this.recTimer = window.setInterval(() => {
            const seconds = (performance.now() - started) / 1000
            onElapsed(seconds)
            if (seconds >= 8) finish()
          }, 100)
          try {
            rec.start()
          } catch (error) {
            settled = true
            cleanup()
            reject(error instanceof Error ? error : new Error('record failed'))
            return
          }
          onElapsed(0)
          if (this.stopRequested) finish()
        })
        .catch((error: unknown) => {
          reject(error instanceof Error ? error : new Error('mic blocked'))
        })
    })
  }

  stopRecording(): void {
    this.stopRequested = true
    this.stopRec?.()
  }

  private applyParams(snapshot: EngineSnapshot): void {
    if (!this.ctx || !this.eq1 || !this.eq2) return
    applyEq(this.ctx, this.eq1, snapshot.eq1)
    applyEq(this.ctx, this.eq2, snapshot.eq2)
  }

  private route(snapshot: EngineSnapshot): void {
    if (!this.inAnalyser || !this.outAnalyser || !this.eq1 || !this.eq2 || !this.amp) return
    safeDisconnect(this.inAnalyser)
    safeDisconnect(this.eq1.output)
    safeDisconnect(this.eq2.output)
    safeDisconnect(this.amp.output)
    const [first, second] = snapshot.order === '1>2' ? [this.eq1, this.eq2] : [this.eq2, this.eq1]
    this.inAnalyser.connect(first.input)
    first.output.connect(second.input)
    if (snapshot.amp) {
      second.output.connect(this.amp.input)
      this.amp.output.connect(this.outAnalyser)
    } else {
      second.output.connect(this.outAnalyser)
    }
  }

  private startSource(): void {
    if (!this.ctx || !this.buffer || !this.inputTrim) return
    this.stopSource()
    const source = this.ctx.createBufferSource()
    source.buffer = this.buffer
    source.loop = true
    source.connect(this.inputTrim)
    source.start()
    this.source = source
    this.playing = true
  }

  private stopSource(): void {
    if (!this.source) return
    try {
      this.source.stop()
    } catch {
      // Already stopped.
    }
    this.source.disconnect()
    this.source = null
  }
}

function buildEq(ctx: AudioContext, curve: Float32Array<ArrayBuffer>): EqBlock {
  const input = ctx.createGain()
  const drive = ctx.createGain()
  const shaper = ctx.createWaveShaper()
  shaper.curve = curve
  shaper.oversample = '4x'
  const makeup = ctx.createGain()
  const bands = BANDS.map((band) => {
    const filter = ctx.createBiquadFilter()
    filter.type = 'peaking'
    filter.frequency.value = band.hz
    filter.Q.value = BAND_Q
    filter.gain.value = 0
    return filter
  })
  const level = ctx.createGain()
  const output = ctx.createGain()
  drive.connect(shaper)
  shaper.connect(makeup)
  makeup.connect(bands[0])
  for (let i = 0; i < bands.length - 1; i++) bands[i].connect(bands[i + 1])
  bands[bands.length - 1].connect(level)
  return { input, drive, shaper, makeup, bands, level, output, enabled: false }
}

function wireBypass(eq: EqBlock): void {
  eq.input.connect(eq.output)
  eq.enabled = false
}

function setEnabled(eq: EqBlock, on: boolean): void {
  if (eq.enabled === on) return
  eq.enabled = on
  safeDisconnect(eq.input)
  safeDisconnect(eq.level)
  if (on) {
    eq.input.connect(eq.drive)
    eq.level.connect(eq.output)
  } else {
    eq.input.connect(eq.output)
  }
}

function applyEq(ctx: AudioContext, eq: EqBlock, state: EqState): void {
  const time = ctx.currentTime
  const drive = driveGain(state.gain)
  eq.drive.gain.setTargetAtTime(drive, time, TAU)
  eq.makeup.gain.setTargetAtTime(driveMakeup(drive), time, TAU)
  state.bands.forEach((db, index) => {
    eq.bands[index].gain.setTargetAtTime(db, time, TAU)
  })
  eq.level.gain.setTargetAtTime(dbToGain(state.level), time, TAU)
  setEnabled(eq, state.enabled)
}

function buildAmp(ctx: AudioContext, curve: Float32Array<ArrayBuffer>): AmpBlock {
  const input = ctx.createGain()
  const hpf = biquad(ctx, 'highpass', 75, 0.707, 0)
  const drive = ctx.createGain()
  drive.gain.value = 1.45
  const shaper = ctx.createWaveShaper()
  shaper.curve = curve
  shaper.oversample = '4x'
  const trim = ctx.createGain()
  trim.gain.value = 1.05
  const cab = [
    biquad(ctx, 'highpass', 90, 0.707, 0),
    biquad(ctx, 'peaking', 120, 1.1, 3),
    biquad(ctx, 'peaking', 420, 0.9, -2.4),
    biquad(ctx, 'peaking', 1800, 0.85, 2.4),
    biquad(ctx, 'peaking', 2800, 1.3, 1.6),
    biquad(ctx, 'lowpass', 4800, 0.55, 0),
    biquad(ctx, 'highshelf', 6500, 0.7, -9),
  ]
  input.connect(hpf)
  hpf.connect(drive)
  drive.connect(shaper)
  shaper.connect(trim)
  let previous: AudioNode = trim
  for (const filter of cab) {
    previous.connect(filter)
    previous = filter
  }
  const output = ctx.createGain()
  previous.connect(output)
  return { input, output }
}

function resample(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  const length = Math.max(1, Math.round((samples.length * toRate) / fromRate))
  const out = new Float32Array(length)
  const scale = (samples.length - 1) / Math.max(1, length - 1)
  for (let i = 0; i < length; i++) {
    const pos = i * scale
    const i0 = Math.floor(pos)
    const frac = pos - i0
    const a = samples[i0] ?? 0
    const b = samples[Math.min(samples.length - 1, i0 + 1)] ?? 0
    out[i] = a + (b - a) * frac
  }
  return out
}

function safeDisconnect(node: AudioNode): void {
  try {
    node.disconnect()
  } catch {
    // Nothing was connected yet.
  }
}

function biquad(
  ctx: AudioContext,
  type: BiquadFilterType,
  freq: number,
  q: number,
  gain: number,
): BiquadFilterNode {
  const filter = ctx.createBiquadFilter()
  filter.type = type
  filter.frequency.value = freq
  filter.Q.value = q
  filter.gain.value = gain
  return filter
}

function peakDb(frame: Float32Array): number {
  let peak = 0
  for (let i = 0; i < frame.length; i++) peak = Math.max(peak, Math.abs(frame[i]))
  return 20 * Math.log10(Math.max(peak, 1e-8))
}

function pickMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
  return types.find((type) => MediaRecorder.isTypeSupported(type))
}

function toMono(ctx: AudioContext, buffer: AudioBuffer): AudioBuffer {
  if (buffer.numberOfChannels === 1) return buffer
  const mono = ctx.createBuffer(1, buffer.length, buffer.sampleRate)
  const out = mono.getChannelData(0)
  const channels = buffer.numberOfChannels
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c)
    for (let i = 0; i < data.length; i++) out[i] += data[i] / channels
  }
  return mono
}
