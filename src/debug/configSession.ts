import { cherry, fishById, fishSource, shrimpSource } from '../config/index.ts'
import { defaults, type Tuning } from '../config/runtime.ts'

// 只在开发页加载。每种临时参数有明确范围，目录标识、体长和几何数据保持只读。
export const liveFields: Record<
  string,
  [label: string, unit: string, min: number, max: number, integer?: boolean]
> = {
  speedMultiplier: ['速度倍率', '倍', 0.1, 4],
  startleGain: ['敲击基础惊吓', '点', 0, 100],
  boldnessEffect: ['胆量影响幅度', '0–1', 0, 1],
  calmRate: ['平静恢复速度', '点/秒', 0.01, 20],
  cruiseChance: ['巡游概率', '0–1', 0, 1],
  interceptChance: ['每批离底拦食概率', '0–1', 0, 1],
  interceptLimit: ['每批拦食上限', '只', 1, 128, true],
  interceptRange: ['下沉粮察觉距离', '缸内单位', 0.01, 4],
  interceptSinkRate: ['快沉粮基础沉速', '单位/秒', 0, 0.6],
  algaeReserve: ['藻膜维持下限', '%', 0, 100],
  algaeSatietyCap: ['刮藻补给上限', '%', 0, 100],
  algaeGainPerMinute: ['刮藻补给', '%/分钟', 0, 100],
  cruiseSpeed: ['巡游速度', '单位/秒', 0.01, 0.5],
  shelterCalmMultiplier: ['藏身恢复倍率', '倍', 1, 5],
  fearHideBonus: ['满惊吓躲藏增幅', '0–1', 0, 1],
  shrimpThreatRangeCm: ['对虾威胁距离', '厘米，0 关闭', 0, 25],
  fishThreatScale: ['威胁鱼惊吓系数', '0–1', 0, 1],
  fearFoodThreshold: ['暂缓离开藏处追食', '点', 1, 100],
  noticeRange: ['察觉距离', '缸内单位', 0.01, 4],
  satietyGain: ['每粒饱食度', '%', 0, 100],
  decay: ['饱食度消耗', '%/分钟', 0, 100],
  digest: ['消化间隔', '秒', 1, 60],
  'burst.bitesPerBurst': ['每组连吃', '粒', 1, 100, true],
  'burst.biteSeconds': ['组内间隔', '秒', 0.1, 10],
  'burst.resetSeconds': ['连吃重置', '秒', 0.1, 60],
  'burst.closeRange': ['近嘴减速距离', '缸内单位', 0.01, 1],
  digestSeconds: ['消化间隔', '秒', 0.1, 120],
  crawlSpeed: ['爬行速度', '单位/秒', 0.005, 0.5],
  dartSpeed: ['追食速度', '单位/秒', 0.01, 1],
  swimSpeed: ['游泳速度', '单位/秒', 0.01, 1],
}

export function createConfigSession(tuning: Tuning) {
  const { settings, fish, shrimp } = tuning
  const changes = new Map<string, Map<string, number>>()
  const profile = (id: string) => (id === shrimp.id ? shrimp : fish[id])
  // 大小鱼的全缸参数只替换继承值。单独填写的品种参数即使和默认数字相同，也保留优先级。
  function inherited(id: string, field: string) {
    const base = fishById[id]
    if (!base) return
    const source = fishSource(id, field)
    if (source === 'size' && field === 'satietyGain') return base.small ? 'smallGain' : 'largeGain'
    if (source === 'common' && (field === 'decay' || field === 'digest')) return field
  }
  function source(id: string, field: string) {
    if (changes.get(id)?.has(field)) return 'temporary'
    const key = inherited(id, field)
    if (key && settings[key] !== defaults[key]) return 'sessionDefault'
    return id === shrimp.id ? shrimpSource(id, field) : fishSource(id, field)
  }
  function apply(id: string) {
    const target = profile(id)
    // 保留对象引用，已经入缸的个体与之后新增的个体同步生效。
    Object.assign(target, structuredClone(id === shrimp.id ? cherry : fishById[id]))
    for (const field of ['satietyGain', 'decay', 'digest']) {
      const key = inherited(id, field)
      if (key) target[field] = settings[key]
    }
    for (const [field, value] of changes.get(id) ?? []) {
      if (field.startsWith('burst.')) target['burst'][field.slice(6)] = value
      else target[field] = value
    }
  }
  function set(id: string, field: string, value: number) {
    const rule = liveFields[field]
    const target = profile(id)
    const current = field.startsWith('burst.') ? target?.['burst']?.[field.slice(6)] : target?.[field]
    if (
      !rule ||
      typeof current !== 'number' ||
      !Number.isFinite(value) ||
      value < rule[2] ||
      value > rule[3] ||
      (field === 'algaeReserve' && value > shrimp.algaeSatietyCap) ||
      (field === 'algaeSatietyCap' && value < shrimp.algaeReserve) ||
      (rule[4] && !Number.isInteger(value))
    )
      throw Error('调试值超出范围 ' + id + '.' + field)
    if (!changes.has(id)) changes.set(id, new Map())
    changes.get(id).set(field, value)
    apply(id)
  }
  function reset(id: string) {
    changes.delete(id)
    apply(id)
  }
  function updateSettings(patch: Partial<typeof settings>) {
    Object.assign(settings, patch)
    for (const id of Object.keys(fish)) apply(id)
  }
  return {
    tuning,
    profile,
    source,
    set,
    reset,
    updateSettings,
    resetSettings: () => updateSettings(defaults),
    changed: (id: string) => changes.has(id),
  }
}
export type ConfigSession = ReturnType<typeof createConfigSession>
