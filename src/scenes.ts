import {
  BOOST_GAIN_MAX,
  BOOST_GAIN_MIN,
  BOOST_LEVEL_MAX,
  BOOST_LEVEL_MIN,
  DEFAULT_BOOST_GAIN,
  DEFAULT_BOOST_LEVEL,
  DEFAULT_EXP_MIDI,
  DEFAULT_EXP_SCREEN,
  DEFAULT_MIDI_CC,
  DEFAULT_MIDI_CHANNEL,
  DEFAULT_OUTPUT,
  OUTPUT_MAX,
  OUTPUT_MIN,
  clamp,
  cloneEq,
  cloneScene,
  emptyBands,
  isExpTarget,
  roundTo,
  type BandSet,
  type EqState,
  type ExpTarget,
  type LiveSound,
  type SavedRig,
  type Scene,
} from './types'

const STORAGE_KEY = 'eq-stack.v1'

function eq(enabled: boolean, gain: number, level: number, bands: number[]): EqState {
  return { enabled, gain, level, bands: [...bands] }
}

/**
 * Six factory programs aimed at using graphic EQs as boosts and overdrives.
 * Bank 1 is scenes 0–2 (footswitches A B C). Bank 2 is scenes 3–5.
 * Fat Neck Push is stored with the blocks swapped so order is part of the preset.
 */
const FACTORY: Scene[] = [
  {
    name: 'Clean Sparkle Boost',
    order: '1>2',
    eq1: eq(true, 1, 5, [0, 0, -1.5, 0, 2, 4, 3]),
    eq2: eq(false, 2, 0, [0, 0.5, 1, 2, 1.5, 0.5, 0]),
  },
  {
    name: 'Mid-Hump OD',
    order: '1>2',
    eq1: eq(true, 6, 1, [-4, -2, 1.5, 6, 4.5, 1, -2.5]),
    eq2: eq(true, 2.5, 0, [-1.5, 0, 1, 2.5, 2, 1.5, 0]),
  },
  {
    name: 'Stacked Lead',
    order: '1>2',
    eq1: eq(true, 7, 1.5, [-3, -1, 2.5, 5, 4, 2, 0]),
    eq2: eq(true, 5.5, 2.5, [-2, 0, 1.5, 3.5, 4.5, 3, 1]),
  },
  {
    name: 'Fat Neck Push',
    order: '2>1',
    eq1: eq(true, 3.5, 3, [6, 4.5, 2.5, 0.5, 0, -1, -2]),
    eq2: eq(true, 2, 1.5, [3, 2.5, 1.5, 0, 0.5, 0, -1]),
  },
  {
    name: 'Scooped Crunch',
    order: '1>2',
    eq1: eq(true, 6.5, 0, [5, 3, -1.5, -6, -4, 2, 5]),
    eq2: eq(true, 4, 1.5, [2, 1, -1, -3, -1.5, 3, 4]),
  },
  {
    name: 'Flat Unity',
    order: '1>2',
    eq1: eq(true, 0, 0, emptyBands()),
    eq2: eq(true, 0, 0, emptyBands()),
  },
]

export function createFactoryScenes(): Scene[] {
  return FACTORY.map((scene) => cloneScene(scene))
}

export function scenesFingerprint(scenes: Scene[]): string {
  return JSON.stringify(scenes.map(normalizeScene))
}

function normalizeScene(scene: Scene): Scene {
  return {
    name: scene.name,
    order: scene.order,
    eq1: {
      enabled: scene.eq1.enabled,
      gain: scene.eq1.gain,
      level: scene.eq1.level,
      bands: [...scene.eq1.bands],
    },
    eq2: {
      enabled: scene.eq2.enabled,
      gain: scene.eq2.gain,
      level: scene.eq2.level,
      bands: [...scene.eq2.bands],
    },
    bandSets: readSets(scene.bandSets),
    expScreen: readTarget(scene.expScreen, DEFAULT_EXP_SCREEN),
    expMidi: readTarget(scene.expMidi, DEFAULT_EXP_MIDI),
    eq1Included: scene.eq1Included !== false,
    eq2Included: scene.eq2Included !== false,
  }
}

function readTarget(value: unknown, fallback: ExpTarget): ExpTarget {
  return isExpTarget(value) ? value : fallback
}

