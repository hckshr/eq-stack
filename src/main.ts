import './style.css'
import { PedalEngine } from './engine'
import { renderLoop } from './loops'
import { createFactoryScenes, loadRig, saveRig, scenesFingerprint } from './scenes'
import { bandsFor, rideLabel, rideTargets, sameBands } from './ride'
import {
  BOOST_GAIN_MAX,
  BOOST_GAIN_MIN,
  BOOST_LEVEL_MAX,
  BOOST_LEVEL_MIN,
  BUILTIN_SETS,
  DEFAULT_BOOST_GAIN,
  DEFAULT_BOOST_LEVEL,
  DEFAULT_EXP_MIDI,
  DEFAULT_EXP_SCREEN,
  DEFAULT_MIDI_CC,
  DEFAULT_MIDI_CHANNEL,
  DEFAULT_OUTPUT,
  EXP_TARGETS,
  OUTPUT_MAX,
  OUTPUT_MIN,
  PARAMS,
  clamp,
  emptyBands,
  expLabel,
  formatDb,
  formatGain,
  paramValue,
  roundTo,
  LOOP_INFO,
  type ExpTarget,
  type FocusEq,
  type FootMode,
  type LoopId,
  type Scene,
  type UiMode,
  type ViewMode,
} from './types'
import { STOMP_HOLD_MS, mount, type ViewModel } from './view'

const STEP = 0.5
const CHORD_MS = 280
const DOUBLE_MS = 340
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
  ui: 'play' as UiMode,
  amp: loaded?.amp ?? true,
  output: loaded?.output ?? DEFAULT_OUTPUT,
  boostLevel: loaded?.boostLevel ?? DEFAULT_BOOST_LEVEL,
  boostGain: loaded?.boostGain ?? DEFAULT_BOOST_GAIN,
  midiCc: loaded?.midiCc ?? DEFAULT_MIDI_CC,
  midiChannel: loaded?.midiChannel ?? DEFAULT_MIDI_CHANNEL,
  savedMidiCc: loaded?.midiCc ?? DEFAULT_MIDI_CC,
  savedMidiChannel: loaded?.midiChannel ?? DEFAULT_MIDI_CHANNEL,
  grab: false,
  grabEq: 1 as FocusEq,
  grabKey: 'b3',
  series: [] as number[],
  expPos: 0.5,
  expAnchor: null as { t: number; bases: number[] } | null,
  midiCaught: false,
  midiLast: null as number | null,
  midiLearning: false,
  midiInputs: 0,
  midiGate: 'idle' as 'idle' | 'unsupported' | 'blocked' | 'ready',
  boosting: false,
  boostHeld: [false, false, false] as [boolean, boolean, boolean],
  savedKey: scenesFingerprint(scenes),
  savedOutput: loaded?.output ?? DEFAULT_OUTPUT,
  savedBoostLevel: loaded?.boostLevel ?? DEFAULT_BOOST_LEVEL,
  savedBoostGain: loaded?.boostGain ?? DEFAULT_BOOST_GAIN,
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
let lastDouble: { sw: number; at: number } | null = null
const keyTimers = new Map<number, number>()
const keyHolding = new Set<number>()

