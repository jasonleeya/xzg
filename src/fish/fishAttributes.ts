import type { LifeTraits } from '../config/speciesFields.ts'

// 鱼和虾各自持有一份，暂停时停止更新，不随造景存档。
export interface FishAttributes {
  satiety: number
  fear: number
  boldness: number
  stamina: number
  [name: string]: number
}

export const DEFAULT_FISH_ATTRIBUTES: Readonly<FishAttributes> = Object.freeze({
  satiety: 0,
  fear: 0,
  boldness: 50,
  stamina: 100,
})

// 能挂属性包的最小形状。游动状态、鱼对象和测试里的普通对象都满足它。
export interface FishWithAttributes {
  attributes?: Partial<FishAttributes>
  satiety?: number
}

/**
 * Attach the extensible per-fish attribute bag and keep the old `fish.satiety`
 * access path working for callers and old debugging scripts.
 *
 * The alias is enumerable so snapshots and diagnostics still show it. A
 * structured clone turns it into a normal value while retaining the attribute
 * bag, which keeps existing pause/state tests deterministic.
 */
export function attachFishAttributes<T extends object>(
  fish: T,
  initial: Partial<FishAttributes> = {},
): T & FishWithAttributes & { satiety: number } {
  const state = fish as FishWithAttributes
  const previous = state.satiety
  const attributes = state.attributes && typeof state.attributes === 'object' ? state.attributes : {}
  state.attributes = Object.assign({}, DEFAULT_FISH_ATTRIBUTES, attributes, initial)
  if (Number.isFinite(previous) && !Number.isFinite(attributes.satiety))
    state.attributes.satiety = previous
  const descriptor = Object.getOwnPropertyDescriptor(fish, 'satiety')
  if (!descriptor?.get || !descriptor?.set) {
    delete (fish as FishWithAttributes).satiety
    Object.defineProperty(fish, 'satiety', {
      enumerable: true,
      configurable: true,
      get() {
        return this.attributes?.satiety ?? 0
      },
      set(value) {
        if (!this.attributes || typeof this.attributes !== 'object') this.attributes = {}
        this.attributes.satiety = value
      },
    })
  }
  return fish as T & FishWithAttributes & { satiety: number }
}

export function fishAttributes(fish: FishWithAttributes): FishAttributes {
  if (!fish.attributes || typeof fish.attributes !== 'object') attachFishAttributes(fish)
  return fish.attributes as FishAttributes
}

export function readFishAttribute(fish: FishWithAttributes, name: string, fallback = 0) {
  const value = fishAttributes(fish)[name]
  return Number.isFinite(value) ? value : fallback
}

export function writeFishAttribute(fish: FishWithAttributes, name: string, value: number) {
  fishAttributes(fish)[name] = value
  return value
}

const points = (n: number) => Math.max(0, Math.min(100, n))
// 造景存档只保存品种和数量。按品种与序号还原性格，独立取样，不消耗运动随机数。
export function individualBoldness(species: string, slot: number) {
  let seed = 0
  for (const ch of species) seed = Math.imul(31, seed) + ch.charCodeAt(0)
  seed = (seed + Math.imul(2654435761, slot + 1)) >>> 0
  seed ^= seed >>> 16
  const next = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  next()
  // 两次取样取平均，温和的个体多，两端的极端性格少。
  return Math.round((next() + next()) * 50)
}

export function addFear(
  animal: FishWithAttributes,
  traits: Pick<LifeTraits, 'startleGain' | 'boldnessEffect'>,
  intensity = 1,
) {
  const state = fishAttributes(animal)
  const sensitivity = 1 + (1 - points(state.boldness ?? 50) / 50) * traits.boldnessEffect
  state.fear = points((state.fear ?? 0) + traits.startleGain * intensity * sensitivity)
}

// 普通活动可以恢复体力，冲刺和急逃会消耗。只记录体力，不限制脱困速度。
export function stepCondition(
  animal: FishWithAttributes,
  dt: number,
  calmRate: number,
  exertion: number,
) {
  const state = fishAttributes(animal)
  state.fear = points((state.fear ?? 0) - dt * calmRate)
  state.stamina = points((state.stamina ?? 100) + dt * (3 - 3 * exertion))
}
