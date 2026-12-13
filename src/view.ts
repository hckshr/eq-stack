import type { EqState, FocusEq, FootMode, LoopId, Order, ViewMode } from './types'
import { LOOP_INFO } from './types'
import { bandAt, drawViz } from './viz'

export interface StompModel {
  caption: string
  detail: string
  lit: boolean
  aria: string
}

export interface ViewModel {
  sceneName: string
  scenePos: string
  status: string
  order: Order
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
  inputLabel: string
  loop: LoopId | 'take'
  playing: boolean
  recording: boolean
  takeReady: boolean
  sampleRate: number
  power: boolean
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
  setMode: (mode: FootMode) => void
  bank: () => void
  foot: (index: 0 | 1 | 2) => void
  save: () => void
  overwrite: () => void
  factory: () => void
  play: () => void
  selectLoop: (id: LoopId | 'take') => void
  rec: () => void
}

export interface View {
  render: (model: ViewModel) => void
  setMeters: (inDb: number, outDb: number) => void
  setStatus: (text: string) => void
  flashStomp: (index: number) => void
}

export function mount(root: HTMLElement, actions: Actions): View {
  root.innerHTML = SHELL
  const viz = must<HTMLCanvasElement>('viz')
  const sceneName = must<HTMLElement>('scene-name')
  const scenePos = must<HTMLElement>('scene-pos')
  const status = must<HTMLElement>('status')
  const clip = must<HTMLElement>('clip')
  const badge0 = must<HTMLButtonElement>('badge-0')
  const badge1 = must<HTMLButtonElement>('badge-1')
  const viewTag = must<HTMLElement>('view-tag')
  const selLine = must<HTMLElement>('sel-line')
  const roGain = must<HTMLButtonElement>('ro-gain')
  const roLevel = must<HTMLButtonElement>('ro-level')
  const paramName = must<HTMLElement>('param-name')
  const paramValue = must<HTMLElement>('param-value')
  const focus1 = must<HTMLButtonElement>('focus-1')
  const focus2 = must<HTMLButtonElement>('focus-2')
  const swap = must<HTMLButtonElement>('swap')
  const viewBtn = must<HTMLButtonElement>('view')
  const ampBtn = must<HTMLButtonElement>('amp')
  const modeScene = must<HTMLButtonElement>('mode-scene')
  const modeStomp = must<HTMLButtonElement>('mode-stomp')
  const bankBtn = must<HTMLButtonElement>('bank')
  const saveBtn = must<HTMLButtonElement>('save')
  const overwriteBtn = must<HTMLButtonElement>('overwrite')
  const factoryBtn = must<HTMLButtonElement>('factory')
  const playBtn = must<HTMLButtonElement>('play')
  const recBtn = must<HTMLButtonElement>('rec')
  const inputLabel = must<HTMLElement>('input-label')
  const hint = must<HTMLElement>('hint')
  const power = must<HTMLElement>('power')
  const inCover = must<HTMLElement>('in-cover')
  const outCover = must<HTMLElement>('out-cover')
  const inDb = must<HTMLElement>('in-db')
  const outDb = must<HTMLElement>('out-db')
  const takeBtn = must<HTMLButtonElement>('loop-take')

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
  bindTap(roLevel, () => actions.selectParam(8))
  bindTap(modeScene, () => actions.setMode('scene'))
  bindTap(modeStomp, () => actions.setMode('stomp'))
  bindTap(bankBtn, () => actions.bank())
  bindTap(saveBtn, () => actions.save())
  bindTap(overwriteBtn, () => actions.overwrite())
  bindTap(factoryBtn, () => actions.factory())
  bindTap(playBtn, () => actions.play())
  bindTap(recBtn, () => actions.rec())
  bindTap(badge0, () => actions.toggleEq(eqOf(badge0)))
  bindTap(badge1, () => actions.toggleEq(eqOf(badge1)))

  for (const info of LOOP_INFO) {
    bindTap(must(`loop-${info.id}`), () => actions.selectLoop(info.id))
  }
  bindTap(takeBtn, () => actions.selectLoop('take'))

  const stomps = [0, 1, 2].map((index) => {
    const button = must<HTMLButtonElement>(`stomp-${index}`)
    bindTap(button, () => actions.foot(index as 0 | 1 | 2))
    return {
      button,
      caption: must<HTMLElement>(`stomp-caption-${index}`),
      detail: must<HTMLElement>(`stomp-detail-${index}`),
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
    if (model) drawViz(viz, toViz(model))
  })
  resize.observe(viz)

  function render(next: ViewModel): void {
    model = next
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
    roLevel.textContent = `LVL ${signed(eq.level)}`
    roGain.classList.toggle('selected', next.paramIndex === 0)
    roLevel.classList.toggle('selected', next.paramIndex === 8)
    roGain.setAttribute('aria-pressed', String(next.paramIndex === 0))
    roLevel.setAttribute('aria-pressed', String(next.paramIndex === 8))
    paramName.textContent = next.paramLabel
    paramValue.textContent = next.paramValue
    focus1.setAttribute('aria-pressed', String(next.focus === 1))
    focus2.setAttribute('aria-pressed', String(next.focus === 2))
    swap.setAttribute('aria-pressed', String(next.order === '2>1'))
    viewBtn.textContent = next.view === 'focus' ? 'FOCUS' : 'BOTH'
    viewBtn.setAttribute('aria-pressed', String(next.view === 'stack'))
    ampBtn.setAttribute('aria-pressed', String(next.amp))
    modeScene.setAttribute('aria-pressed', String(next.mode === 'scene'))
    modeStomp.setAttribute('aria-pressed', String(next.mode === 'stomp'))
    bankBtn.textContent = next.bankLabel
    saveBtn.classList.toggle('dirty', next.dirty)
    overwriteBtn.textContent = next.confirm === 'overwrite' ? 'SURE?' : 'OVERWRITE'
    factoryBtn.textContent = next.confirm === 'factory' ? 'SURE?' : 'FACTORY'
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
    power.classList.toggle('on', next.power)
    takeBtn.hidden = !next.takeReady
    for (const info of LOOP_INFO) {
      const button = must<HTMLButtonElement>(`loop-${info.id}`)
      const on = next.loop === info.id
      button.setAttribute('aria-pressed', String(on))
    }
    takeBtn.setAttribute('aria-pressed', String(next.loop === 'take'))
    next.stomps.forEach((stomp, index) => {
      const ui = stomps[index]
      ui.button.classList.toggle('lit', stomp.lit)
      ui.button.setAttribute('aria-pressed', String(stomp.lit))
      ui.button.setAttribute('aria-label', stomp.aria)
      ui.caption.textContent = stomp.caption
      ui.detail.textContent = stomp.detail
      ui.detail.hidden = stomp.detail.length === 0
      ui.col.classList.toggle('lit', stomp.lit)
    })
    drawViz(viz, toViz(next))
  }

  return {
    render,
    setStatus(text: string) {
      status.textContent = text
    },
    setMeters(input: number, output: number) {
      paintMeter(inCover, inDb, input)
      paintMeter(outCover, outDb, output)
      const clipping = output > -1 && output > -60
      clip.hidden = !clipping
      outDb.classList.toggle('hot', clipping)
    },
    flashStomp(index: number) {
      const button = stomps[index]?.button
      if (!button) return
      button.classList.add('down')
      window.setTimeout(() => button.classList.remove('down'), 110)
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

function signed(db: number): string {
  if (db === 0) return '0.0'
  return `${db > 0 ? '+' : ''}${db.toFixed(1)}`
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

const LOOP_BUTTONS = LOOP_INFO.map(
  (info) =>
    `<button type="button" class="hw loop" id="loop-${info.id}" title="${info.title}" aria-pressed="false">${info.label}</button>`,
).join('')

const SHELL = `
<div class="stage">
  <div class="rig">
    <section class="pedal" aria-label="EQ Stack pedal">
      <header class="nameplate">
        <span class="screw" aria-hidden="true"></span>
        <div class="brand">
          <div class="logo">EQ STACK</div>
          <div class="sub">DUAL 7-BAND · SERIES</div>
        </div>
        <span class="power" id="power" title="Audio engine"></span>
        <span class="screw" aria-hidden="true"></span>
      </header>

      <div class="source">
        <button type="button" class="hw play" id="play" aria-keyshortcuts="Space">PLAY</button>
        <div class="loops">
          ${LOOP_BUTTONS}
          <button type="button" class="hw loop" id="loop-take" hidden>TAKE</button>
        </div>
        <button type="button" class="hw rec" id="rec" aria-label="Record a loop. The mic is never monitored.">REC</button>
      </div>
      <div class="input-label" id="input-label"></div>

      <div class="oled">
        <div class="oled-glass">
          <div class="oled-top">
            <span id="scene-pos">B1·A</span>
            <span id="status" aria-live="polite">READY</span>
            <span id="clip" hidden>CLIP</span>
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
            <button type="button" class="ro" id="ro-level">LVL 0.0</button>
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
        <div class="row mode-row">
          <button type="button" class="hw" id="mode-scene">SCENE JUMP</button>
          <button type="button" class="hw" id="mode-stomp">STOMP + SCENE</button>
        </div>
        <button type="button" class="hw bank" id="bank">BANK 1</button>
        <div class="row save-row">
          <button type="button" class="hw" id="save">SAVE</button>
          <button type="button" class="hw" id="overwrite">OVERWRITE</button>
          <button type="button" class="hw" id="factory">FACTORY</button>
        </div>
        <p class="keys">← → param · ↑ ↓ value · 0 reset · 1 2 3 stomp · space play</p>
      </div>

      <div class="stomp-deck">
        <p class="hint" id="hint"></p>
        <div class="stomps">
          ${[0, 1, 2]
            .map(
              (index) => `
            <div class="stomp-col">
              <button type="button" class="stomp" id="stomp-${index}" data-led="${'abc'[index]}" aria-keyshortcuts="${index + 1}">
                <span class="halo"></span>
                <span class="cap">${'ABC'[index]}</span>
              </button>
              <div class="stomp-caption" id="stomp-caption-${index}"></div>
              <div class="stomp-detail" id="stomp-detail-${index}"></div>
            </div>`,
            )
            .join('')}
        </div>
      </div>
    </section>
  </div>
</div>
`