const view = mount(document.getElementById('app')!, {
  cycleParam: (dir) => {
    state.param = (state.param + dir + PARAMS.length) % PARAMS.length
    render()
  },
  nudge: (dir) => nudgeParam(dir),
  resetParam: () => resetParam(),
  selectParam: (index) => {
    state.param = clamp(index, 0, PARAMS.length - 1)
    render()
  },
  flatten: () => {
    focused().bands = emptyBands()
    pushAudio()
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
    pushAudio()
    setStatus(`EQ ${eq} ${block.enabled ? 'ON' : 'OFF'}`, 1000)
  },
  swapOrder: () => {
    current().order = current().order === '1>2' ? '2>1' : '1>2'
    pushAudio()
    setStatus(current().order === '1>2' ? 'ORDER 1 → 2' : 'ORDER 2 → 1', 1200)
  },
  toggleView: () => {
    state.view = state.view === 'focus' ? 'stack' : 'focus'
    render()
  },
  toggleAmp: () => {
    state.amp = !state.amp
    pushAudio()
    setStatus(state.amp ? 'AMP + CAB' : 'AMP OFF', 1000)
  },
  setMode: (mode) => {
    state.mode = mode
    setStatus(mode === 'scene' ? 'SCENE JUMP' : 'STOMP + SCENE', 1200)
  },
  bank: () => toggleBank(true),
  foot: (index) => onFootTap(index),
  boostDown: (index) => boostDown(index),
  boostUp: (index) => boostUp(index),
  setUi: (ui) => setUi(ui),
  editHint: () => setStatus('HOLD TO EDIT', 1000),
  nudgeOutput: (dir) => nudgeOutput(dir),
  resetOutput: () => resetOutput(),
  nudgeEq: (eq, kind, dir) => nudgeEq(eq, kind, dir),
  setExp: (value) => setExpPos(value, true),
  cycleExp: (which) => cycleExp(which),
  learnMidi: () => {
    state.midiLearning = !state.midiLearning
    void enableMidi()
    render()
  },
  toggleRideBand: (eq, band) => toggleRideBand(eq, band),
  rideStop: (key) => rideStop(key),
  nudgeRide: (dir) => nudgeRide(dir),
  exitGrab: () => exitGrab(),
  keepSet: () => keepSet(),
  deleteSet: (name) => deleteSet(name),
  nudgeBoost: (which, dir) => nudgeBoost(which, dir),
  resetBoost: (which) => resetBoost(which),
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
    pushAudio()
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

pushAudio()
render()

window.addEventListener(
  'pointerdown',
  () => {
    engine.ensure()
    state.power = engine.running
    pushAudio()
    render()
  },
  { capture: true, once: true },
)

window.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return
  const code = event.code
  if (code === 'Escape') {
    event.preventDefault()
    if (state.ui === 'play' && state.grab) {
      exitGrab()
      return
    }
    if (state.ui === 'edit') setUi('play')
    return
  }
  if (code === 'BracketLeft' || code === 'BracketRight') {
    event.preventDefault()
    const dir = code === 'BracketRight' ? 1 : -1
    setExpPos(state.expPos + dir * 0.02, true)
    return
  }
  if (state.ui === 'play' && state.grab) {
    if (code === 'ArrowLeft') {
      event.preventDefault()
      stepRide(-1)
      return
    }
    if (code === 'ArrowRight') {
      event.preventDefault()
      stepRide(1)
      return
    }
    if (code === 'ArrowUp' || code === 'Equal' || code === 'NumpadAdd') {
      event.preventDefault()
      nudgeRide(1)
      return
    }
    if (code === 'ArrowDown' || code === 'Minus' || code === 'NumpadSubtract') {
      event.preventDefault()
      nudgeRide(-1)
      return
    }
    if (code === 'Digit0' || code === 'Numpad0') {
      event.preventDefault()
      zeroRide()
      return
    }
  }
  if (state.ui === 'play') {
    if (code === 'ArrowUp' || code === 'Equal' || code === 'NumpadAdd') {
      event.preventDefault()
      nudgeOutput(1)
      return
    }
    if (code === 'ArrowDown' || code === 'Minus' || code === 'NumpadSubtract') {
      event.preventDefault()
      nudgeOutput(-1)
      return
    }
    if (code === 'Digit0' || code === 'Numpad0') {
      event.preventDefault()
      resetOutput()
      return
    }
    if (code === 'ArrowLeft') {
      event.preventDefault()
      cycleLoop(-1)
      return
    }
    if (code === 'ArrowRight') {
      event.preventDefault()
      cycleLoop(1)
      return
    }
  } else {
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
      nudgeParam(1)
      return
    }
    if (code === 'ArrowDown' || code === 'Minus' || code === 'NumpadSubtract') {
      event.preventDefault()
      nudgeParam(-1)
      return
    }
    if (code === 'Digit0' || code === 'Numpad0') {
      event.preventDefault()
      resetParam()
      return
    }
  }
  if (event.repeat) return
  const stomp = stompIndex(code)
  if (stomp !== null) {
    event.preventDefault()
    if (keyTimers.has(stomp) || keyHolding.has(stomp)) return
    view.setKeyDown(stomp, true)
    const timer = window.setTimeout(() => {
      keyTimers.delete(stomp)
      keyHolding.add(stomp)
      boostDown(stomp)
    }, STOMP_HOLD_MS)
    keyTimers.set(stomp, timer)
    return
  }
  if (code === 'KeyD') {
    event.preventDefault()
    if (state.grab) exitGrab()
    else enterGrab(state.focus, 'b3')
    return
  }
  if (code === 'KeyE') {
    event.preventDefault()
    setUi('edit')
    return
  }
  if (code === 'Space') {
    event.preventDefault()
    void togglePlay()
  }
})

