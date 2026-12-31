import { freezeConfig } from '../freeze.ts'
import {
  lifeDefaults,
  checkFraction,
  checkSpecies,
  overrideFlags,
  type ConfigSource,
  type SpeciesFields,
} from '../speciesFields.ts'
import cherryData from './cherry.ts'

// 共用拾食、移动和躲藏参数。时长按秒，距离按缸内单位，速度按缸内单位每秒。
export const shrimpDefaults = {
  ...lifeDefaults,
  // 在遮蔽中更快平静。满惊吓时单次躲藏最多增加 60%。
  shelterCalmMultiplier: 1.5,
  fearHideBonus: 0.6,
  fishThreatScale: 0.7,
  fearFoodThreshold: 55,
  // 全部水草从脚下砂面起算，低于此高度只提供遮蔽，不吸附虾。单位为厘米。
  plantPassageCm: 2,
  speedMultiplier: 1,
  satietyGain: 12,
  decay: 2,
  digestSeconds: 9,
  noticeRange: 0.85,
  grabDistance: 0.05,
  eatSeconds: [4, 8],
  crawlSpeed: 0.05,
  dartSpeed: 0.12,
  swimSpeed: 0.32,
  shelterSeconds: [30, 50],
  // 躲藏或停歇结束后主动离底巡游的概率，巡游速度为场景单位/秒。
  cruiseChance: 0.32,
  cruiseSpeed: 0.16,
}
type ShrimpSettings = typeof shrimpDefaults
export type ShrimpDefinition = Omit<SpeciesFields, keyof ShrimpSettings> & Partial<ShrimpSettings>
export type ShrimpSpecies = SpeciesFields & ShrimpSettings

export const shrimpOverrides: Record<string, Record<string, boolean>> = {}
function resolveShrimp(entry: ShrimpDefinition): ShrimpSpecies {
  const item = { ...shrimpDefaults, ...entry }
  checkSpecies(item)
  if (!Number.isFinite(item.plantPassageCm) || item.plantPassageCm < 0)
    throw Error(item.id + '.plantPassageCm 应为非负数')
  if (Object.hasOwn(shrimpOverrides, item.id)) throw Error('虾种 ID 冲突 ' + item.id)
  for (const field of ['cruiseChance', 'fishThreatScale', 'fearHideBonus'] as const)
    checkFraction(item.id, field, item[field])
  if (!Number.isFinite(item.shelterCalmMultiplier) || item.shelterCalmMultiplier < 1)
    throw Error(item.id + '.shelterCalmMultiplier 应不小于 1')
  if (
    !Number.isFinite(item.fearFoodThreshold) ||
    item.fearFoodThreshold <= 0 ||
    item.fearFoodThreshold > 100
  )
    throw Error(item.id + '.fearFoodThreshold 应大于 0 且不超过 100')
  for (const key of [
    'crawlSpeed',
    'dartSpeed',
    'swimSpeed',
    'cruiseSpeed',
    'grabDistance',
    'digestSeconds',
  ] as const) {
    if (!Number.isFinite(item[key]) || item[key] <= 0) throw Error(`${item.id}.${key} 应为正数`)
  }
  for (const key of ['eatSeconds', 'shelterSeconds'] as const) {
    const range = item[key]
    if (range.length !== 2 || !range.every(Number.isFinite) || range[0] <= 0 || range[1] < range[0])
      throw Error(`${item.id}.${key} 应为从小到大的正数区间`)
  }
  const flags = overrideFlags(item, entry)
  shrimpOverrides[item.id] = flags
  return item
}

export const cherry = resolveShrimp(cherryData)
export const shrimpSpecies = freezeConfig([cherry])
freezeConfig(shrimpDefaults)
freezeConfig(shrimpOverrides)
export function shrimpSource(id: string, field: string): ConfigSource {
  return shrimpOverrides[id]?.[field.split('.')[0]] ? 'species' : 'common'
}
