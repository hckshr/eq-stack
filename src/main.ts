import './style.css'
import { PedalEngine } from './engine'
import { renderLoop } from './loops'
import { createEmptyScenes, flatEq, guideEntries, loadRig, saveRig, scenesFingerprint, slotEmpty } from './scenes'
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
  cloneEq,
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
import { mount, type ViewModel } from './view'

const STEP = 0.5
const engine = new PedalEngine()
const loaded = loadRig()
const scenes = loaded?.scenes ?? createEmptyScenes()
const boot = scenes[loaded?.active ?? 0] ?? scenes[0]
const bootLive = loaded?.live
const fresh = flatEq()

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
  liveEq1: cloneEq(bootLive?.eq1 ?? (loaded ? boot.eq1 : fresh)),
  liveEq2: cloneEq(bootLive?.eq2 ?? (loaded ? boot.eq2 : fresh)),
  liveOrder: bootLive?.order ?? (loaded ? boot.order : '1>2'),
  savedKey: scenesFingerprint(scenes),
  savedOutput: loaded?.output ?? DEFAULT_OUTPUT,
  savedBoostLevel: loaded?.boostLevel ?? DEFAULT_BOOST_LEVEL,
  savedBoostGain: loaded?.boostGain ?? DEFAULT_BOOST_GAIN,
  savedLive: '',
  status: 'READY',
  confirm: null as 'overwrite' | 'factory' | null,
  loop: 'clean' as LoopId | 'take',
  playing: false,
  recording: false,
  takeReady: false,
  power: false,
}

state.savedLive = liveFingerprint()

let take: AudioBuffer | null = null
let statusTimer = 0
let confirmTimer = 0
type Sw = 0 | 1 | 2 | 3
const switchDepth = [0, 0, 0, 0]
const switchAte = [false, false, false, false]
let comboEq1 = false
let comboEq2 = false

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
    mirror(state.focus)
    pushAudio()
    setStatus(`EQ ${state.focus} FLAT`, 1100)
  },
  focusEq: (eq) => {
    state.focus = eq
    render()
  },
  toggleEq: (eq) => toggleEnabled(eq),
  swapOrder: () => swapLive(),
  toggleView: () => {
    state.view = state.view === 'focus' ? 'stack' : 'focus'
    render()
  },
  toggleAmp: () => {
    state.amp = !state.amp
    pushAudio()
    setStatus(state.amp ? 'AMP + CAB' : 'AMP OFF', 1000)
  },
  switchDown: (index) => switchDown(index),
  switchUp: (index) => switchUp(index),
  boostSet: (on) => boostSet(on),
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
      setStatus('CLEAR ALL?', 2400)
      return
    }
    clearConfirm()
    state.scenes = createEmptyScenes()
    state.active = 0
    state.liveEq1 = flatEq()
    state.liveEq2 = flatEq()
    state.liveOrder = '1>2'
    state.grab = false
    pushAudio()
    setStatus(persist() ? 'EMPTIED' : 'SAVE FAILED', 1400)
  },
  loadGuide: (index) => loadGuide(index),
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
    if (event.repeat || switchDepth[stomp] > 0) return
    view.setKeyDown(stomp, true)
    switchDown(stomp)
    return
  }
  if (code === 'KeyB') {
    event.preventDefault()
    if (event.repeat) return
    boostSet(true)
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
  if (event.code === 'KeyB') {
    boostSet(false)
    return
  }
  const stomp = stompIndex(event.code)
  if (stomp === null) return
  view.setKeyDown(stomp, false)
  switchUp(stomp)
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
  mirror(state.focus)
  pushAudio()
  render()
}

