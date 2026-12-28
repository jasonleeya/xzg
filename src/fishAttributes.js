// Runtime attributes that belong to one fish. Layout files intentionally do not
// contain these values because a fish's physiological state is reset on load.
export const DEFAULT_FISH_ATTRIBUTES = Object.freeze({ satiety: 0 })

/**
 * Attach the extensible per-fish attribute bag and keep the old `fish.satiety`
 * access path working for callers and old debugging scripts.
 *
 * The alias is enumerable so snapshots and diagnostics still show it. A
 * structured clone turns it into a normal value while retaining the attribute
 * bag, which keeps existing pause/state tests deterministic.
 */
export function attachFishAttributes(fish, initial = {}) {
  const previous = fish.satiety
  const attributes = fish.attributes && typeof fish.attributes === 'object' ? fish.attributes : {}
  fish.attributes = Object.assign({}, DEFAULT_FISH_ATTRIBUTES, attributes, initial)
  if (Number.isFinite(previous) && !Number.isFinite(attributes.satiety))
    fish.attributes.satiety = previous
  const descriptor = Object.getOwnPropertyDescriptor(fish, 'satiety')
  if (!descriptor?.get || !descriptor?.set) {
    delete fish.satiety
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
  return fish
}

export function fishAttributes(fish) {
  if (!fish.attributes || typeof fish.attributes !== 'object') attachFishAttributes(fish)
  return fish.attributes
}

export function readFishAttribute(fish, name, fallback = 0) {
  const value = fishAttributes(fish)[name]
  return Number.isFinite(value) ? value : fallback
}

export function writeFishAttribute(fish, name, value) {
  fishAttributes(fish)[name] = value
  return value
}
