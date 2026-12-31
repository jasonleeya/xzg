// 公共读取入口。仅导出配置数据，不加载 Three.js、编辑器或调试界面。
export { aquarium, feed, recovery, validateGame } from './game.ts'
export { lifeDefaults } from './speciesFields.ts'
export {
  fishCommon,
  fishDefaults,
  fishSpecies,
  fishById,
  fishSource,
  type FishSpecies,
} from './fish/index.ts'
export {
  shrimpDefaults,
  cherry,
  shrimpSpecies,
  shrimpSource,
  type ShrimpSpecies,
} from './shrimp/index.ts'
export { sceneryDefaults, sceneryOverrides, scenery } from './scenery.ts'
