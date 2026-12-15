import { guideEntries } from './scenes'
import type { EqState, FocusEq, FootMode, LoopId, Order, UiMode, ViewMode } from './types'
import { BANDS, LOOP_INFO } from './types'
import { bandAt, drawPlayCurve, drawViz, playBandAt } from './viz'

/** Release before this and the footswitch taps. Hold past it and boost engages. */
export const STOMP_HOLD_MS = 320
const EDIT_HOLD_MS = 520
const CHARGE_DELAY_MS = 100

export interface KnobReadout {
  value: string
  min: number
  max: number
  mark: '1' | '2' | 'ALL'
}

export interface StompModel {
  caption: string
  lit: boolean
  held: boolean
  mark: string
  aria: string
}

export interface ViewModel {
  ui: UiMode
  sceneName: string
  sceneIndex: number
  scenePos: string
  banner: string
  status: string
  order: Order
  orderLabel: string
  focus: FocusEq
  eq1: EqState
  eq2: EqState
  paramIndex: number
  paramLabel: string
  paramValue: string
  selectedBand: number | null
  view: ViewMode
  mode: FootMode
  bankLabel: string
  amp: boolean
  dirty: boolean
  confirm: 'overwrite' | 'factory' | null
  stomps: StompModel[]
  hint: string
  keys: string
  inputLabel: string
  loop: LoopId | 'take'
  playing: boolean
  recording: boolean
  takeReady: boolean
  sampleRate: number
  power: boolean
  boosting: boolean
  outputText: string
  outputBaseText: string
  boostLevelText: string
  boostGainText: string
  grab: boolean
  grabEq: FocusEq
  grabBands: number[]
  grabLabel: string
  grabValue: string
  eqGainText: [string, string]
  gainKnob: KnobReadout
  volKnob: KnobReadout
  readout: string
  readoutHold: boolean
  picked: [boolean, boolean]
  bandEdit: { eq: FocusEq; band: number } | null
  rideStops: { key: string; label: string; on: boolean }[]
  customSets: { name: string }[]
  eq1Included: boolean
  eq2Included: boolean
}

export interface Actions {
  cycleParam: (dir: -1 | 1) => void
  nudge: (dir: -1 | 1) => void
  resetParam: () => void
  selectParam: (index: number) => void
  flatten: () => void
  focusEq: (eq: FocusEq) => void
  toggleEq: (eq: FocusEq) => void
  swapOrder: () => void
  toggleView: () => void
  toggleAmp: () => void
  switchDown: (index: 0 | 1 | 2 | 3) => void
  switchUp: (index: 0 | 1 | 2 | 3) => void
  boostSet: (on: boolean) => void
  setUi: (ui: UiMode) => void
  editHint: () => void
  nudgeOutput: (dir: -1 | 1) => void
  resetOutput: () => void
  nudgeEq: (eq: FocusEq, dir: -1 | 1) => void
  turnGain: (dir: -1 | 1) => void
  turnVol: (dir: -1 | 1) => void
  tapGain: () => void
  tapVol: () => void
  resetGain: () => void
  resetVol: () => void
  toggleRideBand: (eq: FocusEq, band: number) => void
  rideStop: (key: string) => void
  nudgeRide: (dir: -1 | 1) => void
  exitGrab: () => void
  keepSet: () => void
  deleteSet: (name: string) => void
  nudgeBoost: (which: 'level' | 'gain', dir: -1 | 1) => void
  resetBoost: (which: 'level' | 'gain') => void
  save: () => void
  overwrite: () => void
  factory: () => void
  play: () => void
  selectLoop: (id: LoopId | 'take') => void
  rec: () => void
  loadGuide: (index: number) => void
}

export interface View {
  render: (model: ViewModel) => void
  setMeters: (inDb: number, outDb: number) => void
  setStatus: (text: string) => void
  flashStomp: (index: number) => void
  flashScene: () => void
  setKeyDown: (index: number, down: boolean) => void
  clearKeyHolds: () => void
}

