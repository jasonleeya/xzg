// 兼容已有脚本。新增代码请从 config/index.ts 或对应分类模块读取。
import { feed as food } from './config/game.ts'
import { fishCommon, fishDefaults, koi } from './config/fish/index.ts'
import { cherry } from './config/shrimp/index.ts'

export { aquarium } from './config/game.ts'
export const feed = Object.freeze({
  ...food,
  smallGain: fishDefaults.small.satietyGain,
  largeGain: fishDefaults.large.satietyGain,
  decay: fishCommon.decay,
  digest: fishCommon.digest,
  koi: koi.burst,
  shrimp: Object.freeze({ ...cherry, gain: cherry.satietyGain }),
})
