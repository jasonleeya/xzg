import { freezeConfig } from '../freeze.ts'
import {
  lifeDefaults,
  checkFraction,
  checkSpecies,
  overrideFlags,
  type ConfigSource,
  type SpeciesFields,
} from '../speciesFields.ts'
import neonData from './neon.ts'
import cardinalData from './cardinal.ts'
import guppyData from './guppy.ts'
import platyData from './platy.ts'
import swordtailData from './swordtail.ts'
import bettaData from './betta.ts'
import zebraDanioData from './zebra_danio.ts'
import harlequinRasboraData from './harlequin_rasbora.ts'
import bronzeCorydorasData from './bronze_corydoras.ts'
import honeyGouramiData from './honey_gourami.ts'
import dwarfGouramiData from './dwarf_gourami.ts'
import angelfishData from './angelfish.ts'
import goldfishData from './goldfish.ts'
import koiData from './koi.ts'

export interface FishSpecies extends SpeciesFields {
  shrimpThreatRangeCm: number
  schoolAffinity: number
  territoriality: number
  small: boolean
  patterns: number[]
  digest: number
  burst?: { bitesPerBurst: number; biteSeconds: number; resetSeconds: number; closeRange: number }
}

// 每分钟饱食度降低的百分点、每轮消化等待秒数和目录色。
export const fishCommon = {
  ...lifeDefaults,
  // 0 表示不会惊动成虾。各鱼种可指定鱼嘴至虾身的警戒距离，与体型、领地性分开。
  shrimpThreatRangeCm: 0,
  schoolAffinity: 0.5,
  territoriality: 0.15,
  decay: 5,
  digest: 1,
  color: '#ffc954',
}
// speedMultiplier 乘以个体基础游速，satietyGain 是每粒增量，noticeRange 是发现浮粮的距离。
const sizeOverrides = {
  small: { speedMultiplier: 1.18, satietyGain: 35, noticeRange: 0.76 },
  large: { speedMultiplier: 1.27, satietyGain: 16, noticeRange: 1.04 },
}
export const fishDefaults = {
  small: { ...fishCommon, ...sizeOverrides.small },
  large: { ...fishCommon, ...sizeOverrides.large },
}

type DefaultKey = keyof typeof fishDefaults.small
export type FishDefinition = Omit<FishSpecies, DefaultKey> & Partial<Pick<FishSpecies, DefaultKey>>

// 按原造景面板顺序注册。新增鱼只需在同名文件填写目录字段和需要覆盖的参数。
const entries: FishDefinition[] = [
  neonData,
  cardinalData,
  guppyData,
  platyData,
  swordtailData,
  bettaData,
  zebraDanioData,
  harlequinRasboraData,
  bronzeCorydorasData,
  honeyGouramiData,
  dwarfGouramiData,
  angelfishData,
  goldfishData,
  koiData,
]

export const fishOverrides: Record<string, Record<string, boolean>> = {}
export const fishSpecies = entries.map((entry): FishSpecies => {
  const item = { ...fishDefaults[entry.small ? 'small' : 'large'], ...entry }
  const { id, small, patterns, digest, burst } = item
  checkSpecies(item)
  checkFraction(id, 'schoolAffinity', item.schoolAffinity)
  checkFraction(id, 'territoriality', item.territoriality)
  if (!Number.isFinite(item.shrimpThreatRangeCm) || item.shrimpThreatRangeCm < 0)
    throw Error(id + '.shrimpThreatRangeCm 应为非负数')
  // 旧存档把这三个 ID 合并成锦鲤，保留它们以免新物种读档后变成锦鲤。
  if (['shrimp', 'gold', 'tancho', 'tricolor'].includes(id) || Object.hasOwn(fishOverrides, id))
    throw Error('物种 ID 冲突 ' + id)
  if (
    typeof small !== 'boolean' ||
    !patterns?.length ||
    !patterns.every((p) => Number.isInteger(p) && p >= 0)
  )
    throw Error('鱼种体型或花色配置错误 ' + id)
  if (!Number.isFinite(digest) || digest < 0) throw Error(id + '.digest 应为非负数')
  if (burst) {
    const { bitesPerBurst, biteSeconds, resetSeconds, closeRange } = burst
    if (
      !Number.isSafeInteger(bitesPerBurst) ||
      bitesPerBurst < 1 ||
      ![biteSeconds, resetSeconds, closeRange].every((n) => Number.isFinite(n) && n > 0)
    )
      throw Error('连续摄食配置错误 ' + id)
  }
  const flags = overrideFlags(item, entry)
  if (burst) for (const key of Object.keys(burst)) flags['burst.' + key] = true
  fishOverrides[id] = flags
  return item
})
export const fishById: Record<string, FishSpecies> = Object.fromEntries(
  fishSpecies.map((item) => [item.id, item]),
)
freezeConfig(fishDefaults)
freezeConfig(fishCommon)
freezeConfig(fishSpecies)
freezeConfig(fishById)
freezeConfig(fishOverrides)
export const speciesById: ReadonlyMap<string, FishSpecies> = new Map(Object.entries(fishById))
export const {
  neon,
  cardinal,
  guppy,
  platy,
  swordtail,
  betta,
  zebra_danio: zebraDanio,
  harlequin_rasbora: harlequinRasbora,
  bronze_corydoras: bronzeCorydoras,
  honey_gourami: honeyGourami,
  dwarf_gourami: dwarfGourami,
  angelfish,
  goldfish,
  koi,
} = fishById

// 嵌套字段可传入 'burst.biteSeconds'。公共项只在 fishCommon 维护一处。
export function fishSource(id: string, field: string): ConfigSource {
  if (fishOverrides[id]?.[field]) return 'species'
  return Object.hasOwn(sizeOverrides[fishById[id].small ? 'small' : 'large'], field) ? 'size' : 'common'
}