export function mount(root: HTMLElement, actions: Actions): View {
  root.innerHTML = SHELL
  const pedal = must<HTMLElement>('pedal')
  const viz = must<HTMLCanvasElement>('viz')
  const editPanel = must<HTMLElement>('edit-panel')
  const playOled = must<HTMLElement>('play-oled')
  const editOled = must<HTMLElement>('edit-oled')
  const playScene = must<HTMLElement>('play-scene')
  const playBank = must<HTMLElement>('play-bank')
  const playMode = must<HTMLElement>('play-mode')
  const playClip = must<HTMLElement>('play-clip')
  const card1 = must<HTMLElement>('card-1')
  const card2 = must<HTMLElement>('card-2')
  const curve1 = must<HTMLCanvasElement>('curve-1')
  const curve2 = must<HTMLCanvasElement>('curve-2')
  const led1State = must<HTMLElement>('led-1-state')
  const led2State = must<HTMLElement>('led-2-state')
  const orderMark = must<HTMLElement>('order-mark')
  const curveRow = must<HTMLElement>('curve-row')
  let placedOrder: '1>2' | '2>1' | null = null
  const outValue = must<HTMLElement>('out-value')
  const heroBase = must<HTMLElement>('hero-base')
  const grabBar = must<HTMLElement>('grab-bar')
  const grabTitle = must<HTMLElement>('grab-title')
  const grabValue = must<HTMLElement>('grab-value')
  const rideStops = must<HTMLElement>('ride-stops')
  const gainMark = must<HTMLElement>('gain-mark')
  const volMark = must<HTMLElement>('vol-mark')
  const gainKnob = must<HTMLElement>('gain-knob')
  const volKnob = must<HTMLElement>('out-knob')
  const setList = must<HTMLElement>('set-list')
  const editHold = must<HTMLButtonElement>('edit-hold')
  const sceneName = must<HTMLElement>('scene-name')
  const scenePos = must<HTMLElement>('scene-pos')
  const status = must<HTMLElement>('status')
  const clip = must<HTMLElement>('clip')
  const badge0 = must<HTMLButtonElement>('badge-0')
  const badge1 = must<HTMLButtonElement>('badge-1')
  const viewTag = must<HTMLElement>('view-tag')
  const selLine = must<HTMLElement>('sel-line')
  const roGain = must<HTMLButtonElement>('ro-gain')
  const paramName = must<HTMLElement>('param-name')
  const paramValue = must<HTMLElement>('param-value')
  const focus1 = must<HTMLButtonElement>('focus-1')
  const focus2 = must<HTMLButtonElement>('focus-2')
  const swap = must<HTMLButtonElement>('swap')
  const viewBtn = must<HTMLButtonElement>('view')
  const ampBtn = must<HTMLButtonElement>('amp')
  const boostHold = must<HTMLButtonElement>('boost-hold')
  const setFlag1 = must<HTMLElement>('set-flag-1')
  const setFlag2 = must<HTMLElement>('set-flag-2')
  const masterValue = must<HTMLElement>('master-value')
  const boostLvlValue = must<HTMLElement>('boost-lvl-value')
  const boostGainValue = must<HTMLElement>('boost-gain-value')
  const saveBtn = must<HTMLButtonElement>('save')
  const overwriteBtn = must<HTMLButtonElement>('overwrite')
  const factoryBtn = must<HTMLButtonElement>('factory')
  const playBtn = must<HTMLButtonElement>('play')
  const recBtn = must<HTMLButtonElement>('rec')
  const inputLabel = must<HTMLElement>('input-label')
  const hint = must<HTMLElement>('hint')
  const keys = must<HTMLElement>('keys')
  const power = must<HTMLElement>('power')
  const inCover = must<HTMLElement>('in-cover')
  const outCover = must<HTMLElement>('out-cover')
  const playOutCover = must<HTMLElement>('play-out-cover')
  const inDb = must<HTMLElement>('in-db')
  const outDb = must<HTMLElement>('out-db')
  const playOutDb = must<HTMLElement>('play-out-db')
  const takeBtn = must<HTMLButtonElement>('loop-take')
  const lcdValue = must<HTMLElement>('lcd-value')

  bindTap(must('prev'), () => actions.cycleParam(-1))
  bindTap(must('next'), () => actions.cycleParam(1))
  bindHold(must('minus'), () => actions.nudge(-1))
  bindHold(must('plus'), () => actions.nudge(1))
  bindTap(must('zero'), () => actions.resetParam())
  bindTap(must('flatten'), () => actions.flatten())
  bindTap(focus1, () => actions.focusEq(1))
  bindTap(focus2, () => actions.focusEq(2))
  bindTap(swap, () => actions.swapOrder())
  bindTap(viewBtn, () => actions.toggleView())
  bindTap(ampBtn, () => actions.toggleAmp())
  bindTap(roGain, () => actions.selectParam(0))
  bindMomentary(boostHold, () => actions.boostSet(true), () => actions.boostSet(false))
  bindHold(must('master-minus'), () => actions.nudgeOutput(-1))
  bindHold(must('master-plus'), () => actions.nudgeOutput(1))
  bindTap(must('master-zero'), () => actions.resetOutput())
  bindHold(must('boost-lvl-minus'), () => actions.nudgeBoost('level', -1))
  bindHold(must('boost-lvl-plus'), () => actions.nudgeBoost('level', 1))
  bindTap(must('boost-lvl-zero'), () => actions.resetBoost('level'))
  bindHold(must('boost-gain-minus'), () => actions.nudgeBoost('gain', -1))
  bindHold(must('boost-gain-plus'), () => actions.nudgeBoost('gain', 1))
  bindTap(must('boost-gain-zero'), () => actions.resetBoost('gain'))
  bindTap(saveBtn, () => actions.save())
  bindTap(overwriteBtn, () => actions.overwrite())
  bindTap(factoryBtn, () => actions.factory())
  bindTap(playBtn, () => actions.play())
  bindTap(recBtn, () => actions.rec())
  bindTap(must('back-play'), () => actions.setUi('play'))
  bindTap(badge0, () => actions.toggleEq(eqOf(badge0)))
  bindTap(badge1, () => actions.toggleEq(eqOf(badge1)))
  bindPushKnob(must('gain-knob'), actions.turnGain, actions.tapGain, actions.resetGain)
  bindPushKnob(must('out-knob'), actions.turnVol, actions.tapVol, actions.resetVol)
  bindHold(must('grab-minus'), () => actions.nudgeRide(-1))
  bindHold(must('grab-plus'), () => actions.nudgeRide(1))
  bindTap(must('grab-exit'), () => actions.exitGrab())
  bindTap(must('grab-keep'), () => actions.keepSet())
  bindCurve(curve1, 1)
  bindCurve(curve2, 2)
  rideStops.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest('button')
    const key = button?.dataset.key
    if (key) actions.rideStop(key)
  })
  setList.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest('button')
    const name = button?.dataset.set
    if (name) actions.deleteSet(name)
  })

  for (const info of LOOP_INFO) {
    bindTap(must(`loop-${info.id}`), () => actions.selectLoop(info.id))
  }
  bindTap(takeBtn, () => actions.selectLoop('take'))
  bindTap(must('guide-open'), () => {
    const panel = must<HTMLElement>('guide')
    const open = panel.hidden
    panel.hidden = !open
    must<HTMLButtonElement>('guide-open').setAttribute('aria-expanded', String(open))
    if (open) panel.scrollIntoView({ block: 'start' })
  })
  document.querySelectorAll<HTMLButtonElement>('[data-guide]').forEach((button) => {
    bindTap(button, () => actions.loadGuide(Number(button.dataset.guide)))
  })

  editHold.style.setProperty('--hold', `${EDIT_HOLD_MS}ms`)
  bindModeButton(editHold)

  const keyCharge = [0, 0, 0, 0]
  const stomps = [0, 1, 2, 3].map((index) => {
    const button = must<HTMLButtonElement>(`stomp-${index}`)
    bindStomp(button, index as 0 | 1 | 2 | 3)
    return {
      button,
      caption: must<HTMLElement>(`stomp-caption-${index}`),
      col: button.closest('.stomp-col') as HTMLElement,
    }
  })

  viz.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    const band = bandAt(viz, event.clientX, event.clientY)
    if (band === null) return
    actions.selectParam(band + 1)
  })

  let model: ViewModel | null = null
  const resize = new ResizeObserver(() => {
    if (!model) return
    if (model.ui === 'edit') drawViz(viz, toViz(model))
    else paintCurves(model)
  })
  resize.observe(viz)
  resize.observe(curve1)
  resize.observe(curve2)

  function layoutCurves(order: '1>2' | '2>1'): void {
    const first = order === '1>2' ? card1 : card2
    const second = order === '1>2' ? card2 : card1
    if (placedOrder === order) return
    const cards = [card1, card2]
    const before = new Map(cards.map((el) => [el, el.getBoundingClientRect()]))
    const animate = placedOrder !== null
    curveRow.insertBefore(first, curveRow.firstChild)
    curveRow.appendChild(second)
    placedOrder = order
    if (!animate) return
    for (const el of cards) {
      const dx = (before.get(el)?.left ?? 0) - el.getBoundingClientRect().left
      if (!dx) continue
      el.style.transition = 'none'
      el.style.transform = `translateX(${dx}px)`
      requestAnimationFrame(() => {
        el.style.transition = 'transform 260ms ease'
        el.style.transform = ''
      })
    }
  }

  function bindCurve(canvas: HTMLCanvasElement, eq: FocusEq): void {
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      const band = playBandAt(canvas, event.clientX, event.clientY)
      if (band === null) return
      actions.toggleRideBand(eq, band)
    })
  }

  function paintCurves(next: ViewModel): void {
    const selected = (eq: FocusEq) => {
      if (next.bandEdit?.eq === eq) return [next.bandEdit.band]
      return next.grab && next.grabEq === eq ? next.grabBands : []
    }
    drawPlayCurve(curve1, next.eq1, next.sampleRate, '#3ee6a0', selected(1))
    drawPlayCurve(curve2, next.eq2, next.sampleRate, '#ffb020', selected(2))
  }

  function render(next: ViewModel): void {
    model = next
    const editing = next.ui === 'edit'
    pedal.classList.toggle('is-play', !editing)
    pedal.classList.toggle('is-edit', editing)
    pedal.dataset.ui = next.ui
    pedal.dataset.scene = String(next.sceneIndex)
    pedal.dataset.mode = next.mode
    pedal.dataset.boosting = String(next.boosting)
    pedal.dataset.grab = String(next.grab)
    pedal.classList.toggle('is-grab', next.grab)
    editPanel.hidden = !editing

    editHold.setAttribute('aria-label', editing ? 'Back to play' : 'Hold to edit')
    editHold.classList.toggle('is-back', editing)

    playScene.textContent = next.sceneName
    playBank.textContent = next.scenePos
    playMode.textContent = next.banner
    playMode.hidden = next.banner === next.orderLabel
    playMode.classList.toggle('boost', next.boosting)
    playOled.classList.toggle('is-boost', next.boosting)
    paintCard(card1, led1State, 1, next)
    paintCard(card2, led2State, 2, next)
    orderMark.textContent = next.orderLabel
    layoutCurves(next.order)
    outValue.textContent = next.outputText
    outValue.classList.toggle('boost', next.boosting)
    heroBase.hidden = !next.boosting
    heroBase.textContent = `SET ${next.outputBaseText}`
    paintPush(gainKnob, gainMark, next.gainKnob)
    paintPush(volKnob, volMark, next.volKnob)
    lcdValue.hidden = !next.readout
    lcdValue.textContent = next.readout
    grabBar.hidden = !next.grab
    grabTitle.textContent = next.grabLabel
    grabValue.textContent = next.grabValue
    rideStops.innerHTML = next.rideStops
      .map(
        (stop) =>
          `<button type="button" class="stop${stop.on ? ' on' : ''}" data-key="${escapeAttr(stop.key)}">${escapeText(stop.label)}</button>`,
      )
      .join('')
    setList.innerHTML = next.customSets.length
      ? next.customSets
          .map(
            (set) =>
              `<div class="set-row"><span>${escapeText(set.name)}</span><button type="button" class="hw tiny" data-set="${escapeAttr(set.name)}">Drop</button></div>`,
          )
          .join('')
      : '<p class="boost-note">None yet. In Play, double-tap a switch, tap bands on a curve, then Keep.</p>'
    if (!editing) paintCurves(next)

    sceneName.textContent = next.sceneName
    scenePos.textContent = next.scenePos
    status.textContent = next.status
    const chain = next.order === '1>2' ? ([1, 2] as const) : ([2, 1] as const)
    paintBadge(badge0, chain[0], next)
    paintBadge(badge1, chain[1], next)
    viewTag.textContent = next.view === 'focus' ? 'FOCUS' : 'BOTH'
    const eq = next.focus === 1 ? next.eq1 : next.eq2
    selLine.textContent = `EQ ${next.focus}  ·  ${next.paramLabel}  ·  ${next.paramValue}`
    roGain.textContent = `GAIN ${eq.gain.toFixed(1)}`
    roGain.classList.toggle('selected', next.paramIndex === 0)
    roGain.setAttribute('aria-pressed', String(next.paramIndex === 0))
    paramName.textContent = next.paramLabel
    paramValue.textContent = next.paramValue
    focus1.setAttribute('aria-pressed', String(next.focus === 1))
    focus2.setAttribute('aria-pressed', String(next.focus === 2))
    swap.setAttribute('aria-pressed', String(next.order === '2>1'))
    viewBtn.textContent = next.view === 'focus' ? 'FOCUS' : 'BOTH'
    viewBtn.setAttribute('aria-pressed', String(next.view === 'stack'))
    ampBtn.setAttribute('aria-pressed', String(next.amp))
    setFlag1.hidden = !next.eq1Included
    setFlag2.hidden = !next.eq2Included
    card1.classList.toggle('stored', next.eq1Included)
    card2.classList.toggle('stored', next.eq2Included)
    boostHold.classList.toggle('boosting', next.boosting)
    boostHold.setAttribute('aria-pressed', String(next.boosting))
    masterValue.textContent = next.outputBaseText
    boostLvlValue.textContent = next.boostLevelText
    boostGainValue.textContent = next.boostGainText
    saveBtn.classList.toggle('dirty', next.dirty)
    overwriteBtn.textContent = next.confirm === 'overwrite' ? 'SURE?' : 'OVERWRITE'
    factoryBtn.textContent = next.confirm === 'factory' ? 'SURE?' : 'CLEAR'
    overwriteBtn.classList.toggle('armed', next.confirm === 'overwrite')
    factoryBtn.classList.toggle('armed', next.confirm === 'factory')
    playBtn.textContent = next.playing ? 'STOP' : 'PLAY'
    playBtn.setAttribute('aria-pressed', String(next.playing))
    playBtn.disabled = next.recording
    recBtn.textContent = next.recording ? 'STOP' : 'REC'
    recBtn.classList.toggle('recording', next.recording)
    recBtn.setAttribute('aria-pressed', String(next.recording))
    inputLabel.textContent = next.inputLabel
    hint.textContent = next.hint
    keys.textContent = next.keys
    power.classList.toggle('on', next.power)
    takeBtn.hidden = !next.takeReady
    for (const info of LOOP_INFO) {
      const button = must<HTMLButtonElement>(`loop-${info.id}`)
      button.setAttribute('aria-pressed', String(next.loop === info.id))
    }
    takeBtn.setAttribute('aria-pressed', String(next.loop === 'take'))
    next.stomps.forEach((stomp, index) => {
      const ui = stomps[index]
      ui.button.classList.toggle('lit', stomp.lit)
      ui.button.classList.toggle('boosting', stomp.held)
      if (stomp.held) ui.button.classList.remove('charging')
      ui.button.setAttribute('aria-pressed', String(stomp.lit))
      ui.button.setAttribute('aria-label', stomp.aria)
      ui.caption.title = stomp.caption
      if (index === 3) ui.caption.textContent = `Preset ${next.sceneIndex + 1}`
      ui.col.classList.toggle('lit', stomp.lit)
      ui.col.classList.toggle('held', stomp.held)
      ui.col.classList.toggle('stored', stomp.mark === 'SET')
    })
    if (editing) {
      requestAnimationFrame(() => {
        if (model?.ui === 'edit') drawViz(viz, toViz(model))
      })
    }
  }

  function bindStomp(button: HTMLButtonElement, index: 0 | 1 | 2 | 3): void {
    let pointerId: number | null = null
    const end = (event: PointerEvent) => {
      if (pointerId !== event.pointerId) return
      pointerId = null
      button.classList.remove('down')
      if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId)
      actions.switchUp(index)
    }
    button.addEventListener('contextmenu', (event) => event.preventDefault())
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || pointerId !== null) return
      event.preventDefault()
      pointerId = event.pointerId
      button.setPointerCapture(event.pointerId)
      button.classList.add('down')
      actions.switchDown(index)
    })
    button.addEventListener('pointerup', end)
    button.addEventListener('pointercancel', end)
  }

  function bindModeButton(button: HTMLButtonElement): void {
    bindPressHold(button, {
      holdMs: EDIT_HOLD_MS,
      onPointerDown: () => {
        if (model?.ui === 'edit') {
          actions.setUi('play')
          return 'done'
        }
        return 'hold'
      },
      onHold: () => actions.setUi('edit'),
      onTap: () => {
        if (model?.ui === 'edit') actions.setUi('play')
        else actions.editHint()
      },
    })
    button.addEventListener('keydown', (event) => {
      if (event.code !== 'Enter' && event.code !== 'NumpadEnter') return
      event.preventDefault()
      if (model?.ui === 'edit') actions.setUi('play')
      else actions.setUi('edit')
    })
  }

  return {
    render,
    setStatus(text: string) {
      status.textContent = text
      if (model?.recording && !model.boosting) playMode.textContent = text
    },
    setMeters(input: number, output: number) {
      paintMeter(inCover, inDb, input)
      paintMeter(outCover, outDb, output)
      paintMeter(playOutCover, playOutDb, output)
      const clipping = output > -1 && output > -60
      clip.hidden = !clipping
      playClip.hidden = !clipping
      outDb.classList.toggle('hot', clipping)
      playOutDb.classList.toggle('hot', clipping)
    },
    flashStomp(index: number) {
      const button = stomps[index]?.button
      if (!button) return
      button.classList.add('down')
      window.setTimeout(() => button.classList.remove('down'), 110)
    },
    flashScene() {
      for (const el of [playOled, editOled]) {
        el.classList.remove('flash')
        void el.offsetWidth
        el.classList.add('flash')
      }
    },
    setKeyDown(index: number, down: boolean) {
      const button = stomps[index]?.button
      if (!button) return
      window.clearTimeout(keyCharge[index])
      if (!down) {
        button.classList.remove('down', 'charging')
        return
      }
      button.classList.add('down')
      keyCharge[index] = window.setTimeout(() => {
        if (!button.classList.contains('boosting')) button.classList.add('charging')
      }, CHARGE_DELAY_MS)
    },
    clearKeyHolds() {
      for (let index = 0; index < stomps.length; index++) {
        window.clearTimeout(keyCharge[index])
        stomps[index].button.classList.remove('down', 'charging')
      }
    },
  }
}