window.addEventListener('keyup', (event) => {
  const stomp = stompIndex(event.code)
  if (stomp === null) return
  view.setKeyDown(stomp, false)
  const timer = keyTimers.get(stomp)
  if (timer) {
    window.clearTimeout(timer)
    keyTimers.delete(stomp)
    view.flashStomp(stomp)
    onFootTap(stomp)
    return
  }
  if (keyHolding.has(stomp)) {
    keyHolding.delete(stomp)
    boostUp(stomp)
  }
})

window.addEventListener('blur', () => releaseAllBoosts())
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseAllBoosts()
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

function nudgeParam(dir: -1 | 1): void {
  const eq = focused()
  const param = PARAMS[state.param]
  if (param.kind === 'gain') eq.gain = clamp(roundTo(eq.gain + dir * STEP, STEP), 0, 10)
  else if (param.kind === 'level') eq.level = clamp(roundTo(eq.level + dir * STEP, STEP), -15, 15)
  else eq.bands[param.band ?? 0] = clamp(roundTo(eq.bands[param.band ?? 0] + dir * STEP, STEP), -15, 15)
  pushAudio()
  render()
}

function resetParam(): void {
  const eq = focused()
  const param = PARAMS[state.param]
  if (param.kind === 'gain') eq.gain = 0
  else if (param.kind === 'level') eq.level = 0
  else eq.bands[param.band ?? 0] = 0
  pushAudio()
  render()
}

function nudgeOutput(dir: -1 | 1): void {
  state.output = clamp(roundTo(state.output + dir * STEP, STEP), OUTPUT_MIN, OUTPUT_MAX)
  pushAudio()
  render()
}

function resetOutput(): void {
  state.output = 0
  pushAudio()
  render()
}

function nudgeBoost(which: 'level' | 'gain', dir: -1 | 1): void {
  if (which === 'level') {
    state.boostLevel = clamp(roundTo(state.boostLevel + dir * STEP, STEP), BOOST_LEVEL_MIN, BOOST_LEVEL_MAX)
  } else {
    state.boostGain = clamp(roundTo(state.boostGain + dir * STEP, STEP), BOOST_GAIN_MIN, BOOST_GAIN_MAX)
  }
  if (state.boosting) pushAudio()
  render()
}

function resetBoost(which: 'level' | 'gain'): void {
  if (which === 'level') state.boostLevel = 0
  else state.boostGain = 0
  if (state.boosting) pushAudio()
  render()
}

function setUi(ui: UiMode): void {
  if (state.ui === ui) return
  if (ui === 'edit') state.grab = false
  state.ui = ui
  render()
  if (ui === 'play') window.scrollTo(0, 0)
}

function stompIndex(code: string): 0 | 1 | 2 | null {
  if (code === 'Digit1' || code === 'Numpad1') return 0
  if (code === 'Digit2' || code === 'Numpad2') return 1
  if (code === 'Digit3' || code === 'Numpad3') return 2
  return null
}

function boostDown(index: 0 | 1 | 2): void {
  if (state.boostHeld[index]) return
  state.boostHeld[index] = true
  state.boosting = true
  pushAudio()
  render()
}

