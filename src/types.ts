export const BANDS = [
  { hz: 100, short: '100', label: '100 Hz' },
  { hz: 200, short: '200', label: '200 Hz' },
  { hz: 400, short: '400', label: '400 Hz' },
  { hz: 800, short: '800', label: '800 Hz' },
  { hz: 1600, short: '1.6k', label: '1.6 kHz' },
  { hz: 3200, short: '3.2k', label: '3.2 kHz' },
  { hz: 6400, short: '6.4k', label: '6.4 kHz' },
] as const

export const BAND_Q = Math.SQRT2
export const PARAM_COUNT = 9

export type Order = '1>2' | '2>1'
export type FootMode = 'scene' | 'stomp'
export type ViewMode = 'focus' | 'stack'
export type UiMode = 'play' | 'edit'
export type FocusEq = 1 | 2

/** Master output trim, in dB. */
export const OUTPUT_MIN = -15
export const OUTPUT_MAX = 15
export const DEFAULT_OUTPUT = 0

/** Momentary hold-boost. Level is dB added at the output. Gain is extra drive. */
export const BOOST_LEVEL_MIN = 0
export const BOOST_LEVEL_MAX = 12
export const BOOST_GAIN_MIN = 0
export const BOOST_GAIN_MAX = 4
export const DEFAULT_BOOST_LEVEL = 3
export const DEFAULT_BOOST_GAIN = 1

/** What an expression input writes into. */
export type ExpTarget = 'off' | 'eq1.gain' | 'eq1.level' | 'eq2.gain' | 'eq2.level' | 'output' | 'bands'

export const EXP_TARGETS: { id: ExpTarget; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'eq1.gain', label: 'EQ1 Gain' },
  { id: 'eq1.level', label: 'EQ1 Vol' },
  { id: 'eq2.gain', label: 'EQ2 Gain' },
  { id: 'eq2.level', label: 'EQ2 Vol' },
  { id: 'output', label: 'Output' },
  { id: 'bands', label: 'Bands' },
]

export const DEFAULT_EXP_SCREEN: ExpTarget = 'eq1.level'
export const DEFAULT_EXP_MIDI: ExpTarget = 'eq1.gain'
export const DEFAULT_MIDI_CC = 11
export const DEFAULT_MIDI_CHANNEL = 1

export interface BandSet {
  name: string
  /** Band indexes, 0 = 100 Hz … 6 = 6.4 kHz. */
  bands: number[]
}

/** Always available. Custom sets live on the scene. */
export const BUILTIN_SETS: BandSet[] = [
  { name: 'Lows', bands: [0, 1] },
  { name: 'Mids', bands: [2, 3, 4] },
  { name: 'Highs', bands: [5, 6] },
]

export function expLabel(target: ExpTarget): string {
  return EXP_TARGETS.find((item) => item.id === target)?.label ?? 'Off'
}

export function isExpTarget(value: unknown): value is ExpTarget {
  return typeof value === 'string' && EXP_TARGETS.some((item) => item.id === value)
}
export type LoopId = 'clean' | 'blues' | 'chug' | 'lead'
export type ParamKind = 'gain' | 'band' | 'level'

export interface ParamDef {
  kind: ParamKind
  label: string
  band?: number
}

export const PARAMS: ParamDef[] = [
  { kind: 'gain', label: 'GAIN' },
  ...BANDS.map((band, index) => ({ kind: 'band' as const, label: band.label, band: index })),
  { kind: 'level', label: 'LEVEL' },
]

export interface EqState {
  enabled: boolean
  /** Drive into the soft clipper, 0 (clean) to 10 (heavy). */
  gain: number
  /** Post-EQ output trim in dB, −15 to +15. */
  level: number
  /** Seven band gains in dB, low to high, −15 to +15. */
  bands: number[]
}

export interface Scene {
  name: string
  order: Order
  eq1: EqState
  eq2: EqState
  /** Extra band groups for this scene. Lows, Mids, and Highs are always available. */
  bandSets?: BandSet[]
  /** On-screen expression pedal target. Older saves omit this. */
  expScreen?: ExpTarget
  /** MIDI expression CC target. Older saves omit this. */
  expMidi?: ExpTarget
  /**
   * When false, recalling this preset leaves EQ 1 as it is.
   * Missing means included, so older saves recall both blocks.
   */
  eq1Included?: boolean
  /** When false, recalling this preset leaves EQ 2 as it is. */
  eq2Included?: boolean
}

export interface LiveSound {
  eq1: EqState
  eq2: EqState
  order: Order
}

export interface SavedRig {
  scenes: Scene[]
  active: number
  focus: FocusEq
  param: number
  mode: FootMode
  view: ViewMode
  amp: boolean
  /** Master output trim in dB. Older saves omit this; loaders default it. */
  output: number
  /** Hold-boost output add, in dB. */
  boostLevel: number
  /** Hold-boost drive add, on the same 0–10-style scale as EQ gain, capped lower. */
  boostGain: number
  /** Learned expression CC, 0–127. Older saves omit this. */
  midiCc: number
  /** Learned expression channel, 1–16. */
  midiChannel: number
  /** Sounding state. Older saves omit this and use the active preset. */
  live?: LiveSound
}

export interface Transport {
  loop: LoopId | 'take'
  playing: boolean
  recording: boolean
  takeReady: boolean
}

export const LOOP_INFO: { id: LoopId; label: string; title: string }[] = [
  { id: 'clean', label: 'Clean', title: 'Clean Chords' },
  { id: 'blues', label: 'Blues', title: 'Blues Riff' },
  { id: 'chug', label: 'Chug', title: 'Rock Chug' },
  { id: 'lead', label: 'Lead', title: 'Lead Lick' },
]

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function roundTo(value: number, step: number): number {
  const rounded = Math.round(value / step) * step
  const snapped = Math.round(rounded * 10) / 10
  return Object.is(snapped, -0) ? 0 : snapped
}

export function formatDb(value: number): string {
  if (Object.is(value, -0) || value === 0) return '0.0 dB'
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toFixed(1)} dB`
}

export function formatGain(value: number): string {
  return value.toFixed(1)
}

export function paramValue(eq: EqState, param: ParamDef): string {
  if (param.kind === 'gain') return formatGain(eq.gain)
  if (param.kind === 'level') return formatDb(eq.level)
  return formatDb(eq.bands[param.band ?? 0] ?? 0)
}

export function emptyBands(): number[] {
  return [0, 0, 0, 0, 0, 0, 0]
}

export function cloneEq(eq: EqState): EqState {
  return {
    enabled: eq.enabled,
    gain: eq.gain,
    level: eq.level,
    bands: [...eq.bands],
  }
}

export function cloneScene(scene: Scene): Scene {
  return {
    name: scene.name,
    order: scene.order,
    eq1: cloneEq(scene.eq1),
    eq2: cloneEq(scene.eq2),
    bandSets: (scene.bandSets ?? []).map((set) => ({ name: set.name, bands: [...set.bands] })),
    expScreen: scene.expScreen ?? DEFAULT_EXP_SCREEN,
    expMidi: scene.expMidi ?? DEFAULT_EXP_MIDI,
    eq1Included: scene.eq1Included !== false,
    eq2Included: scene.eq2Included !== false,
  }
}