function toViz(model: ViewModel) {
  return {
    focus: model.focus,
    view: model.view,
    eq1: model.eq1,
    eq2: model.eq2,
    selectedBand: model.selectedBand,
    sampleRate: model.sampleRate,
  }
}

function paintCard(root: HTMLElement, stateEl: HTMLElement, which: FocusEq, model: ViewModel): void {
  const eq = which === 1 ? model.eq1 : model.eq2
  root.classList.toggle('on', eq.enabled)
  root.classList.toggle('riding', model.grab && model.grabEq === which)
  root.classList.toggle('picked', model.picked[which - 1] === true)
  stateEl.textContent = eq.enabled ? 'ON' : 'BYP'
  root.setAttribute('aria-label', `EQ ${which} ${eq.enabled ? 'on' : 'bypassed'}`)
}

/** Upward drag and an upward wheel notch raise the value, one existing step at a time. */
function bindPushKnob(
  el: HTMLElement,
  onStep: (dir: -1 | 1) => void,
  onTap: () => void,
  onReset: () => void,
): void {
  let acc = 0
  let lastY = 0
  let originX = 0
  let originY = 0
  let moved = false
  let long = false
  let holdTimer = 0
  let tapTimer = 0
  let taps = 0
  const pxPerStep = () => {
    const min = Number(el.getAttribute('aria-valuemin'))
    const max = Number(el.getAttribute('aria-valuemax'))
    const steps = Math.max(1, (max - min) / 0.5)
    return 150 / steps
  }
  el.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    el.setPointerCapture(event.pointerId)
    lastY = event.clientY
    originX = event.clientX
    originY = event.clientY
    acc = 0
    moved = false
    long = false
    window.clearTimeout(holdTimer)
    holdTimer = window.setTimeout(() => {
      if (moved) return
      long = true
      onReset()
    }, 520)
  })
  el.addEventListener('pointermove', (event) => {
    if (!el.hasPointerCapture(event.pointerId)) return
    const dx = event.clientX - originX
    const dy = event.clientY - originY
    if (dx * dx + dy * dy > 36) moved = true
    if (!moved) return
    window.clearTimeout(holdTimer)
    acc += lastY - event.clientY
    lastY = event.clientY
    const step = pxPerStep()
    while (acc >= step) {
      acc -= step
      onStep(1)
    }
    while (acc <= -step) {
      acc += step
      onStep(-1)
    }
  })
  el.addEventListener('pointerup', () => {
    window.clearTimeout(holdTimer)
    if (moved || long) return
    taps += 1
    window.clearTimeout(tapTimer)
    tapTimer = window.setTimeout(() => {
      if (taps >= 2) onReset()
      else onTap()
      taps = 0
    }, 280)
  })
  el.addEventListener('pointercancel', () => {
    window.clearTimeout(holdTimer)
    moved = true
  })
  let wheel = 0
  el.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault()
      event.stopPropagation()
      wheel += event.deltaY
      const notch = 40
      while (wheel >= notch) {
        wheel -= notch
        onStep(-1)
      }
      while (wheel <= -notch) {
        wheel += notch
        onStep(1)
      }
    },
    { passive: false },
  )
  el.addEventListener('keydown', (event) => {
    const up = event.code === 'ArrowUp' || event.code === 'ArrowRight'
    const down = event.code === 'ArrowDown' || event.code === 'ArrowLeft'
    if (!up && !down) return
    event.preventDefault()
    event.stopPropagation()
    onStep(up ? 1 : -1)
  })
}