function boostUp(index: 0 | 1 | 2): void {
  if (!state.boostHeld[index]) return
  state.boostHeld[index] = false
  state.boosting = state.boostHeld.some(Boolean)
  pushAudio()
  render()
}

function releaseAllBoosts(): void {
  for (const index of [0, 1, 2] as const) {
    const timer = keyTimers.get(index)
    if (timer) window.clearTimeout(timer)
    keyTimers.delete(index)
    keyHolding.delete(index)
    state.boostHeld[index] = false
  }
  view.clearKeyHolds()
  if (!state.boosting) return
  state.boosting = false
  pushAudio()
  render()
}

function onFootTap(sw: 0 | 1 | 2): void {
  const now = performance.now()
  if (state.grab) {
    if (lastDouble && lastDouble.sw === sw && now - lastDouble.at < DOUBLE_MS) {
      lastDouble = null
      exitGrab()
      return
    }
    lastDouble = { sw, at: now }
    if (sw === 2) exitGrab()
    else stepRide(sw === 0 ? -1 : 1)
    return
  }
  if (lastDouble && lastDouble.sw === sw && now - lastDouble.at < DOUBLE_MS) {
    lastDouble = null
    lastStomp = null
    enterGrab(state.focus, 'b3')
    return
  }
  lastDouble = { sw, at: now }
  onFoot(sw)
}

function enterGrab(eq: FocusEq, key: string): void {
  state.grab = true
  state.grabEq = eq
  state.focus = eq
  state.grabKey = key
  state.series = []
  state.expAnchor = null
  render()
}

function exitGrab(): void {
  if (!state.grab) return
  state.grab = false
  state.series = []
  state.expAnchor = null
  render()
}

function stepRide(dir: -1 | 1): void {
  const list = rideTargets(current())
  if (list.length === 0) return
  let index = list.findIndex((target) => target.key === state.grabKey)
  if (index < 0) index = state.series[0] ?? 3
  const next = (index + dir + list.length) % list.length
  state.grabKey = list[next].key
  state.series = []
  state.expAnchor = null
  render()
}

function rideStop(key: string): void {
  state.grab = true
  state.grabKey = key
  state.series = []
  state.expAnchor = null
  render()
}

function toggleRideBand(eq: FocusEq, band: number): void {
  if (!state.grab || state.grabEq !== eq) {
    enterGrab(eq, `b${band}`)
    return
  }
  const selected = bandsFor(current(), state.grabKey, state.series)
  let next: number[]
  if (selected.length === 1 && selected[0] === band && state.grabKey.startsWith('b')) return
  if (selected.includes(band) && selected.length > 1) next = selected.filter((index) => index !== band)
  else next = [...new Set([...selected, band])].sort((a, b) => a - b)
  if (next.length <= 1) {
    state.grabKey = `b${next[0] ?? band}`
    state.series = []
  } else {
    state.grabKey = 'series'
    state.series = next
  }
  state.expAnchor = null
  render()
}

function nudgeRide(dir: -1 | 1): void {
  if (!state.grab) return
  const eq = state.grabEq === 1 ? current().eq1 : current().eq2
  for (const index of bandsFor(current(), state.grabKey, state.series)) {
    eq.bands[index] = clamp(roundTo((eq.bands[index] ?? 0) + dir * STEP, STEP), -15, 15)
  }
  state.expAnchor = null
  pushAudio()
  render()
}

function zeroRide(): void {
  if (!state.grab) return
  const eq = state.grabEq === 1 ? current().eq1 : current().eq2
  for (const index of bandsFor(current(), state.grabKey, state.series)) eq.bands[index] = 0
  state.expAnchor = null
  pushAudio()
  render()
}

function nudgeEq(eqNum: FocusEq, kind: 'gain' | 'level', dir: -1 | 1): void {
  const eq = eqNum === 1 ? current().eq1 : current().eq2
  if (kind === 'gain') eq.gain = clamp(roundTo(eq.gain + dir * STEP, STEP), 0, 10)
  else eq.level = clamp(roundTo(eq.level + dir * STEP, STEP), -15, 15)
  state.focus = eqNum
  pushAudio()
  render()
}

