import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BAND_EDIT_MS,
  cycleTarget,
  effectiveDrive,
  nudgeStep,
  releaseTogglesEq,
  stepBand,
  targetMark,
} from '../src/targets.ts'

test('push knobs cycle EQ 1, EQ 2, then overall', () => {
  assert.equal(cycleTarget('all'), 'eq1')
  assert.equal(cycleTarget('eq1'), 'eq2')
  assert.equal(cycleTarget('eq2'), 'all')
  assert.equal(targetMark('eq1'), '1')
  assert.equal(targetMark('eq2'), '2')
  assert.equal(targetMark('all'), 'ALL')
})

test('gain and level steps stay on the 0.5 grid and inside range', () => {
  assert.equal(nudgeStep(0, 1, 0, 10), 0.5)
  assert.equal(nudgeStep(10, 1, 0, 10), 10)
  assert.equal(nudgeStep(0, -1, -15, 15), -0.5)
  assert.equal(nudgeStep(15, 1, -15, 15), 15)
  assert.equal(nudgeStep(-15, -1, -15, 15), -15)
  assert.equal(nudgeStep(0, -1, 0, 10), 0)
})

test('overall drive trims both EQs without leaving 0–10', () => {
  assert.equal(effectiveDrive(6, 0), 6)
  assert.equal(effectiveDrive(6, 2), 8)
  assert.equal(effectiveDrive(9, 4), 10)
  assert.equal(effectiveDrive(0, 0), 0)
})

test('band select steps through seven bands and stops at the ends', () => {
  assert.equal(stepBand(0, -1), 0)
  assert.equal(stepBand(0, 1), 1)
  assert.equal(stepBand(6, 1), 6)
  assert.equal(stepBand(3, -1), 2)
})

test('a short EQ press toggles, a hold or a preset combo does not', () => {
  assert.equal(releaseTogglesEq(BAND_EDIT_MS - 1, false), true)
  assert.equal(releaseTogglesEq(120, false), true)
  assert.equal(releaseTogglesEq(BAND_EDIT_MS, false), false)
  assert.equal(releaseTogglesEq(700, false), false)
  assert.equal(releaseTogglesEq(80, true), false)
  assert.equal(releaseTogglesEq(500, true), false)
})