function paintPush(el: HTMLElement, mark: HTMLElement, knob: KnobReadout): void {
  el.setAttribute('aria-valuemin', String(knob.min))
  el.setAttribute('aria-valuemax', String(knob.max))
  mark.textContent = knob.mark
  paintKnob(el, knob.value)
}

function paintKnob(el: HTMLElement, raw: string): void {
  const value = Number.parseFloat(raw)
  const min = Number(el.getAttribute('aria-valuemin'))
  const max = Number(el.getAttribute('aria-valuemax'))
  const span = max - min
  const t = !Number.isFinite(value) || span === 0 ? 0 : Math.min(1, Math.max(0, (value - min) / span))
  el.style.setProperty('--deg', `${(-135 + t * 270).toFixed(2)}deg`)
  if (Number.isFinite(value)) el.setAttribute('aria-valuenow', value.toFixed(1))
  el.setAttribute('aria-valuetext', raw)
}

function bindMomentary(el: HTMLElement, onDown: () => void, onUp: () => void): void {
  let active = false
  const end = () => {
    if (!active) return
    active = false
    el.classList.remove('down')
    onUp()
  }
  el.addEventListener('contextmenu', (event) => event.preventDefault())
  el.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || active) return
    event.preventDefault()
    active = true
    el.setPointerCapture(event.pointerId)
    el.classList.add('down')
    onDown()
  })
  el.addEventListener('pointerup', end)
  el.addEventListener('pointercancel', end)
  el.addEventListener('lostpointercapture', end)
}