function keepSet(): void {
  if (!state.grab) return
  const bands = bandsFor(current(), state.grabKey, state.series)
  if (bands.length < 2) return
  if (BUILTIN_SETS.some((set) => sameBands(set.bands, bands))) return
  const scene = current()
  const sets = scene.bandSets ?? []
  if (sets.some((set) => sameBands(set.bands, bands))) return
  const name = `Set ${sets.length + 1}`
  scene.bandSets = [...sets, { name, bands: [...bands] }].slice(0, 4)
  state.grabKey = `s:${name}`
  state.series = []
  state.expAnchor = null
  render()
}

function deleteSet(name: string): void {
  const scene = current()
  scene.bandSets = (scene.bandSets ?? []).filter((set) => set.name !== name)
  if (state.grabKey === `s:${name}`) {
    state.grabKey = 'b3'
    state.series = []
    state.expAnchor = null
  }
  render()
}

function sceneExp(which: 'screen' | 'midi'): ExpTarget {
  const scene = current()
  if (which === 'screen') return scene.expScreen ?? DEFAULT_EXP_SCREEN
  return scene.expMidi ?? DEFAULT_EXP_MIDI
}

function cycleExp(which: 'screen' | 'midi'): void {
  const scene = current()
  const currentId = sceneExp(which)
  const index = EXP_TARGETS.findIndex((item) => item.id === currentId)
  const next = EXP_TARGETS[(index + 1) % EXP_TARGETS.length].id
  if (which === 'screen') scene.expScreen = next
  else {
    scene.expMidi = next
    state.midiCaught = false
    state.midiLast = null
  }
  state.expAnchor = null
  render()
}

function setExpPos(value: number, fromUser: boolean): void {
  state.expPos = clamp(value, 0, 1)
  if (fromUser) applyTarget(sceneExp('screen'), state.expPos)
  else render()
}

function applyTarget(target: ExpTarget, amount: number): void {
  if (target === 'off') {
    render()
    return
  }
  if (target === 'bands') {
    if (!state.grab) {
      render()
      return
    }
    applyBandPedal(amount)
    return
  }
  const scene = current()
  if (target === 'eq1.gain') scene.eq1.gain = gainFromPedal(amount)
  else if (target === 'eq1.level') scene.eq1.level = dbFromPedal(amount)
  else if (target === 'eq2.gain') scene.eq2.gain = gainFromPedal(amount)
  else if (target === 'eq2.level') scene.eq2.level = dbFromPedal(amount)
  else state.output = dbFromPedal(amount)
  pushAudio()
  render()
}

function gainFromPedal(amount: number): number {
  return clamp(roundTo(amount * 10, 0.1), 0, 10)
}

function dbFromPedal(amount: number): number {
  return clamp(roundTo(-15 + amount * 30, 0.1), -15, 15)
}

function applyBandPedal(amount: number): void {
  const eq = state.grabEq === 1 ? current().eq1 : current().eq2
  const selected = bandsFor(current(), state.grabKey, state.series)
  if (!state.expAnchor) {
    state.expAnchor = { t: amount, bases: [...eq.bands] }
    render()
    return
  }
  const delta = (amount - state.expAnchor.t) * 30
  for (const index of selected) {
    const base = state.expAnchor.bases[index] ?? 0
    eq.bands[index] = clamp(roundTo(base + delta, 0.1), -15, 15)
  }
  pushAudio()
  render()
}

function normalizeTarget(target: ExpTarget): number {
  const scene = current()
  if (target === 'eq1.gain') return scene.eq1.gain / 10
  if (target === 'eq2.gain') return scene.eq2.gain / 10
  if (target === 'eq1.level') return (scene.eq1.level + 15) / 30
  if (target === 'eq2.level') return (scene.eq2.level + 15) / 30
  if (target === 'output') return (state.output + 15) / 30
  if (target === 'bands' && state.grab) {
    const eq = state.grabEq === 1 ? scene.eq1 : scene.eq2
    const selected = bandsFor(scene, state.grabKey, state.series)
    const average = selected.reduce((sum, index) => sum + (eq.bands[index] ?? 0), 0) / selected.length
    return (average + 15) / 30
  }
  return state.expPos
}

