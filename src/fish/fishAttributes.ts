// Runtime attributes that belong to one fish. Layout files intentionally do not
// contain these values because a fish's physiological state is reset on load.

// 单条鱼的运行时属性。属性名可扩展，未来新增个体状态（体质、花色偏好等）
// 时直接往包里放字段即可，存档不需要迁移。
export interface FishAttributes {
  satiety: number
  [name: string]: number
}

export const DEFAULT_FISH_ATTRIBUTES: Readonly<FishAttributes> = Object.freeze({ satiety: 0 })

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
  const attributes =
    state.attributes && typeof state.attributes === 'object' ? state.attributes : {}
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