function escapeText(value: string): string {
  return value.replace(/[&<>]/g, (char) => (char === '&' ? '&amp;' : char === '<' ? '&lt;' : '&gt;'))
}

function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, '&quot;')
}

function paintBadge(button: HTMLButtonElement, which: FocusEq, model: ViewModel): void {
  const eq = which === 1 ? model.eq1 : model.eq2
  button.dataset.eq = String(which)
  button.textContent = `EQ ${which}  ${eq.enabled ? 'ON' : 'OFF'}`
  button.classList.toggle('on', eq.enabled)
  button.classList.toggle('is-eq1', which === 1)
  button.classList.toggle('is-eq2', which === 2)
  button.classList.toggle('focus', model.focus === which)
  button.setAttribute('aria-pressed', String(eq.enabled))
  button.setAttribute('aria-label', `EQ ${which} ${eq.enabled ? 'on' : 'off'}. Activate to toggle.`)
}

function eqOf(button: HTMLButtonElement): FocusEq {
  return button.dataset.eq === '2' ? 2 : 1
}

function paintMeter(cover: HTMLElement, label: HTMLElement, db: number): void {
  const quiet = db < -60
  const pct = quiet ? 0 : Math.min(1, Math.max(0, (db + 48) / 48))
  cover.style.width = `${(1 - pct) * 100}%`
  label.textContent = quiet ? '—' : `${db.toFixed(1)} dB`
}

function must<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing #${id}`)
  return node as T
}

function bindTap(el: HTMLElement, fn: () => void): void {
  let fromPointer = false
  el.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    fromPointer = true
    fn()
  })
  el.addEventListener('click', (event) => {
    if (fromPointer) {
      fromPointer = false
      event.preventDefault()
      return
    }
    fn()
  })
}

