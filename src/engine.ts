import { ampSample, boostPush, dbToGain, driveGain, driveMakeup, makeCurve, safetySample, shapeSample } from './dsp'
import { effectiveDrive } from './targets'
import { BAND_Q, BANDS, type EqState, type Order } from './types'

export interface EngineSnapshot {
  order: Order
  amp: boolean
  eq1: EqState
  eq2: EqState
  /** Master output trim in dB, before the momentary boost add. */
  outputDb: number
  /** Added to both EQ drive knobs, then clamped to 0–10. */
  drive: number
  boostActive: boolean
  boostLevel: number
  boostGain: number
}

interface EqBlock {
  input: GainNode
  dry: GainNode
  drive: GainNode
  push: GainNode
  shaper: WaveShaperNode
  makeup: GainNode
  bands: BiquadFilterNode[]
  level: GainNode
  wet: GainNode
  output: GainNode
  enabled: boolean
}

interface AmpBlock {
  input: GainNode
  output: GainNode
}

/** Scene parameter moves. Long enough that a 12 dB jump doesn't click. */
const GLIDE = 0.04
/** Hold-boost swell. */
const BOOST_GLIDE = 0.05
/** Bypass and order/amp blends. */
const MIX_GLIDE = 0.02

/**
 * Pedal signal chain, built once per AudioContext and never rewired while
 * audio is running:
 *
 *   source → input meter
 *     → forward chain (EQ 1 → EQ 2)  ─┐
 *     → reverse chain (EQ 2 → EQ 1)  ─┴─ order crossfade
 *     → amp crossfade (preamp + cab, or a wire)
 *     → output level (trim + hold boost)
 *     → output meter → safety clip → speakers
 *
 * Each EQ is a dry/wet crossfade: drive → asymmetric tanh (4× oversample)
 * → 7 peaking bands → unity level, or a wire when bypassed. Both orders stay
 * connected; silent paths sit at gain 0. Scene, stomp, boost, and mode
 * changes only ramp AudioParams, so the test loop is not stopped or
 * reconnected.
 *
 * The microphone, when recording, is never attached to this graph.
 */
export class PedalEngine {
  private ctx: AudioContext | null = null
  private snapshot: EngineSnapshot | null = null
  private inputTrim: GainNode | null = null
  private inAnalyser: AnalyserNode | null = null
  private outAnalyser: AnalyserNode | null = null
  private fwd1: EqBlock | null = null
  private fwd2: EqBlock | null = null
  private rev2: EqBlock | null = null
  private rev1: EqBlock | null = null
  private sendFwd: GainNode | null = null
  private sendRev: GainNode | null = null
  private ampSend: GainNode | null = null
  private ampBypass: GainNode | null = null
  private outputLevel: GainNode | null = null
  private source: AudioBufferSourceNode | null = null
  private buffer: AudioBuffer | null = null
  private playing = false
  private primed = false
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

