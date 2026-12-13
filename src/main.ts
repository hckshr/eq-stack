import './style.css'
import { PedalEngine } from './engine'
import { renderLoop } from './loops'
import { createFactoryScenes, loadRig, saveRig, scenesFingerprint } from './scenes'
import {
  PARAMS,
  clamp,
  emptyBands,
  formatGain,
  paramValue,
  roundTo,
  LOOP_INFO,
  type FocusEq,
  type FootMode,
  type LoopId,
  type Scene,
  type ViewMode,
} from './types'
import { mount, type ViewModel } from './view'

const STEP = 0.5
const engine = new PedalEngine()
const loaded = loadRig()
const scenes = loaded?.scenes ?? createFactoryScenes()

const state = {
  scenes,
  active: loaded?.active ?? 0,
  focus: loaded?.focus ?? (1 as FocusEq),
  param: loaded?.param ?? 0,
  mode: loaded?.mode ?? ('scene' as FootMode),
  view: loaded?.view ?? ('focus' as ViewMode),
  amp: loaded?.amp ?? true,
  savedKey: scenesFingerprint(scenes),
  status: 'READY',
  confirm: null as 'overwrite' | 'factory' | null,
  loop: 'clean' as LoopId | 'take',
  playing: false,
  recording: false,
  takeReady: false,
  power: false,
}

let take: AudioBuffer | null = null
let statusTimer = 0
let confirmTimer = 0
let lastStomp: { sw: number; at: number; prev: number } | null = null

const view = mount(document.getElementById('app')!, {
  cycleParam: (dir) => {
    state.param = (state.param + dir + PARAMS.length) % PARAMS.length
    render()
  },
  nudge: (dir) => {
    const eq = focused()
    const param = PARAMS[state.param]
    if (param.kind === 'gain') eq.gain = clamp(roundTo(eq.gain + dir * STEP, STEP), 0, 10)
    else if (param.kind === 'level') eq.level = clamp(roundTo(eq.level + dir * STEP, STEP), -15, 15)
    else eq.bands[param.band ?? 0] = clamp(roundTo(eq.bands[param.band ?? 0] + dir * STEP, STEP), -15, 15)
    pushAudio(false)
    render()
  },
  resetParam: () => {
    const eq = focused()
    const param = PARAMS[state.param]
    if (param.kind === 'gain') eq.gain = 0
    else if (param.kind === 'level') eq.level = 0
    else eq.bands[param.band ?? 0] = 0
    pushAudio(false)
    render()
  },
  selectParam: (index) => {
    state.param = clamp(index, 0, PARAMS.length - 1)
    render()
  },
  flatten: () => {
    focused().bands = emptyBands()
    pushAudio(false)
    setStatus(`EQ ${state.focus} FLAT`, 1100)
  },
  focusEq: (eq) => {
    state.focus = eq
    render()
  },
  toggleEq: (eq) => {
    const block = eq === 1 ? current().eq1 : current().eq2
    block.enabled = !block.enabled
    state.focus = eq
    pushAudio(true)
    setStatus(`EQ ${eq} ${block.enabled ? 'ON' : 'OFF'}`, 1000)
  },
  swapOrder: () => {
    current().order = current().order === '1>2' ? '2>1' : '1>2'
    pushAudio(true)
    setStatus(current().order === '1>2' ? 'ORDER 1 → 2' : 'ORDER 2 → 1', 1200)
  },
  toggleView: () => {
    state.view = state.view === 'focus' ? 'stack' : 'focus'
    render()
  },
  toggleAmp: () => {
    state.amp = !state.amp
    pushAudio(true)
    setStatus(state.amp ? 'AMP + CAB' : 'AMP OFF', 1000)
  },
  setMode: (mode) => {
    state.mode = mode
    setStatus(mode === 'scene' ? 'SCENE JUMP' : 'STOMP + SCENE', 1200)
  },
  bank: () => toggleBank(true),
  foot: (index) => {
    view.flashStomp(index)
    onFoot(index)
  },
  save: () => {
    clearConfirm()
    setStatus(persist() ? 'SAVED' : 'SAVE FAILED', 1400)
  },
  overwrite: () => {
    if (state.confirm !== 'overwrite') {
      armConfirm('overwrite')
      setStatus('OVERWRITE?', 2400)
      return
    }
    clearConfirm()
    setStatus(persist() ? 'OVERWROTE' : 'SAVE FAILED', 1400)
  },
  factory: () => {
    if (state.confirm !== 'factory') {
      armConfirm('factory')
      setStatus('RESET?', 2400)
      return
    }
    clearConfirm()
    state.scenes = createFactoryScenes()
    pushAudio(true)
    setStatus(persist() ? 'FACTORY' : 'SAVE FAILED', 1400)
  },
  play: () => {
    void togglePlay()
  },
  selectLoop: (id) => {
    if (id === 'take' && !take) return
    state.loop = id
    if (state.playing) loadCurrent()
    render()
  },
  rec: () => {
    void toggleRec()
  },
})

