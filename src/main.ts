import './style.css'
import { PedalEngine } from './engine'
import { renderLoop } from './loops'
import { createEmptyScenes, flatEq, guideEntries, loadRig, saveRig, scenesFingerprint, slotEmpty } from './scenes'
import { bandsFor, rideLabel, rideTargets, sameBands } from './ride'
import { BAND_EDIT_MS, TARGET_IDLE_MS, cycleTarget, stepBand, targetMark, type KnobTarget } from './targets'
import {
  BOOST_GAIN_MAX,
  BOOST_GAIN_MIN,
  BOOST_LEVEL_MAX,
  BOOST_LEVEL_MIN,
  BUILTIN_SETS,
  DEFAULT_BOOST_GAIN,
  DEFAULT_BOOST_LEVEL,
  DEFAULT_OUTPUT,
  OUTPUT_MAX,
  OUTPUT_MIN,
  PARAMS,
  clamp,
  cloneEq,
  emptyBands,
  formatDb,
  formatGain,
  paramValue,
  roundTo,
  BANDS,
  LOOP_INFO,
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
  grab: false,
  grabEq: 1 as FocusEq,
  grabKey: 'b3',
  series: [] as number[],
  boosting: false,
  liveEq1: cloneEq(bootLive?.eq1 ?? (loaded ? boot.eq1 : fresh)),
  liveEq2: cloneEq(bootLive?.eq2 ?? (loaded ? boot.eq2 : fresh)),
  liveOrder: bootLive?.order ?? (loaded ? boot.order : '1>2'),
  drive: boot?.drive ?? 0,
  gainTarget: 'all' as KnobTarget,
  volTarget: 'all' as KnobTarget,
  lcdLine: '',
  bandEdit: null as null | { eq: FocusEq; band: number },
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
  nudgeEq: (eq, dir) => nudgeEq(eq, dir),
  turnGain: (dir) => turnGain(dir),
  turnVol: (dir) => turnVol(dir),
  tapGain: () => tapKnob('gain'),
  tapVol: () => tapKnob('vol'),
  resetGain: () => resetKnob('gain'),
  resetVol: () => resetKnob('vol'),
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
  if (state.ui === 'play' && state.bandEdit) {
    if (code === 'ArrowLeft') {
      event.preventDefault()
      turnVol(-1)
      return
    }
    if (code === 'ArrowRight') {
      event.preventDefault()
      turnVol(1)
      return
    }
    if (code === 'ArrowUp' || code === 'Equal' || code === 'NumpadAdd') {
      event.preventDefault()
      turnGain(1)
      return
    }
    if (code === 'ArrowDown' || code === 'Minus' || code === 'NumpadSubtract') {
      event.preventDefault()
      turnGain(-1)
      return
    }
    if (code === 'Digit0' || code === 'Numpad0') {
      event.preventDefault()
      resetKnob('gain')
      return
    }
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
  else eq.bands[param.band ?? 0] = clamp(roundTo(eq.bands[param.band ?? 0] + dir * STEP, STEP), -15, 15)
  mirror(state.focus)
  pushAudio()
  render()
}

function resetParam(): void {
  const eq = focused()
  const param = PARAMS[state.param]
  if (param.kind === 'gain') eq.gain = 0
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
  window.clearTimeout(bandTimer[0])
  window.clearTimeout(bandTimer[1])
  bandHold[0] = false
  bandHold[1] = false
  state.bandEdit = null
  view.clearKeyHolds()
  if (!state.boosting) {
    render()
    return
  }
  state.boosting = false
  pushAudio()
  render()
}

const bandTimer = [0, 0]
const bandHold = [false, false]
let gainIdle = 0
let volIdle = 0
let lcdTimer = 0

function switchDown(index: Sw): void {
  switchDepth[index] += 1
  if (switchDepth[index] !== 1) return
  considerCombo()
  armBand(index)
}

function switchUp(index: Sw): void {
  if (switchDepth[index] === 0) return
  switchDepth[index] -= 1
  if (switchDepth[index] > 0) return
  if (index === 0 || index === 1) cancelBand(index)
  const ate = switchAte[index]
  switchAte[index] = false
  if (!down(0) || !down(3)) comboEq1 = false
  if (!down(1) || !down(3)) comboEq2 = false
  if (!ate) onSwitch(index)
}

function down(index: Sw): boolean {
  return switchDepth[index] > 0
}

function armBand(index: Sw): void {
  if (index !== 0 && index !== 1) return
  if (switchAte[index]) return
  window.clearTimeout(bandTimer[index])
  bandTimer[index] = window.setTimeout(() => {
    if (!down(index) || switchAte[index]) return
    bandHold[index] = true
    switchAte[index] = true
    enterBandEdit(index === 0 ? 1 : 2)
  }, BAND_EDIT_MS)
}

function cancelBand(index: 0 | 1): void {
  window.clearTimeout(bandTimer[index])
  const was = bandHold[index]
  bandHold[index] = false
  if (!was) return
  const other = index === 0 ? 1 : 0
  if (!bandHold[other]) exitBandEdit()
}

function enterBandEdit(eq: FocusEq): void {
  window.clearTimeout(gainIdle)
  window.clearTimeout(volIdle)
  state.bandEdit = { eq, band: 0 }
  state.focus = eq
  render()
}

function exitBandEdit(): void {
  if (!state.bandEdit) return
  state.bandEdit = null
  state.lcdLine = ''
  bumpIdle('gain')
  bumpIdle('vol')
  render()
}

function considerCombo(): void {
  if (!down(3)) return
  if (down(0) && !comboEq1) {
    cancelBand(0)
    comboEq1 = true
    switchAte[0] = true
    switchAte[3] = true
    toggleInclude(1)
  }
  if (down(1) && !comboEq2) {
    cancelBand(1)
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
  pushAudio()
  setStatus(persist() ? 'LOADED' : 'SAVE FAILED', 1400)
}

function enterGrab(eq: FocusEq, key: string): void {
  state.grab = true
  state.grabEq = eq
  state.focus = eq
  state.grabKey = key
  state.series = []
  render()
}

function exitGrab(): void {
  if (!state.grab) return
  state.grab = false
  state.series = []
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
  render()
}

function rideStop(key: string): void {
  state.grab = true
  state.grabKey = key
  state.series = []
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
  render()
}

function nudgeRide(dir: -1 | 1): void {
  if (!state.grab) return
  const eq = state.grabEq === 1 ? state.liveEq1 : state.liveEq2
  for (const index of bandsFor(current(), state.grabKey, state.series)) {
    eq.bands[index] = clamp(roundTo((eq.bands[index] ?? 0) + dir * STEP, STEP), -15, 15)
  }
  mirror(state.grabEq)
  pushAudio()
  render()
}

function zeroRide(): void {
  if (!state.grab) return
  const eq = state.grabEq === 1 ? state.liveEq1 : state.liveEq2
  for (const index of bandsFor(current(), state.grabKey, state.series)) eq.bands[index] = 0
  mirror(state.grabEq)
  pushAudio()
  render()
}

function nudgeEq(eqNum: FocusEq, dir: -1 | 1): void {
  const eq = eqNum === 1 ? state.liveEq1 : state.liveEq2
  eq.gain = clamp(roundTo(eq.gain + dir * STEP, STEP), 0, 10)
  state.focus = eqNum
  mirror(eqNum)
  pushAudio()
  render()
}

function turnGain(dir: -1 | 1): void {
  if (state.bandEdit) {
    const eq = state.bandEdit.eq === 1 ? state.liveEq1 : state.liveEq2
    const index = state.bandEdit.band
    eq.bands[index] = clamp(roundTo((eq.bands[index] ?? 0) + dir * STEP, STEP), -15, 15)
    mirror(state.bandEdit.eq)
    pushAudio()
    render()
    return
  }
  if (state.gainTarget === 'all') {
    state.drive = clamp(roundTo(state.drive + dir * STEP, STEP), 0, 10)
    current().drive = state.drive
  } else {
    const eq = state.gainTarget === 'eq1' ? state.liveEq1 : state.liveEq2
    eq.gain = clamp(roundTo(eq.gain + dir * STEP, STEP), 0, 10)
    mirror(state.gainTarget === 'eq1' ? 1 : 2)
  }
  pushAudio()
  showLine(gainLine())
  bumpIdle('gain')
}

function turnVol(dir: -1 | 1): void {
  if (state.bandEdit) {
    state.bandEdit.band = stepBand(state.bandEdit.band, dir)
    render()
    return
  }
  if (state.volTarget === 'all') {
    state.output = clamp(roundTo(state.output + dir * STEP, STEP), OUTPUT_MIN, OUTPUT_MAX)
  } else {
    const eq = state.volTarget === 'eq1' ? state.liveEq1 : state.liveEq2
    eq.level = clamp(roundTo(eq.level + dir * STEP, STEP), -15, 15)
    mirror(state.volTarget === 'eq1' ? 1 : 2)
  }
  pushAudio()
  showLine(volLine())
  bumpIdle('vol')
}

function tapKnob(which: 'gain' | 'vol'): void {
  if (state.bandEdit) return
  if (which === 'gain') state.gainTarget = cycleTarget(state.gainTarget)
  else state.volTarget = cycleTarget(state.volTarget)
  showLine(which === 'gain' ? gainLine() : volLine())
  bumpIdle(which)
}

function resetKnob(which: 'gain' | 'vol'): void {
  if (state.bandEdit) {
    if (which === 'gain') {
      const eq = state.bandEdit.eq === 1 ? state.liveEq1 : state.liveEq2
      eq.bands[state.bandEdit.band] = 0
      mirror(state.bandEdit.eq)
      pushAudio()
    } else state.bandEdit.band = 0
    render()
    return
  }
  if (which === 'gain') {
    if (state.gainTarget === 'all') {
      state.drive = 0
      current().drive = 0
    } else {
      const eq = state.gainTarget === 'eq1' ? state.liveEq1 : state.liveEq2
      eq.gain = 0
      mirror(state.gainTarget === 'eq1' ? 1 : 2)
    }
  } else if (state.volTarget === 'all') state.output = 0
  else {
    const eq = state.volTarget === 'eq1' ? state.liveEq1 : state.liveEq2
    eq.level = 0
    mirror(state.volTarget === 'eq1' ? 1 : 2)
  }
  pushAudio()
  showLine(which === 'gain' ? gainLine() : volLine())
  bumpIdle(which)
}

function bandReadout(): string {
  if (!state.bandEdit) return ''
  const eq = state.bandEdit.eq === 1 ? state.liveEq1 : state.liveEq2
  const band = BANDS[state.bandEdit.band]
  return `EQ ${state.bandEdit.eq}  ${band?.label ?? ''}  ${formatDb(eq.bands[state.bandEdit.band] ?? 0)}`
}

function knobFace(which: 'gain' | 'vol'): ViewModel['gainKnob'] {
  if (state.bandEdit) {
    const eq = state.bandEdit.eq === 1 ? state.liveEq1 : state.liveEq2
    if (which === 'gain') {
      return { value: formatDb(eq.bands[state.bandEdit.band] ?? 0), min: -15, max: 15, mark: state.bandEdit.eq === 1 ? '1' : '2' }
    }
    return { value: String(state.bandEdit.band), min: 0, max: 6, mark: state.bandEdit.eq === 1 ? '1' : '2' }
  }
  if (which === 'gain') {
    const value = state.gainTarget === 'all' ? state.drive : state.gainTarget === 'eq1' ? state.liveEq1.gain : state.liveEq2.gain
    return { value: formatGain(value), min: 0, max: 10, mark: targetMark(state.gainTarget) }
  }
  const value = state.volTarget === 'all' ? state.output : state.volTarget === 'eq1' ? state.liveEq1.level : state.liveEq2.level
  return { value: formatDb(value), min: -15, max: 15, mark: targetMark(state.volTarget) }
}

function gainLine(): string {
  if (state.gainTarget === 'eq1') return `GAIN EQ 1 ${formatGain(state.liveEq1.gain)}`
  if (state.gainTarget === 'eq2') return `GAIN EQ 2 ${formatGain(state.liveEq2.gain)}`
  return `GAIN OVERALL ${formatGain(state.drive)}`
}

function volLine(): string {
  if (state.volTarget === 'eq1') return `VOL EQ 1 ${formatDb(state.liveEq1.level)}`
  if (state.volTarget === 'eq2') return `VOL EQ 2 ${formatDb(state.liveEq2.level)}`
  return `VOL OVERALL ${formatDb(state.output)}`
}

function showLine(line: string): void {
  state.lcdLine = line
  window.clearTimeout(lcdTimer)
  lcdTimer = window.setTimeout(() => {
    if (state.bandEdit) return
    state.lcdLine = ''
    render()
  }, 1100)
  render()
}

function bumpIdle(which: 'gain' | 'vol'): void {
  const timer = which === 'gain' ? gainIdle : volIdle
  window.clearTimeout(timer)
  const next = window.setTimeout(() => {
    if (state.bandEdit) return
    if (which === 'gain') {
      if (state.gainTarget === 'all') return
      state.gainTarget = 'all'
    } else if (state.volTarget !== 'all') state.volTarget = 'all'
    showLine(which === 'gain' ? gainLine() : volLine())
  }, TARGET_IDLE_MS)
  if (which === 'gain') gainIdle = next
  else volIdle = next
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
  render()
}

function deleteSet(name: string): void {
  const scene = current()
  scene.bandSets = (scene.bandSets ?? []).filter((set) => set.name !== name)
  if (state.grabKey === `s:${name}`) {
    state.grabKey = 'b3'
    state.series = []
  }
  render()
}

function recall(index: number, announce: boolean): void {
  const next = ((index % 6) + 6) % 6
  const scene = state.scenes[next]
  const changed = state.active !== next
  if (scene.eq1Included !== false) state.liveEq1 = cloneEq(scene.eq1)
  if (scene.eq2Included !== false) state.liveEq2 = cloneEq(scene.eq2)
  if (!slotEmpty(scene)) state.liveOrder = scene.order
  state.drive = scene.drive ?? 0
  state.active = next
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
    drive: state.drive,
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
    live: { eq1: cloneEq(state.liveEq1), eq2: cloneEq(state.liveEq2), order: state.liveOrder },
  })
  if (ok) {
    state.savedKey = scenesFingerprint(state.scenes)
    state.savedOutput = state.output
    state.savedBoostLevel = state.boostLevel
    state.savedBoostGain = state.boostGain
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
    sceneName: `Preset ${state.active + 1}`,
    sceneIndex: state.active,
    scenePos: `Preset ${state.active + 1}`,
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
    bankLabel: `Preset ${state.active + 1}`,
    amp: state.amp,
    dirty: isDirty(),
    confirm: state.confirm,
    stomps: stompModels(),
    hint: state.grab
      ? 'Tap curves to stack bands · left/right moves · D or esc exits'
      : 'Front: EQ 1, EQ 2, Boost · back: Swap, Preset · hold EQ 1+Preset or EQ 2+Preset to save or clear',
    keys:
      state.ui === 'play'
        ? state.grab
          ? 'left/right band · up/down cut · 0 zero · D or esc exit · B boost'
          : '1 EQ1 · 2 EQ2 · 3 swap · 4 preset · hold 1+4 or 2+4 save/clear · B boost · D ride · E edit'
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
    gainKnob: knobFace('gain'),
    volKnob: knobFace('vol'),
    readout: state.bandEdit ? bandReadout() : state.lcdLine,
    readoutHold: state.bandEdit !== null,
    picked: [
      state.bandEdit?.eq === 1 || state.gainTarget === 'eq1' || state.volTarget === 'eq1',
      state.bandEdit?.eq === 2 || state.gainTarget === 'eq2' || state.volTarget === 'eq2',
    ] as [boolean, boolean],
    bandEdit: state.bandEdit ? { eq: state.bandEdit.eq, band: state.bandEdit.band } : null,
    eq1Included: scene.eq1Included !== false,
    eq2Included: scene.eq2Included !== false,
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

function stompModels(): ViewModel['stomps'] {
  const nextNumber = ((state.active + 1) % 6) + 1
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
      caption: `Preset ${nextNumber}`,
      lit: false,
      held: down(3),
      mark: '',
      aria: `Next preset, Preset ${nextNumber}. Hold with EQ 1 or EQ 2 to save or clear that block.`,
    },
  ]
}
