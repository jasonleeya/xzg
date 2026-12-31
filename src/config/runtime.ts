import { feed } from './game.ts'
import { fishById, fishCommon, fishDefaults } from './fish/index.ts'
import { cherry } from './shrimp/index.ts'

// 鱼粮与鱼类共享的调试初值。每缸只复制一次，模拟子步直接读取已合并的参数。
export const defaults = Object.freeze({
  portion: feed.portion,
  sinkSpeed: feed.sinkSpeed,
  smallGain: fishDefaults.small.satietyGain,
  largeGain: fishDefaults.large.satietyGain,
  decay: fishCommon.decay,
  digest: fishCommon.digest,
})

export function createTuning() {
  return {
    settings: { ...defaults },
    fish: structuredClone(fishById),
    shrimp: structuredClone(cherry),
  }
}
export type Tuning = ReturnType<typeof createTuning>