function bindHold(el: HTMLElement, fn: () => void): void {
  let delay = 0
  let repeat = 0
  const stop = () => {
    window.clearTimeout(delay)
    window.clearInterval(repeat)
    delay = 0
    repeat = 0
  }
  el.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    el.setPointerCapture(event.pointerId)
    stop()
    fn()
    delay = window.setTimeout(() => {
      repeat = window.setInterval(fn, 48)
    }, 260)
  })
  el.addEventListener('pointerup', stop)
  el.addEventListener('pointercancel', stop)
  el.addEventListener('lostpointercapture', stop)
}

interface PressHoldOptions {
  holdMs: number
  /** Return 'done' to swallow the gesture (already handled on press). */
  onPointerDown?: () => 'done' | 'hold'
  onHold: () => void
  onHoldEnd?: () => void
  onTap: () => void
}

function bindPressHold(el: HTMLElement, opts: PressHoldOptions): void {
  let holdTimer = 0
  let chargeTimer = 0
  let held = false
  let cancelled = false
  let active = false
  let originX = 0
  let originY = 0

  const clearTimers = () => {
    window.clearTimeout(holdTimer)
    window.clearTimeout(chargeTimer)
    holdTimer = 0
    chargeTimer = 0
  }

  const finish = (commitTap: boolean, event?: PointerEvent) => {
    if (!active) return
    active = false
    const wasHeld = held
    const wasCancelled = cancelled
    held = false
    clearTimers()
    el.classList.remove('down', 'charging')
    if (event && el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId)
    if (wasHeld) opts.onHoldEnd?.()
    else if (commitTap && !wasCancelled) opts.onTap()
  }

  el.addEventListener('contextmenu', (event) => event.preventDefault())
  el.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || active) return
    if (opts.onPointerDown?.() === 'done') {
      event.preventDefault()
      return
    }
    event.preventDefault()
    active = true
    held = false
    cancelled = false
    originX = event.clientX
    originY = event.clientY
    el.setPointerCapture(event.pointerId)
    el.classList.add('down')
    chargeTimer = window.setTimeout(() => {
      if (active && !held) el.classList.add('charging')
    }, CHARGE_DELAY_MS)
    holdTimer = window.setTimeout(() => {
      held = true
      el.classList.remove('charging')
      opts.onHold()
    }, opts.holdMs)
  })
  el.addEventListener('pointermove', (event) => {
    if (!active || held || cancelled) return
    const dx = event.clientX - originX
    const dy = event.clientY - originY
    if (dx * dx + dy * dy > 36 * 36) {
      cancelled = true
      clearTimers()
      el.classList.remove('charging')
    }
  })
  el.addEventListener('pointerup', (event) => finish(true, event))
  el.addEventListener('pointercancel', (event) => finish(false, event))
  el.addEventListener('lostpointercapture', () => finish(false))
}

function knobFace(opts: {
  id: string
  valueId: string
  name: string
  label: string
  min: number
  max: number
  value: string
  deg: string
  tone: string
  markId: string
}): string {
  return `
    <div class="knob-col ${opts.tone}">
      <div class="knob" id="${opts.id}" role="slider" tabindex="0" style="--deg: ${opts.deg}" aria-label="${opts.label}" aria-valuemin="${opts.min}" aria-valuemax="${opts.max}" aria-valuenow="0" aria-orientation="vertical">
        <span class="knob-scale" aria-hidden="true">
          <span class="tick t-min"></span>
          <span class="tick t-mid"></span>
          <span class="tick t-max"></span>
        </span>
        <span class="knob-rotor" aria-hidden="true">
          <span class="knob-skirt"></span>
          <span class="knob-cap"><span class="knob-pointer"></span></span>
        </span>
      </div>
      <span class="silk">${opts.name}</span>
      <span class="knob-mark" id="${opts.markId}">ALL</span>
      <span class="sr" id="${opts.valueId}">${opts.value}</span>
    </div>`
}

const LOOP_BUTTONS = LOOP_INFO.map(
  (info) =>
    `<button type="button" class="hw loop" id="loop-${info.id}" title="${info.title}" aria-pressed="false">${info.label}</button>`,
).join('')