  sync(snapshot: EngineSnapshot): void {
    this.snapshot = snapshot
    if (!this.ready()) return
    this.applyAll(snapshot, false)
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

    const post = ctx.createGain()
    const sendFwd = ctx.createGain()
    const sendRev = ctx.createGain()
    const ampSend = ctx.createGain()
    const ampBypass = ctx.createGain()
    const outputLevel = ctx.createGain()
    sendFwd.gain.value = 1
    sendRev.gain.value = 0
    ampBypass.gain.value = 1
    ampSend.gain.value = 0
    outputLevel.gain.value = 1

    const fwd1 = buildEq(ctx, curve)
    const fwd2 = buildEq(ctx, curve)
    const rev2 = buildEq(ctx, curve)
    const rev1 = buildEq(ctx, curve)
    const amp = buildAmp(ctx, ampCurve)

    inputTrim.connect(inAnalyser)
    inAnalyser.connect(fwd1.input)
    fwd1.output.connect(fwd2.input)
    fwd2.output.connect(sendFwd)
    sendFwd.connect(post)

    inAnalyser.connect(rev2.input)
    rev2.output.connect(rev1.input)
    rev1.output.connect(sendRev)
    sendRev.connect(post)

    post.connect(ampBypass)
    ampBypass.connect(outputLevel)
    post.connect(amp.input)
    amp.output.connect(ampSend)
    ampSend.connect(outputLevel)

    outputLevel.connect(outAnalyser)
    outAnalyser.connect(safetyNode)
    safetyNode.connect(master)
    master.connect(ctx.destination)

    this.inputTrim = inputTrim
    this.inAnalyser = inAnalyser
    this.outAnalyser = outAnalyser
    this.inFrame = new Float32Array(inAnalyser.fftSize)
    this.outFrame = new Float32Array(outAnalyser.fftSize)
    this.fwd1 = fwd1
    this.fwd2 = fwd2
    this.rev2 = rev2
    this.rev1 = rev1
    this.sendFwd = sendFwd
    this.sendRev = sendRev
    this.ampSend = ampSend
    this.ampBypass = ampBypass
    this.outputLevel = outputLevel
    if (this.snapshot) this.applyAll(this.snapshot, true)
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

  private ready(): boolean {
    return Boolean(this.ctx && this.fwd1 && this.fwd2 && this.rev1 && this.rev2 && this.outputLevel)
  }

  private applyAll(snapshot: EngineSnapshot, forceInstant: boolean): void {
    if (!this.ctx || !this.fwd1 || !this.fwd2 || !this.rev1 || !this.rev2) return
    if (!this.sendFwd || !this.sendRev || !this.ampSend || !this.ampBypass || !this.outputLevel) return
    const instant = forceInstant || !this.primed
    this.primed = true
    const time = this.ctx.currentTime
    const push = boostPush(snapshot.boostActive ? snapshot.boostGain : 0)
    applyEq(this.fwd1, snapshot.eq1, snapshot.drive, push, time, instant)
    applyEq(this.rev1, snapshot.eq1, snapshot.drive, push, time, instant)
    applyEq(this.fwd2, snapshot.eq2, snapshot.drive, push, time, instant)
    applyEq(this.rev2, snapshot.eq2, snapshot.drive, push, time, instant)

    const mix = instant ? 0 : MIX_GLIDE
    setParam(this.sendFwd.gain, snapshot.order === '1>2' ? 1 : 0, time, mix)
    setParam(this.sendRev.gain, snapshot.order === '2>1' ? 1 : 0, time, mix)
    setParam(this.ampSend.gain, snapshot.amp ? 1 : 0, time, mix)
    setParam(this.ampBypass.gain, snapshot.amp ? 0 : 1, time, mix)

    const heard = snapshot.outputDb + (snapshot.boostActive ? snapshot.boostLevel : 0)
    const levelGlide = instant ? 0 : snapshot.boostActive ? BOOST_GLIDE : GLIDE
    setParam(this.outputLevel.gain, dbToGain(heard), time, levelGlide)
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
  const dry = ctx.createGain()
  const drive = ctx.createGain()
  const push = ctx.createGain()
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
  const wet = ctx.createGain()
  const output = ctx.createGain()

  dry.gain.value = 1
  wet.gain.value = 0
  push.gain.value = 1

  input.connect(dry)
  dry.connect(output)
  input.connect(drive)
  drive.connect(push)
  push.connect(shaper)
  shaper.connect(makeup)
  makeup.connect(bands[0])
  for (let i = 0; i < bands.length - 1; i++) bands[i].connect(bands[i + 1])
  bands[bands.length - 1].connect(level)
  level.connect(wet)
  wet.connect(output)

  return { input, dry, drive, push, shaper, makeup, bands, level, wet, output, enabled: false }
}

function applyEq(eq: EqBlock, state: EqState, masterDrive: number, push: number, time: number, instant: boolean): void {
  const glide = instant ? 0 : GLIDE
  const drive = driveGain(effectiveDrive(state.gain, masterDrive))
  setParam(eq.drive.gain, drive, time, glide)
  setParam(eq.makeup.gain, driveMakeup(drive), time, glide)
  setParam(eq.push.gain, push, time, instant ? 0 : BOOST_GLIDE)
  state.bands.forEach((db, index) => {
    setParam(eq.bands[index].gain, db, time, glide)
  })
  setParam(eq.level.gain, dbToGain(state.level), time, glide)
  if (instant || eq.enabled !== state.enabled) {
    eq.enabled = state.enabled
    const mix = instant ? 0 : MIX_GLIDE
    setParam(eq.dry.gain, state.enabled ? 0 : 1, time, mix)
    setParam(eq.wet.gain, state.enabled ? 1 : 0, time, mix)
  }
}

function setParam(param: AudioParam, target: number, time: number, seconds: number): void {
  // Read before cancel. Some browsers snap `.value` to the ramp's end on cancel.
  const current = param.value
  param.cancelScheduledValues(time)
  if (seconds <= 0 || Math.abs(current - target) < 1e-3) {
    param.setValueAtTime(target, time)
    return
  }
  param.setValueAtTime(current, time)
  param.linearRampToValueAtTime(target, time + seconds)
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