function crossed(current: number, previous: number, next: number): boolean {
  return (previous <= current && next >= current) || (previous >= current && next <= current)
}

let midiAccess: MIDIAccess | null = null

async function enableMidi(): Promise<void> {
  if (midiAccess) return
  if (!navigator.requestMIDIAccess) {
    state.midiGate = 'unsupported'
    return
  }
  try {
    midiAccess = await navigator.requestMIDIAccess()
    bindMidiInputs()
    midiAccess.onstatechange = () => bindMidiInputs()
    state.midiGate = 'ready'
  } catch {
    state.midiGate = 'blocked'
  }
  render()
}

function bindMidiInputs(): void {
  if (!midiAccess) return
  let count = 0
  midiAccess.inputs.forEach((input) => {
    count += 1
    input.onmidimessage = (event) => onMidi(event)
  })
  state.midiInputs = count
  render()
}

function onMidi(event: MIDIMessageEvent): void {
  const data = event.data
  if (!data || data.length < 3) return
  const status = data[0]
  if ((status & 0xf0) !== 0xb0) return
  const cc = data[1]
  const value = data[2]
  const channel = (status & 0x0f) + 1
  if (state.midiLearning) {
    state.midiCc = cc
    state.midiChannel = channel
    state.midiLearning = false
    state.midiCaught = false
    state.midiLast = null
    render()
    return
  }
  if (cc !== state.midiCc || channel !== state.midiChannel) return
  const amount = value / 127
  const target = sceneExp('midi')
  if (target === 'off') return
  if (!state.midiCaught) {
    const here = normalizeTarget(target)
    if (state.midiLast != null && crossed(here, state.midiLast, amount)) state.midiCaught = true
    state.midiLast = amount
    if (!state.midiCaught) {
      render()
      return
    }
  }
  applyTarget(target, amount)
}

function onFoot(sw: 0 | 1 | 2): void {
  if (state.mode === 'scene') {
    const now = performance.now()
    if (lastStomp && now - lastStomp.at < CHORD_MS && bankChord(lastStomp.sw, sw)) {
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
    pushAudio()
    setStatus(`EQ 1 ${block.enabled ? 'ON' : 'OFF'}`, 900)
    return
  }
  if (sw === 1) {
    const block = current().eq2
    block.enabled = !block.enabled
    state.focus = 2
    pushAudio()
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
  const next = ((index % 6) + 6) % 6
  const changed = state.active !== next
  state.active = next
  state.midiCaught = false
  state.midiLast = null
  state.expAnchor = null
  pushAudio()
  if (announce) setStatus(current().name.toUpperCase(), 1200)
  else render()
  if (changed) view.flashScene()
}

function current(): Scene {
  return state.scenes[state.active]
}

function focused() {
  return state.focus === 1 ? current().eq1 : current().eq2
}

function pushAudio(): void {
  const scene = current()
  engine.sync({
    order: scene.order,
    amp: state.amp,
    eq1: scene.eq1,
    eq2: scene.eq2,
    outputDb: state.output,
    boostActive: state.boosting,
    boostLevel: state.boostLevel,
    boostGain: state.boostGain,
  })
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
    output: state.output,
    boostLevel: state.boostLevel,
    boostGain: state.boostGain,
    midiCc: state.midiCc,
    midiChannel: state.midiChannel,
  })
  if (ok) {
    state.savedKey = scenesFingerprint(state.scenes)
    state.savedOutput = state.output
    state.savedBoostLevel = state.boostLevel
    state.savedBoostGain = state.boostGain
    state.savedMidiCc = state.midiCc
    state.savedMidiChannel = state.midiChannel
  }
  return ok
}