pushAudio(true)
render()

window.addEventListener(
  'pointerdown',
  () => {
    engine.ensure()
    state.power = engine.running
    pushAudio(true)
    render()
  },
  { capture: true, once: true },
)

window.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return
  const code = event.code
  if (code === 'ArrowLeft') {
    event.preventDefault()
    state.param = (state.param - 1 + PARAMS.length) % PARAMS.length
    render()
    return
  }
  if (code === 'ArrowRight') {
    event.preventDefault()
    state.param = (state.param + 1) % PARAMS.length
    render()
    return
  }
  if (code === 'ArrowUp' || code === 'Equal' || code === 'NumpadAdd') {
    event.preventDefault()
    viewNudge(1)
    return
  }
  if (code === 'ArrowDown' || code === 'Minus' || code === 'NumpadSubtract') {
    event.preventDefault()
    viewNudge(-1)
    return
  }
  if (code === 'Digit0' || code === 'Numpad0') {
    event.preventDefault()
    const eq = focused()
    const param = PARAMS[state.param]
    if (param.kind === 'gain') eq.gain = 0
    else if (param.kind === 'level') eq.level = 0
    else eq.bands[param.band ?? 0] = 0
    pushAudio(false)
    render()
    return
  }
  if (event.repeat) return
  if (code === 'Digit1' || code === 'Numpad1') {
    event.preventDefault()
    view.flashStomp(0)
    onFoot(0)
  } else if (code === 'Digit2' || code === 'Numpad2') {
    event.preventDefault()
    view.flashStomp(1)
    onFoot(1)
  } else if (code === 'Digit3' || code === 'Numpad3') {
    event.preventDefault()
    view.flashStomp(2)
    onFoot(2)
  } else if (code === 'Space') {
    event.preventDefault()
    void togglePlay()
  }
})

requestAnimationFrame(function meters() {
  const levels = engine.meters()
  view.setMeters(levels.inDb, levels.outDb)
  const running = engine.running
  if (running !== state.power) {
    state.power = running
    const lamp = document.getElementById('power')
    lamp?.classList.toggle('on', running)
  }
  requestAnimationFrame(meters)
})

function viewNudge(dir: -1 | 1): void {
  const eq = focused()
  const param = PARAMS[state.param]
  if (param.kind === 'gain') eq.gain = clamp(roundTo(eq.gain + dir * STEP, STEP), 0, 10)
  else if (param.kind === 'level') eq.level = clamp(roundTo(eq.level + dir * STEP, STEP), -15, 15)
  else eq.bands[param.band ?? 0] = clamp(roundTo(eq.bands[param.band ?? 0] + dir * STEP, STEP), -15, 15)
  pushAudio(false)
  render()
}

