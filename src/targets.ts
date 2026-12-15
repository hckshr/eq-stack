/** How long an EQ footswitch must be held before it edits bands instead of toggling. */
export const BAND_EDIT_MS = 400

/** Push-knob targets fall back to the master trim after this much quiet. */
export const TARGET_IDLE_MS = 4000

export type KnobTarget = 'eq1' | 'eq2' | 'all'

export function cycleTarget(target: KnobTarget): KnobTarget {
  if (target === 'eq1') return 'eq2'
  if (target === 'eq2') return 'all'
  return 'eq1'
}

export function targetMark(target: KnobTarget): '1' | '2' | 'ALL' {
  if (target === 'eq1') return '1'
  if (target === 'eq2') return '2'
  return 'ALL'
}

export function nudgeStep(value: number, dir: -1 | 1, min: number, max: number, step = 0.5): number {
  const next = Math.round((value + dir * step) / step) * step
  const snapped = Math.round(next * 10) / 10
  const clean = Object.is(snapped, -0) ? 0 : snapped
  return Math.min(max, Math.max(min, clean))
}

/** Band index stays inside 100 Hz … 6.4 kHz. */
export function stepBand(index: number, dir: -1 | 1): number {
  return Math.min(6, Math.max(0, index + dir))
}

/** Overall drive is a trim added to that EQ's own gain, still inside 0–10. */
export function effectiveDrive(eqGain: number, masterGain: number): number {
  return Math.min(10, Math.max(0, eqGain + masterGain))
}

/** A short press toggles the EQ. A hold, or a press eaten by the preset combo, does not. */
export function releaseTogglesEq(heldMs: number, ate: boolean): boolean {
  return !ate && heldMs < BAND_EDIT_MS
}