function isDirty(): boolean {
  return (
    scenesFingerprint(state.scenes) !== state.savedKey ||
    state.output !== state.savedOutput ||
    state.boostLevel !== state.savedBoostLevel ||
    state.boostGain !== state.savedBoostGain ||
    state.midiCc !== state.savedMidiCc ||
    state.midiChannel !== state.savedMidiChannel
  )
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

function cycleLoop(dir: -1 | 1): void {
  const ids: (LoopId | 'take')[] = ['clean', 'blues', 'chug', 'lead']
  if (state.takeReady) ids.push('take')
  const index = Math.max(0, ids.indexOf(state.loop))
  state.loop = ids[(index + dir + ids.length) % ids.length]
  if (state.playing) loadCurrent()
  render()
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

function heardOutput(): number {
  return state.output + (state.boosting ? state.boostLevel : 0)
}

function banner(): string {
  if (state.boosting) return 'BOOST'
  if (state.recording) return state.status
  if (state.grab) return 'RIDE'
  const named = current().name.toUpperCase()
  if (state.status !== 'READY' && state.status !== 'PLAY' && state.status !== named) return state.status
  return state.mode === 'scene' ? 'SCENE JUMP' : 'STOMP + SCENE'
}

function toModel(): ViewModel {
  const scene = current()
  const eq = focused()
  const param = PARAMS[state.param]
  const bank = state.active < 3 ? 0 : 1
  const slot = state.active % 3
  const loopTitle =
    state.loop === 'take' ? 'Take' : (LOOP_INFO.find((item) => item.id === state.loop)?.title ?? 'Clean Chords')
  return {
    ui: state.ui,
    sceneName: scene.name,
    sceneIndex: state.active,
    scenePos: `BANK ${bank + 1} · ${'ABC'[slot]}`,
    banner: banner(),
    status: state.status,
    order: scene.order,
    orderLabel: scene.order === '1>2' ? '1 → 2' : '2 → 1',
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
    dirty: isDirty(),
    confirm: state.confirm,
    stomps: stompModels(bank, slot),
    hint: state.grab
      ? 'Tap bands to stack a set · A/B move · C or double-tap exits'
      : state.mode === 'scene'
        ? 'Hold boosts · double-tap a switch to ride bands · A+B changes bank'
        : 'Hold boosts · double-tap a switch to ride bands',
    keys:
      state.ui === 'play'
        ? state.grab
          ? 'left/right band · up/down cut · [ ] pedal · 0 zero · D or esc exit · 1 2 3 feet'
          : '1 2 3 stomp · hold boost · double-tap ride · up/down output · [ ] pedal · D ride · E edit'
        : 'left/right param · up/down value · 0 reset · 1 2 3 stomp · space play · esc play',
    inputLabel: state.recording ? 'RECORDING · MIC IS NOT MONITORED' : state.playing ? `INPUT · ${loopTitle}` : loopTitle,
    loop: state.loop,
    playing: state.playing,
    recording: state.recording,
    takeReady: state.takeReady,
    sampleRate: engine.sampleRate,
    power: state.power,
    boosting: state.boosting,
    outputText: formatDb(heardOutput()),
    outputBaseText: formatDb(state.output),
    boostLevelText: formatDb(state.boostLevel),
    boostGainText: formatGain(state.boostGain),
    grab: state.grab,
    grabEq: state.grabEq,
    grabBands: state.grab ? bandsFor(scene, state.grabKey, state.series) : [],
    grabLabel: state.grab ? `EQ ${state.grabEq} · ${rideLabel(scene, state.grabKey, state.series)}` : '',
    grabValue: grabValueText(scene),
    eqGainText: [formatGain(scene.eq1.gain), formatGain(scene.eq2.gain)],
    eqLevelText: [formatDb(scene.eq1.level), formatDb(scene.eq2.level)],
    expPos: state.expPos,
    expScreenLabel: expLabel(scene.expScreen ?? DEFAULT_EXP_SCREEN),
    expMidiLabel: expLabel(scene.expMidi ?? DEFAULT_EXP_MIDI),
    midiStatus: midiStatusText(),
    midiLearning: state.midiLearning,
    rideStops: state.grab
      ? rideTargets(scene).map((target) => ({
          key: target.key,
          label: target.label,
          on:
            state.grabKey === 'series'
              ? target.bands.length === 1 && state.series.includes(target.bands[0] ?? -1)
              : target.key === state.grabKey,
        }))
      : [],
    customSets: (scene.bandSets ?? []).map((set) => ({ name: set.name })),
  }
}

function grabValueText(scene: Scene): string {
  if (!state.grab) return ''
  const eq = state.grabEq === 1 ? scene.eq1 : scene.eq2
  const selected = bandsFor(scene, state.grabKey, state.series)
  if (selected.length === 0) return '0.0 dB'
  const average = selected.reduce((sum, index) => sum + (eq.bands[index] ?? 0), 0) / selected.length
  return formatDb(average)
}

function midiStatusText(): string {
  if (state.midiLearning) return 'Move the pedal to learn its CC'
  if (state.midiGate === 'unsupported') return 'This browser has no MIDI'
  if (state.midiGate === 'blocked') return 'MIDI permission blocked'
  if (state.midiGate === 'idle') return `CC ${state.midiCc} · ch ${state.midiChannel} · tap Learn`
  if (state.midiInputs === 0) return 'No MIDI input connected'
  const live = state.midiCaught ? 'live' : 'catch'
  return `CC ${state.midiCc} · ch ${state.midiChannel} · ${live}`
}

function shortScene(name: string): string {
  const trimmed = name.trim().replace(/\s+(boost|od|push)$/i, '')
  return trimmed || name.trim()
}

function stompModels(bank: number, slot: number): ViewModel['stomps'] {
  const letters = ['A', 'B', 'C'] as const
  if (state.grab) {
    const list = rideTargets(current())
    let index = list.findIndex((target) => target.key === state.grabKey)
    if (index < 0) index = state.series[0] ?? 3
    const prev = list[(index - 1 + list.length) % list.length]
    const next = list[(index + 1) % list.length]
    return [
      {
        caption: `A: ${prev?.label ?? 'Prev'}`,
        lit: false,
        held: state.boostHeld[0],
        aria: `Previous ride target, ${prev?.label ?? 'previous'}. Hold for boost.`,
      },
      {
        caption: `B: ${next?.label ?? 'Next'}`,
        lit: false,
        held: state.boostHeld[1],
        aria: `Next ride target, ${next?.label ?? 'next'}. Hold for boost.`,
      },
      {
        caption: 'C: Exit',
        lit: false,
        held: state.boostHeld[2],
        aria: 'Exit band ride. Hold for boost. Double-tap also exits.',
      },
    ]
  }
  if (state.mode === 'scene') {
    return [0, 1, 2].map((index) => {
      const scene = state.scenes[bank * 3 + index]
      const letter = letters[index]
      const title = shortScene(scene.name)
      return {
        caption: `${letter}: ${title}`,
        lit: slot === index,
        held: state.boostHeld[index],
        aria: `Switch ${letter}, select ${scene.name}. Hold for boost.`,
      }
    })
  }
  const scene = current()
  const next = state.scenes[(state.active + 1) % 6]
  const nextTitle = shortScene(next.name)
  return [
    {
      caption: `A: EQ 1 ${scene.eq1.enabled ? 'Off' : 'On'}`,
      lit: scene.eq1.enabled,
      held: state.boostHeld[0],
      aria: `Switch A, turn EQ 1 ${scene.eq1.enabled ? 'off' : 'on'}. Hold for boost.`,
    },
    {
      caption: `B: EQ 2 ${scene.eq2.enabled ? 'Off' : 'On'}`,
      lit: scene.eq2.enabled,
      held: state.boostHeld[1],
      aria: `Switch B, turn EQ 2 ${scene.eq2.enabled ? 'off' : 'on'}. Hold for boost.`,
    },
    {
      caption: `C: ${nextTitle}`,
      lit: false,
      held: state.boostHeld[2],
      aria: `Switch C, go to ${next.name}. Hold for boost.`,
    },
  ]
}