function onFoot(sw: 0 | 1 | 2): void {
  if (state.mode === 'scene') {
    const now = performance.now()
    if (lastStomp && now - lastStomp.at < 280 && bankChord(lastStomp.sw, sw)) {
      state.active = lastStomp.prev
      lastStomp = null
      toggleBank(true)
      return
    }
    lastStomp = { sw, at: now, prev: state.active }
    const bank = state.active < 3 ? 0 : 1
    recall(bank * 3 + sw, true)
    return
  }
  if (sw === 0) {
    const block = current().eq1
    block.enabled = !block.enabled
    state.focus = 1
    pushAudio(true)
    setStatus(`EQ 1 ${block.enabled ? 'ON' : 'OFF'}`, 900)
    return
  }
  if (sw === 1) {
    const block = current().eq2
    block.enabled = !block.enabled
    state.focus = 2
    pushAudio(true)
    setStatus(`EQ 2 ${block.enabled ? 'ON' : 'OFF'}`, 900)
    return
  }
  recall((state.active + 1) % 6, true)
}

function bankChord(a: number, b: number): boolean {
  const low = Math.min(a, b)
  const high = Math.max(a, b)
  return (low === 0 && high === 1) || (low === 1 && high === 2)
}

function toggleBank(announce: boolean): void {
  const slot = state.active % 3
  const nextBank = state.active < 3 ? 1 : 0
  recall(nextBank * 3 + slot, false)
  if (announce) setStatus(`BANK ${nextBank + 1}`, 1200)
}

function recall(index: number, announce: boolean): void {
  state.active = index
  pushAudio(true)
  if (announce) setStatus(current().name.toUpperCase(), 1200)
  else render()
}

function current(): Scene {
  return state.scenes[state.active]
}

function focused() {
  return state.focus === 1 ? current().eq1 : current().eq2
}

function pushAudio(structural: boolean): void {
  const scene = current()
  engine.sync({ order: scene.order, amp: state.amp, eq1: scene.eq1, eq2: scene.eq2 }, structural)
}

function persist(): boolean {
  const ok = saveRig({
    scenes: state.scenes,
    active: state.active,
    focus: state.focus,
    param: state.param,
    mode: state.mode,
    view: state.view,
    amp: state.amp,
  })
  if (ok) state.savedKey = scenesFingerprint(state.scenes)
  return ok
}

function setStatus(text: string, ms: number | null): void {
  state.status = text
  window.clearTimeout(statusTimer)
  render()
  if (ms == null) return
  statusTimer = window.setTimeout(() => {
    if (state.recording) return
    state.status = state.playing ? 'PLAY' : 'READY'
    render()
  }, ms)
}

function armConfirm(kind: 'overwrite' | 'factory'): void {
  state.confirm = kind
  window.clearTimeout(confirmTimer)
  confirmTimer = window.setTimeout(() => {
    state.confirm = null
    render()
  }, 2600)
}

function clearConfirm(): void {
  state.confirm = null
  window.clearTimeout(confirmTimer)
}

async function togglePlay(): Promise<void> {
  if (state.recording) return
  engine.ensure()
  state.power = engine.running
  if (state.playing) {
    engine.stop()
    state.playing = false
    setStatus('STOPPED', 1000)
    return
  }
  if (state.loop === 'take' && !take) {
    setStatus('NO TAKE', 1200)
    return
  }
  loadCurrent()
  engine.play()
  state.playing = true
  state.power = engine.running
  setStatus('PLAY', 900)
}

function loadCurrent(): void {
  if (state.loop === 'take') {
    if (!take) return
    const channel = take.getChannelData(0)
    engine.loadSamples(channel, take.sampleRate)
    return
  }
  const samples = renderLoop(state.loop, engine.sampleRate)
  engine.loadSamples(samples, engine.sampleRate)
}

