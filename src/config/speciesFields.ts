// 目录与模拟共用的数据，不依赖游戏运行时。体长按厘米，观察范围按缸内单位。
const zones = ['上层', '中上层', '中层', '中下层', '底层', '全水层'] as const
const diets = ['杂食', '偏动物性', '偏植物性', '生物膜与碎屑'] as const
// 物种偏好为游戏设定。惊吓值按 0–100 点计，恢复速度按模拟秒计。
export interface LifeTraits {
  preferredZone: (typeof zones)[number]
  diet: (typeof diets)[number]
  coverAffinity: number
  startleGain: number
  boldnessEffect: number
  calmRate: number
}
export const lifeDefaults = Object.freeze<LifeTraits>({
  preferredZone: '中层',
  diet: '杂食',
  coverAffinity: 0.45,
  startleGain: 32,
  boldnessEffect: 0.4,
  calmRate: 2,
})
export interface SpeciesFields extends LifeTraits {
  id: string
  name: string
  scientificName: string
  group: string
  displayLengthCm: number
  color: string
  speedMultiplier: number
  satietyGain: number
  noticeRange: number
  decay: number
}
export type ConfigSource = 'common' | 'size' | 'species'
export const schoolColor = '#62d7e7'

export function checkSpecies(entry: SpeciesFields) {
  const { id, name, scientificName, group, color } = entry
  if (!/^[a-z][a-z0-9_]*$/.test(id) || !name?.trim() || !scientificName?.trim() || !group?.trim())
    throw Error('生物目录信息不完整 ' + id)
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw Error('无效的目录颜色 ' + id)
  if (!zones.includes(entry.preferredZone) || !diets.includes(entry.diet))
    throw Error(id + ' 的水层或食性无效')
  checkFraction(id, 'coverAffinity', entry.coverAffinity)
  checkFraction(id, 'boldnessEffect', entry.boldnessEffect)
  if (!Number.isFinite(entry.startleGain) || entry.startleGain < 0 || entry.startleGain > 100)
    throw Error(id + '.startleGain 应为 0 到 100')
  if (!Number.isFinite(entry.calmRate) || entry.calmRate <= 0) throw Error(id + '.calmRate 应为正数')
  for (const field of ['displayLengthCm', 'speedMultiplier', 'noticeRange'] as const) {
    if (!Number.isFinite(entry[field]) || entry[field] <= 0) throw Error(`${id}.${field} 应为正数`)
  }
  for (const field of ['satietyGain', 'decay'] as const) {
    if (!Number.isFinite(entry[field]) || entry[field] < 0 || entry[field] > 100)
      throw Error(`${id}.${field} 应为 0 到 100 的百分数`)
  }
}

export function checkFraction(id: string, key: string, value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 1) throw Error(id + '.' + key + ' 应为 0 至 1')
}

// 按原始配置是否写了此项来判断覆盖，显式指定与默认值相同的数字也算覆盖。
export function overrideFlags(merged: object, own: object): Record<string, boolean> {
  return Object.fromEntries(Object.keys(merged).map((key) => [key, Object.hasOwn(own, key)]))
}
