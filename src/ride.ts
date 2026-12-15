import { BANDS, BUILTIN_SETS, type BandSet, type Scene } from './types'

export interface RideTarget {
  key: string
  label: string
  bands: number[]
}

/** Singles first, then Lows / Mids / Highs, then sets saved on the scene. */
export function rideTargets(scene: Scene): RideTarget[] {
  const singles = BANDS.map((band, index) => ({
    key: `b${index}`,
    label: band.short,
    bands: [index],
  }))
  const groups = [...BUILTIN_SETS, ...(scene.bandSets ?? [])].map((set) => ({
    key: setKey(set),
    label: set.name,
    bands: [...set.bands],
  }))
  return [...singles, ...groups]
}

export function setKey(set: BandSet): string {
  return `s:${set.name}`
}

export function sameBands(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false
  const left = [...a].sort((x, y) => x - y)
  const right = [...b].sort((x, y) => x - y)
  return left.every((value, index) => value === right[index])
}

export function bandsFor(scene: Scene, key: string, series: number[]): number[] {
  if (key === 'series') {
    const clean = series.filter((band) => band >= 0 && band <= 6)
    return clean.length > 0 ? clean : [3]
  }
  const found = rideTargets(scene).find((target) => target.key === key)
  return found?.bands ?? [3]
}

export function rideLabel(scene: Scene, key: string, series: number[]): string {
  if (key === 'series') {
    const bands = bandsFor(scene, key, series)
    return bands.map((index) => BANDS[index]?.short ?? '').filter(Boolean).join('+')
  }
  return rideTargets(scene).find((target) => target.key === key)?.label ?? '800'
}