async function toggleRec(): Promise<void> {
  if (state.recording) {
    engine.stopRecording()
    return
  }
  if (state.playing) {
    engine.stop()
    state.playing = false
  }
  state.recording = true
  state.status = 'REC 0.0'
  render()
  try {
    const buffer = await engine.recordTake((seconds) => {
      state.status = `REC ${seconds.toFixed(1)}`
      view.setStatus(state.status)
    })
    take = buffer
    state.takeReady = true
    state.recording = false
    state.loop = 'take'
    const peak = bufferPeak(buffer)
    engine.loadSamples(buffer.getChannelData(0), buffer.sampleRate)
    engine.play()
    state.playing = true
    state.power = engine.running
    setStatus(peak < 0.005 ? 'TOO QUIET' : 'TAKE READY', 1600)
  } catch (error) {
    state.recording = false
    const name = error instanceof DOMException ? error.name : ''
    const unsupported = error instanceof Error && error.message === 'unsupported'
    setStatus(unsupported ? 'REC UNSUPPORTED' : name === 'NotAllowedError' || name === 'SecurityError' ? 'MIC BLOCKED' : 'REC FAILED', 1800)
  }
}

function bufferPeak(buffer: AudioBuffer): number {
  const data = buffer.getChannelData(0)
  let peak = 0
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]))
  return peak
}

function render(): void {
  view.render(toModel())
}

function toModel(): ViewModel {
  const scene = current()
  const eq = focused()
  const param = PARAMS[state.param]
  const bank = state.active < 3 ? 0 : 1
  const slot = state.active % 3
  const loopTitle =
    state.loop === 'take'
      ? 'Take'
      : (LOOP_INFO.find((item) => item.id === state.loop)?.title ?? 'Clean Chords')
  return {
    sceneName: scene.name,
    scenePos: `B${bank + 1}·${'ABC'[slot]}`,
    status: state.status,
    order: scene.order,
    focus: state.focus,
    eq1: scene.eq1,
    eq2: scene.eq2,
    paramIndex: state.param,
    paramLabel: param.label,
    paramValue: param.kind === 'gain' ? formatGain(eq.gain) : paramValue(eq, param),
    selectedBand: param.kind === 'band' ? (param.band ?? null) : null,
    view: state.view,
    mode: state.mode,
    bankLabel: `BANK ${bank + 1}`,
    amp: state.amp,
    dirty: scenesFingerprint(state.scenes) !== state.savedKey,
    confirm: state.confirm,
    stomps: stompModels(bank, slot),
    hint: state.mode === 'scene' ? 'A+B  ·  B+C  CHANGES BANK' : 'A EQ1  ·  B EQ2  ·  C NEXT SCENE',
    inputLabel: state.recording ? 'RECORDING · MIC IS NOT MONITORED' : state.playing ? `INPUT · ${loopTitle}` : loopTitle,
    loop: state.loop,
    playing: state.playing,
    recording: state.recording,
    takeReady: state.takeReady,
    sampleRate: engine.sampleRate,
    power: state.power,
  }
}

function stompModels(bank: number, slot: number): ViewModel['stomps'] {
  if (state.mode === 'scene') {
    return [0, 1, 2].map((index) => {
      const scene = state.scenes[bank * 3 + index]
      const letter = 'ABC'[index]
      return {
        caption: scene.name,
        detail: '',
        lit: slot === index,
        aria: `Scene ${letter}: ${scene.name}`,
      }
    })
  }
  const scene = current()
  const next = state.scenes[(state.active + 1) % 6]
  return [
    {
      caption: `EQ 1\n${scene.eq1.enabled ? 'ON' : 'OFF'}`,
      detail: '',
      lit: scene.eq1.enabled,
      aria: `Toggle EQ 1, currently ${scene.eq1.enabled ? 'on' : 'off'}`,
    },
    {
      caption: `EQ 2\n${scene.eq2.enabled ? 'ON' : 'OFF'}`,
      detail: '',
      lit: scene.eq2.enabled,
      aria: `Toggle EQ 2, currently ${scene.eq2.enabled ? 'on' : 'off'}`,
    },
    {
      caption: `NEXT\n${next.name}`,
      detail: '',
      lit: false,
      aria: `Next scene: ${next.name}`,
    },
  ]
}