function readSets(value: unknown): BandSet[] {
  if (!Array.isArray(value)) return []
  const sets: BandSet[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const raw = item as BandSet
    const name = cleanName(typeof raw.name === 'string' ? raw.name : '', '').slice(0, 16)
    if (!name || !Array.isArray(raw.bands)) continue
    const bands = [...new Set(raw.bands.filter((band) => Number.isInteger(band) && band >= 0 && band <= 6))]
    if (bands.length === 0) continue
    sets.push({ name, bands })
    if (sets.length >= 4) break
  }
  return sets
}

function isEq(value: unknown): value is EqState {
  if (!value || typeof value !== 'object') return false
  const eqState = value as EqState
  return (
    typeof eqState.enabled === 'boolean' &&
    typeof eqState.gain === 'number' &&
    eqState.gain >= 0 &&
    eqState.gain <= 10 &&
    typeof eqState.level === 'number' &&
    eqState.level >= -15 &&
    eqState.level <= 15 &&
    Array.isArray(eqState.bands) &&
    eqState.bands.length === 7 &&
    eqState.bands.every((band) => typeof band === 'number' && band >= -15 && band <= 15)
  )
}

function isScene(value: unknown): value is Scene {
  if (!value || typeof value !== 'object') return false
  const scene = value as Scene
  return (
    typeof scene.name === 'string' &&
    (scene.order === '1>2' || scene.order === '2>1') &&
    isEq(scene.eq1) &&
    isEq(scene.eq2)
  )
}

function cleanName(name: string, fallback: string): string {
  const trimmed = name.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40)
  return trimmed || fallback
}

export function loadRig(): SavedRig | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as Partial<SavedRig> & { v?: number }
    if (!Array.isArray(data.scenes) || data.scenes.length !== 6) return null
    if (!data.scenes.every(isScene)) return null
    const factory = createFactoryScenes()
    const scenes = data.scenes.map((scene, index) => ({
      ...normalizeScene(scene),
      name: cleanName(scene.name, factory[index].name),
    }))
    const active = data.active
    const focus = data.focus
    const param = data.param
    const mode = data.mode
    const view = data.view
    if (typeof active !== 'number' || active < 0 || active > 5) return null
    if (focus !== 1 && focus !== 2) return null
    if (typeof param !== 'number' || param < 0 || param > 8) return null
    if (mode !== 'scene' && mode !== 'stomp') return null
    if (view !== 'focus' && view !== 'stack') return null
    if (typeof data.amp !== 'boolean') return null
    return {
      scenes,
      active,
      focus,
      param,
      mode,
      view,
      amp: data.amp,
      output: readScaled(data.output, OUTPUT_MIN, OUTPUT_MAX, DEFAULT_OUTPUT),
      boostLevel: readScaled(data.boostLevel, BOOST_LEVEL_MIN, BOOST_LEVEL_MAX, DEFAULT_BOOST_LEVEL),
      boostGain: readScaled(data.boostGain, BOOST_GAIN_MIN, BOOST_GAIN_MAX, DEFAULT_BOOST_GAIN),
      midiCc: readInt(data.midiCc, 0, 127, DEFAULT_MIDI_CC),
      midiChannel: readInt(data.midiChannel, 1, 16, DEFAULT_MIDI_CHANNEL),
      live: readLive(data.live),
    }
  } catch {
    return null
  }
}

/** Optional rig fields from older saves. Invalid values fall back instead of rejecting the rig. */
function readScaled(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return clamp(roundTo(value, 0.5), min, max)
}

function readInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return clamp(Math.round(value), min, max)
}

function readLive(value: unknown): LiveSound | undefined {
  if (!value || typeof value !== 'object') return undefined
  const live = value as LiveSound
  if (!isEq(live.eq1) || !isEq(live.eq2)) return undefined
  if (live.order !== '1>2' && live.order !== '2>1') return undefined
  return { eq1: cloneEq(live.eq1), eq2: cloneEq(live.eq2), order: live.order }
}

export function saveRig(rig: SavedRig): boolean {
  try {
    const payload = {
      v: 1,
      scenes: rig.scenes.map(normalizeScene),
      active: rig.active,
      focus: rig.focus,
      param: rig.param,
      mode: rig.mode,
      view: rig.view,
      amp: rig.amp,
      output: rig.output,
      boostLevel: rig.boostLevel,
      boostGain: rig.boostGain,
      midiCc: rig.midiCc,
      midiChannel: rig.midiChannel,
      live: rig.live
        ? { eq1: cloneEq(rig.live.eq1), eq2: cloneEq(rig.live.eq2), order: rig.live.order }
        : undefined,
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
    return true
  } catch {
    return false
  }
}
