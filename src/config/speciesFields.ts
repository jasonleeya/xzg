// 目录与模拟共用的数据，不依赖游戏运行时。体长按厘米，观察范围按缸内单位。
export interface SpeciesFields {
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
  for (const field of ['displayLengthCm', 'speedMultiplier', 'noticeRange'] as const) {
    if (!Number.isFinite(entry[field]) || entry[field] <= 0) throw Error(`${id}.${field} 应为正数`)
  }
  for (const field of ['satietyGain', 'decay'] as const) {
    if (!Number.isFinite(entry[field]) || entry[field] < 0 || entry[field] > 100)
      throw Error(`${id}.${field} 应为 0 到 100 的百分数`)
  }
}

// 按原始配置是否写了此项来判断覆盖，显式指定与默认值相同的数字也算覆盖。
export function overrideFlags(merged: object, own: object): Record<string, boolean> {
  return Object.fromEntries(Object.keys(merged).map((key) => [key, Object.hasOwn(own, key)]))
}