const SHELL = `
<div class="stage">
  <div class="column">
  <div class="rig">
    <section class="pedal is-play" id="pedal" data-ui="play" aria-label="EQ Stack pedal">
      <span class="screw corner c1" aria-hidden="true"></span>
      <span class="screw corner c2" aria-hidden="true"></span>
      <span class="screw corner c3" aria-hidden="true"></span>
      <span class="screw corner c4" aria-hidden="true"></span>
      <span class="jack jack-out" aria-hidden="true"><i>Out</i></span>
      <span class="jack jack-in" aria-hidden="true"><i>In</i></span>
      <header class="nameplate">
        <div class="brand">
          <div class="logo">EQ STACK</div>
          <div class="sub">DUAL 7-BAND · SERIES</div>
        </div>
        <span class="power" id="power" title="Audio engine"></span>
        <button type="button" class="edit-hold" id="edit-hold" aria-label="Hold to edit">
          <span class="edit-fill" aria-hidden="true"></span>
          <span class="edit-label">Edit</span>
        </button>
      </header>

      <div id="play-panel" class="play-panel">
        <div class="signal">
        <div class="signal-side is-out">
          ${knobFace({ id: 'out-knob', valueId: 'out-value', name: 'Volume', label: 'Master volume', min: -15, max: 15, value: '0.0 dB', deg: '0deg', tone: 'is-out', markId: 'vol-mark' })}
        </div>
        <div class="oled play-screen" id="play-oled">
          <div class="oled-glass play-glass">
            <div class="play-meta">
              <span id="play-bank">PRESET 1</span>
              <span id="order-mark">1 → 2</span>
              <span class="play-meta-right">
                <span id="play-clip" class="clip" hidden>CLIP</span>
                <span id="play-mode">1 → 2</span>
              </span>
            </div>
            <div class="play-scene" id="play-scene" aria-live="polite" hidden></div>
            <div class="lcd-value" id="lcd-value" hidden></div>
            <div class="hero-base" id="hero-base" hidden>SET 0.0 dB</div>
            <div class="curve-row" id="curve-row">
              <div class="curve-card is-eq1" id="card-1">
                <div class="curve-head">
                  <span class="lamp" aria-hidden="true"></span>
                  <span class="led-name">EQ 1</span>
                  <span class="set-flag" id="set-flag-1">SET</span>
                  <span class="led-state" id="led-1-state">ON</span>
                </div>
                <canvas class="play-curve" id="curve-1" aria-label="EQ 1 curve. Tap a band to ride it."></canvas>
              </div>
              <div class="curve-card is-eq2" id="card-2">
                <div class="curve-head">
                  <span class="lamp" aria-hidden="true"></span>
                  <span class="led-name">EQ 2</span>
                  <span class="set-flag" id="set-flag-2">SET</span>
                  <span class="led-state" id="led-2-state">BYP</span>
                </div>
                <canvas class="play-curve" id="curve-2" aria-label="EQ 2 curve. Tap a band to ride it."></canvas>
              </div>
            </div>
            <div class="meters play-meters" aria-hidden="true">
              <div class="meter">
                <span>VOL</span>
                <div class="track"><div class="cover" id="play-out-cover"></div></div>
                <em id="play-out-db">—</em>
              </div>
            </div>
            <div class="grab-bar" id="grab-bar" hidden>
              <div class="grab-head">
                <span id="grab-title">Ride</span>
                <button type="button" class="hw tiny" id="grab-exit">Exit</button>
              </div>
              <div class="ride-stops" id="ride-stops"></div>
              <div class="mini-row grab-nudge">
                <button type="button" class="hw tiny" id="grab-minus" aria-label="Cut the riding bands">−</button>
                <span class="mini-value" id="grab-value">0.0 dB</span>
                <button type="button" class="hw tiny" id="grab-plus" aria-label="Boost the riding bands">+</button>
                <button type="button" class="hw tiny" id="grab-keep">Keep</button>
              </div>
            </div>
            <div class="flash-wash" aria-hidden="true"></div>
          </div>
        </div>
        <div class="signal-side is-in">
          ${knobFace({ id: 'gain-knob', valueId: 'gain-value', name: 'Gain', label: 'Master gain', min: 0, max: 10, value: '0.0', deg: '-135deg', tone: 'is-in', markId: 'gain-mark' })}
        </div>
        </div>
      </div>

      <div class="pyramid" aria-label="Footswitches">
        <div class="stomp-col is-swap" data-led="c">
          <span class="foot-led" aria-hidden="true"></span>
          <button type="button" class="stomp" id="stomp-2" data-led="c" aria-keyshortcuts="3">
            <span class="nut" aria-hidden="true"></span>
            <span class="halo" aria-hidden="true"></span>
            <span class="cap">3</span>
          </button>
          <div class="silk stomp-caption" id="stomp-caption-2">Swap</div>
        </div>
        <div class="stomp-col is-preset" data-led="d">
          <span class="foot-led" aria-hidden="true"></span>
          <button type="button" class="stomp" id="stomp-3" data-led="d" aria-keyshortcuts="4">
            <span class="nut" aria-hidden="true"></span>
            <span class="halo" aria-hidden="true"></span>
            <span class="cap">4</span>
          </button>
          <div class="silk stomp-caption" id="stomp-caption-3">Preset 1</div>
        </div>
        <div class="stomp-col is-eq1" data-led="a">
          <span class="foot-led" aria-hidden="true"></span>
          <button type="button" class="stomp" id="stomp-0" data-led="a" aria-keyshortcuts="1">
            <span class="nut" aria-hidden="true"></span>
            <span class="halo" aria-hidden="true"></span>
            <span class="cap">1</span>
          </button>
          <div class="silk stomp-caption" id="stomp-caption-0">EQ 1</div>
        </div>
        <div class="stomp-col is-eq2" data-led="b">
          <span class="foot-led" aria-hidden="true"></span>
          <button type="button" class="stomp" id="stomp-1" data-led="b" aria-keyshortcuts="2">
            <span class="nut" aria-hidden="true"></span>
            <span class="halo" aria-hidden="true"></span>
            <span class="cap">2</span>
          </button>
          <div class="silk stomp-caption" id="stomp-caption-1">EQ 2</div>
        </div>
        <div class="stomp-col is-boost" data-led="e">
          <span class="foot-led" aria-hidden="true"></span>
          <button type="button" class="stomp boost-hold" id="boost-hold" aria-label="Hold for a momentary boost">
            <span class="nut" aria-hidden="true"></span>
            <span class="halo" aria-hidden="true"></span>
            <span class="cap">B</span>
          </button>
          <div class="silk">Boost</div>
        </div>
      </div>
    </section>

    <div id="edit-panel" class="edit-panel workshop" hidden>
        <button type="button" class="hw back-play" id="back-play">Back to Play</button>
        <p class="edit-note">Bands, gain, order, scenes, boost, and saved band sets. The loop keeps playing.</p>

        <div class="oled" id="edit-oled">
          <div class="oled-glass">
            <div class="oled-top">
              <span id="scene-pos">BANK 1 · A</span>
              <span id="status" aria-live="polite">READY</span>
              <span id="clip" class="clip" hidden>CLIP</span>
            </div>
            <div class="scene-name" id="scene-name"></div>
            <div class="chain">
              <button type="button" class="badge" id="badge-0"></button>
              <span class="arrow" aria-hidden="true">→</span>
              <button type="button" class="badge" id="badge-1"></button>
              <span class="view-tag" id="view-tag">FOCUS</span>
            </div>
            <canvas id="viz" aria-label="Seven band equalizer. Tap a band to select it."></canvas>
            <div class="readouts">
              <button type="button" class="ro" id="ro-gain">GAIN 0.0</button>
            </div>
            <div class="sel-line" id="sel-line"></div>
            <div class="meters" aria-hidden="true">
              <div class="meter">
                <span>IN</span>
                <div class="track"><div class="cover" id="in-cover"></div></div>
                <em id="in-db">—</em>
              </div>
              <div class="meter">
                <span>OUT</span>
                <div class="track"><div class="cover" id="out-cover"></div></div>
                <em id="out-db">—</em>
              </div>
            </div>
            <div class="flash-wash" aria-hidden="true"></div>
          </div>
        </div>

        <div class="controls">
          <div class="row focus-row">
            <button type="button" class="hw" id="focus-1">EQ 1</button>
            <button type="button" class="hw" id="focus-2">EQ 2</button>
            <button type="button" class="hw" id="swap">SWAP</button>
          </div>
          <div class="row param-row">
            <button type="button" class="hw" id="prev" aria-keyshortcuts="ArrowLeft">&lt; PREV</button>
            <div class="window" id="param-name">GAIN</div>
            <button type="button" class="hw" id="next" aria-keyshortcuts="ArrowRight">NEXT &gt;</button>
          </div>
          <div class="row value-row">
            <button type="button" class="hw" id="minus" aria-label="Decrease" aria-keyshortcuts="ArrowDown">−</button>
            <div class="window value" id="param-value">0.0</div>
            <button type="button" class="hw" id="plus" aria-label="Increase" aria-keyshortcuts="ArrowUp">+</button>
            <button type="button" class="hw" id="zero" aria-label="Reset selected control to zero" aria-keyshortcuts="Digit0">=</button>
          </div>
          <div class="row action-row">
            <button type="button" class="hw" id="flatten">FLATTEN</button>
            <button type="button" class="hw" id="view">FOCUS</button>
            <button type="button" class="hw" id="amp" aria-label="Amp preamp and cabinet">AMP</button>
          </div>
          <div class="tune">
            <div class="tune-row">
              <span class="tune-name">Volume</span>
              <button type="button" class="hw" id="master-minus" aria-label="Decrease output level">−</button>
              <div class="window" id="master-value">0.0 dB</div>
              <button type="button" class="hw" id="master-plus" aria-label="Increase output level">+</button>
              <button type="button" class="hw" id="master-zero" aria-label="Reset output level">=</button>
            </div>
          </div>
          <div class="boost-box">
            <div class="boost-title">Hold boost</div>
            <p class="boost-note">Hold the Boost switch, or hold B. It stays on only while you hold it.</p>
            <div class="tune-row">
              <span class="tune-name">Level</span>
              <button type="button" class="hw" id="boost-lvl-minus" aria-label="Decrease boost level">−</button>
              <div class="window" id="boost-lvl-value">+3.0 dB</div>
              <button type="button" class="hw" id="boost-lvl-plus" aria-label="Increase boost level">+</button>
              <button type="button" class="hw" id="boost-lvl-zero" aria-label="Reset boost level">=</button>
            </div>
            <div class="tune-row">
              <span class="tune-name">Gain</span>
              <button type="button" class="hw" id="boost-gain-minus" aria-label="Decrease boost gain">−</button>
              <div class="window" id="boost-gain-value">1.0</div>
              <button type="button" class="hw" id="boost-gain-plus" aria-label="Increase boost gain">+</button>
              <button type="button" class="hw" id="boost-gain-zero" aria-label="Reset boost gain">=</button>
            </div>
          </div>
          <div class="boost-box">
            <div class="boost-title">Band sets</div>
            <p class="boost-note">Lows, Mids, and Highs are always on the Play face. Custom sets belong to this scene.</p>
            <div id="set-list"></div>
          </div>
          <div class="row save-row">
            <button type="button" class="hw" id="save">SAVE</button>
            <button type="button" class="hw" id="overwrite">OVERWRITE</button>
            <button type="button" class="hw" id="factory">FACTORY</button>
          </div>
        </div>
      </div>

  </div>
  <aside class="bench" aria-label="Preset guide">
    <p class="hint" id="hint"></p>
    <p class="keys" id="keys"></p>
    <button type="button" class="guide-open" id="guide-open" aria-expanded="false">Preset guide</button>
    <div id="guide" hidden>
      <p class="guide-lead">Suggested setups. Nothing here is on the pedal until you load it into the slot you are on. Then hold 1+4 or 2+4 if you only want one EQ stored.</p>
      ${guideMarkup()}
      <div class="listen">
        <p class="guide-kicker">Listen</p>
        <div class="source">
          <button type="button" class="hw play" id="play" aria-keyshortcuts="Space">PLAY</button>
          <div class="loops">
            ${LOOP_BUTTONS}
            <button type="button" class="hw loop" id="loop-take" hidden>TAKE</button>
          </div>
          <button type="button" class="hw rec" id="rec" aria-label="Record a loop. The mic is never monitored.">REC</button>
        </div>
        <div class="input-label" id="input-label"></div>
      </div>
    </div>
  </aside>
  </div>
</div>
`

function guideMarkup(): string {
  return guideEntries()
    .map((entry, index) => {
      const { scene } = entry
      const row = (label: string, eq: EqState) => {
        const bands = BANDS.map((band, bandIndex) => `${band.short} ${signedBand(eq.bands[bandIndex] ?? 0)}`).join(' · ')
        return `<p><strong>${label}</strong> ${eq.enabled ? 'on' : 'bypassed'} · gain ${eq.gain.toFixed(1)}<br>${bands}</p>`
      }
      return `<article class="guide-card">
        <h2>${escapeText(scene.name)}</h2>
        <p>${escapeText(entry.note)}</p>
        <p class="guide-order">Order ${scene.order === '1>2' ? '1 → 2' : '2 → 1'}</p>
        ${row('EQ 1', scene.eq1)}
        ${row('EQ 2', scene.eq2)}
        <p class="guide-how">${escapeText(entry.how)}</p>
        <button type="button" class="hw" data-guide="${index}">Load into this slot</button>
      </article>`
    })
    .join('')
}

function signedBand(value: number): string {
  if (!value) return '0'
  return `${value > 0 ? '+' : ''}${value}`
}