function resetParam(): void {
  const eq = focused()
  const param = PARAMS[state.param]
  if (param.kind === 'gain') eq.gain = 0
  else if (param.kind === 'level') eq.level = 0
  else eq.bands[param.band ?? 0] = 0
  mirror(state.focus)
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

function stompIndex(code: string): Sw | null {
  if (code === 'Digit1' || code === 'Numpad1') return 0
  if (code === 'Digit2' || code === 'Numpad2') return 1
  if (code === 'Digit3' || code === 'Numpad3') return 2
  if (code === 'Digit4' || code === 'Numpad4') return 3
  return null
}

function boostSet(on: boolean): void {
  if (state.boosting === on) return
  state.boosting = on
  pushAudio()
  render()
}

function releaseAllBoosts(): void {
  switchDepth.fill(0)
  switchAte.fill(false)
  comboEq1 = false
  comboEq2 = false
  view.clearKeyHolds()
  if (!state.boosting) {
    render()
    return
  }
  state.boosting = false
  pushAudio()
  render()
}

function switchDown(index: Sw): void {
  switchDepth[index] += 1
  if (switchDepth[index] !== 1) return
  considerCombo()
}

function switchUp(index: Sw): void {
  if (switchDepth[index] === 0) return
  switchDepth[index] -= 1
  if (switchDepth[index] > 0) return
  const ate = switchAte[index]
  switchAte[index] = false
  if (!down(0) || !down(3)) comboEq1 = false
  if (!down(1) || !down(3)) comboEq2 = false
  if (!ate) onSwitch(index)
}

function down(index: Sw): boolean {
  return switchDepth[index] > 0
}

function considerCombo(): void {
  if (!down(3)) return
  if (down(0) && !comboEq1) {
    comboEq1 = true
    switchAte[0] = true
    switchAte[3] = true
    toggleInclude(1)
  }
  if (down(1) && !comboEq2) {
    comboEq2 = true
    switchAte[1] = true
    switchAte[3] = true
    toggleInclude(2)
  }
}

function onSwitch(index: Sw): void {
  if (index === 0) toggleEnabled(1)
  else if (index === 1) toggleEnabled(2)
  else if (index === 2) swapLive()
  else cyclePreset()
}

function toggleEnabled(eq: FocusEq): void {
  const block = eq === 1 ? state.liveEq1 : state.liveEq2
  block.enabled = !block.enabled
  state.focus = eq
  mirror(eq)
  pushAudio()
  setStatus(`EQ ${eq} ${block.enabled ? 'ON' : 'OFF'}`, 1000)
}

function swapLive(): void {
  state.liveOrder = state.liveOrder === '1>2' ? '2>1' : '1>2'
  current().order = state.liveOrder
  pushAudio()
  setStatus(state.liveOrder === '1>2' ? '1 → 2' : '2 → 1', 1200)
}

function cyclePreset(): void {
  recall((state.active + 1) % 6, true)
}

function toggleInclude(eq: FocusEq): void {
  const scene = current()
  if (eq === 1) {
    if (scene.eq1Included !== false) {
      scene.eq1Included = false
      setStatus('EQ 1 CLEARED', 1400)
      return
    }
    nameFreshSlot(scene)
    scene.eq1 = cloneEq(state.liveEq1)
    scene.eq1Included = true
    setStatus('EQ 1 SAVED', 1400)
    return
  }
  if (scene.eq2Included !== false) {
    scene.eq2Included = false
    setStatus('EQ 2 CLEARED', 1400)
    return
  }
  nameFreshSlot(scene)
  scene.eq2 = cloneEq(state.liveEq2)
  scene.eq2Included = true
  setStatus('EQ 2 SAVED', 1400)
}

function nameFreshSlot(scene: Scene): void {
  if (!slotEmpty(scene)) return
  if (!scene.name || scene.name.toLowerCase() === 'empty') scene.name = `Preset ${state.active + 1}`
}

function loadGuide(index: number): void {
  const recipe = guideEntries()[index]
  if (!recipe) return
  const scene = current()
  scene.name = recipe.scene.name
  scene.order = recipe.scene.order
  scene.eq1 = cloneEq(recipe.scene.eq1)
  scene.eq2 = cloneEq(recipe.scene.eq2)
  scene.eq1Included = true
  scene.eq2Included = true
  state.liveEq1 = cloneEq(recipe.scene.eq1)
  state.liveEq2 = cloneEq(recipe.scene.eq2)
  state.liveOrder = recipe.scene.order
  state.expAnchor = null
  pushAudio()
  setStatus(persist() ? 'LOADED' : 'SAVE FAILED', 1400)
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
  const eq = state.grabEq === 1 ? state.liveEq1 : state.liveEq2
  for (const index of bandsFor(current(), state.grabKey, state.series)) {
    eq.bands[index] = clamp(roundTo((eq.bands[index] ?? 0) + dir * STEP, STEP), -15, 15)
  }
  state.expAnchor = null
  mirror(state.grabEq)
  pushAudio()
  render()
}

function zeroRide(): void {
  if (!state.grab) return
  const eq = state.grabEq === 1 ? state.liveEq1 : state.liveEq2
  for (const index of bandsFor(current(), state.grabKey, state.series)) eq.bands[index] = 0
  state.expAnchor = null
  mirror(state.grabEq)
  pushAudio()
  render()
}

function nudgeEq(eqNum: FocusEq, kind: 'gain' | 'level', dir: -1 | 1): void {
  const eq = eqNum === 1 ? state.liveEq1 : state.liveEq2
  if (kind === 'gain') eq.gain = clamp(roundTo(eq.gain + dir * STEP, STEP), 0, 10)
  else eq.level = clamp(roundTo(eq.level + dir * STEP, STEP), -15, 15)
  state.focus = eqNum
  mirror(eqNum)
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
  if (target === 'eq1.gain') state.liveEq1.gain = gainFromPedal(amount)
  else if (target === 'eq1.level') state.liveEq1.level = dbFromPedal(amount)
  else if (target === 'eq2.gain') state.liveEq2.gain = gainFromPedal(amount)
  else if (target === 'eq2.level') state.liveEq2.level = dbFromPedal(amount)
  else state.output = dbFromPedal(amount)
  if (target.startsWith('eq1')) mirror(1)
  else if (target.startsWith('eq2')) mirror(2)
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
  const eq = state.grabEq === 1 ? state.liveEq1 : state.liveEq2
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
  mirror(state.grabEq)
  pushAudio()
  render()
}

function normalizeTarget(target: ExpTarget): number {
  const scene = current()
  if (target === 'eq1.gain') return state.liveEq1.gain / 10
  if (target === 'eq2.gain') return state.liveEq2.gain / 10
  if (target === 'eq1.level') return (state.liveEq1.level + 15) / 30
  if (target === 'eq2.level') return (state.liveEq2.level + 15) / 30
  if (target === 'output') return (state.output + 15) / 30
  if (target === 'bands' && state.grab) {
    const eq = state.grabEq === 1 ? state.liveEq1 : state.liveEq2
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

function recall(index: number, announce: boolean): void {
  const next = ((index % 6) + 6) % 6
  const scene = state.scenes[next]
  const changed = state.active !== next
  if (scene.eq1Included !== false) state.liveEq1 = cloneEq(scene.eq1)
  if (scene.eq2Included !== false) state.liveEq2 = cloneEq(scene.eq2)
  if (!slotEmpty(scene)) state.liveOrder = scene.order
  state.active = next
  state.midiCaught = false
  state.midiLast = null
  state.expAnchor = null
  pushAudio()
  if (announce) setStatus(`PRESET ${next + 1}`, 1400)
  else render()
  if (changed) view.flashScene()
}

function current(): Scene {
  return state.scenes[state.active]
}

function focused() {
  return state.focus === 1 ? state.liveEq1 : state.liveEq2
}

function mirror(which?: FocusEq): void {
  const scene = current()
  if ((which === undefined || which === 1) && scene.eq1Included !== false) scene.eq1 = cloneEq(state.liveEq1)
  if ((which === undefined || which === 2) && scene.eq2Included !== false) scene.eq2 = cloneEq(state.liveEq2)
}

function pushAudio(): void {
  engine.sync({
    order: state.liveOrder,
    amp: state.amp,
    eq1: state.liveEq1,
    eq2: state.liveEq2,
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
    live: { eq1: cloneEq(state.liveEq1), eq2: cloneEq(state.liveEq2), order: state.liveOrder },
  })
  if (ok) {
    state.savedKey = scenesFingerprint(state.scenes)
    state.savedOutput = state.output
    state.savedBoostLevel = state.boostLevel
    state.savedBoostGain = state.boostGain
    state.savedMidiCc = state.midiCc
    state.savedMidiChannel = state.midiChannel
    state.savedLive = liveFingerprint()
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
    state.midiChannel !== state.savedMidiChannel ||
    liveFingerprint() !== state.savedLive
  )
}

function liveFingerprint(): string {
  return JSON.stringify({ eq1: state.liveEq1, eq2: state.liveEq2, order: state.liveOrder })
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
  return state.liveOrder === '1>2' ? '1 → 2' : '2 → 1'
}

function toModel(): ViewModel {
  const scene = current()
  const eq = focused()
  const param = PARAMS[state.param]
  const loopTitle =
    state.loop === 'take' ? 'Take' : (LOOP_INFO.find((item) => item.id === state.loop)?.title ?? 'Clean Chords')
  return {
    ui: state.ui,
    sceneName: slotEmpty(scene) ? 'Empty' : scene.name,
    sceneIndex: state.active,
    scenePos: `PRESET ${state.active + 1}`,
    banner: banner(),
    status: state.status,
    order: state.liveOrder,
    orderLabel: state.liveOrder === '1>2' ? '1 → 2' : '2 → 1',
    focus: state.focus,
    eq1: state.liveEq1,
    eq2: state.liveEq2,
    paramIndex: state.param,
    paramLabel: param.label,
    paramValue: param.kind === 'gain' ? formatGain(eq.gain) : paramValue(eq, param),
    selectedBand: param.kind === 'band' ? (param.band ?? null) : null,
    view: state.view,
    mode: state.mode,
    bankLabel: `PRESET ${state.active + 1}`,
    amp: state.amp,
    dirty: isDirty(),
    confirm: state.confirm,
    stomps: stompModels(),
    hint: state.grab
      ? 'Tap curves to stack bands · left/right moves · D or esc exits'
      : '1 EQ1 · 2 EQ2 · 3 swap · 4 next preset · hold 1+4 or 2+4 to save or clear',
    keys:
      state.ui === 'play'
        ? state.grab
          ? 'left/right band · up/down cut · [ ] pedal · 0 zero · D or esc exit · B boost'
          : '1–4 switches · hold 1+4 or 2+4 save/clear · B boost · D ride · [ ] pedal · E edit'
        : 'left/right param · up/down value · 0 reset · 1–4 switches · B boost · space play · esc play',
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
    eqGainText: [formatGain(state.liveEq1.gain), formatGain(state.liveEq2.gain)],
    eqLevelText: [formatDb(state.liveEq1.level), formatDb(state.liveEq2.level)],
    eq1Included: scene.eq1Included !== false,
    eq2Included: scene.eq2Included !== false,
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
  const eq = state.grabEq === 1 ? state.liveEq1 : state.liveEq2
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

function stompModels(): ViewModel['stomps'] {
  const next = state.scenes[(state.active + 1) % 6]
  const nextTitle = shortScene(next.name)
  const eq1On = state.liveEq1.enabled
  const eq2On = state.liveEq2.enabled
  return [
    {
      caption: `EQ 1 ${eq1On ? 'ON' : 'OFF'}`,
      lit: eq1On,
      held: down(0),
      mark: current().eq1Included !== false ? 'SET' : '',
      aria: `EQ 1 ${eq1On ? 'on' : 'off'}. Tap to turn it ${eq1On ? 'off' : 'on'}. Hold with preset to save or clear EQ 1.`,
    },
    {
      caption: `EQ 2 ${eq2On ? 'ON' : 'OFF'}`,
      lit: eq2On,
      held: down(1),
      mark: current().eq2Included !== false ? 'SET' : '',
      aria: `EQ 2 ${eq2On ? 'on' : 'off'}. Tap to turn it ${eq2On ? 'off' : 'on'}. Hold with preset to save or clear EQ 2.`,
    },
    {
      caption: 'Swap',
      lit: state.liveOrder === '2>1',
      held: down(2),
      mark: '',
      aria: `Swap order. Currently ${state.liveOrder === '1>2' ? '1 to 2' : '2 to 1'}.`,
    },
    {
      caption: `P${((state.active + 1) % 6) + 1} ${slotEmpty(next) ? 'Empty' : nextTitle}`,
      lit: false,
      held: down(3),
      mark: '',
      aria: `Next preset, ${next.name}. Hold with EQ 1 or EQ 2 to save or clear that block.`,
    },
  ]
}
