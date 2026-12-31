import { fishSpecies } from './fish/index.ts'
import { shrimpSpecies } from './shrimp/index.ts'
import { freezeConfig } from './freeze.ts'

// 全局设置。容量为正整数，鱼虾共用名额。默认数量只在新建时使用。
export const aquarium = freezeConfig({
  maxLife: 64,
  maxItems: 100,
  maxPebbles: 3200,
  maxLayers: 6,
  undoSteps: 40,
  // 只影响新缸，超出总量时按下列顺序分配。
  initialLife: { koi: 7, neon: 12, shrimp: 0 } as Record<string, number>,
  initialPebbles: 165,
})

// 脱困只统计本应移动的模拟时间。缓慢巡航会按预期速度延长检测窗口。
export const recovery = freezeConfig({
  fishBlockedSeconds: 1.4,
  fishConfinedSeconds: 3.6,
  shrimpConfinedSeconds: 4,
})
for (const [field, value] of Object.entries(recovery)) {
  if (!Number.isFinite(value) || value <= 0) throw Error('recovery.' + field + ' 应为正数')
}

// 投喂与鱼粮参数。长度单位 = 缸内 1 单位（25 cm），时间单位 = 秒。
export const feed = freezeConfig({
  // 每次投喂的颗粒数。
  portion: 10,
  maxPellets: 768,
  // 沉速百分比：100 为原始下沉速度，调低让粮沉得更慢。
  sinkSpeed: 45,
  // 鱼粮颗粒半径。0.008 单位约为 2 mm。
  pelletRadius: 0.008,
  // 上浮时长区间 [最短, 最长]。混合料四浮一沉，纯上浮粮全部漂浮。
  floatSeconds: {
    mixed: [40, 80],
    floating: [60, 120],
  },
  // 水面漂移速度（单位/秒）。漂浮粮先全速漂散开，到 fullFor 秒开始平滑减速，
  // settleFor 秒后只剩 settled 的缓慢游移——防止长时间漂浮的粮全被直线
  // 推到缸壁角落。下沉粮保留轻微漂移。
  // speedRange：每粒粮的漂速随机倍率区间。快粮漂到缸边、慢粮留在缸中，
  // 缸中央始终有粮，不会整批同时被推到四壁。
  drift: {
    floating: 0.024,
    settled: 0.004,
    fullFor: 40,
    settleFor: 90,
    sinking: 0.009,
    speedRange: [0.35, 1],
  },
  // 落底残饵保留时长（秒），超过后按残饵清理并释放容量。
  expireSeconds: 300,
  // 敲击缸壁的惊吓效果。半径必须明显小于缸的前后跨度（约 1.44 单位）：
  // 保证在一侧敲玻璃时，另一侧总有一些鱼不受惊、照常巡航。
  knock: {
    // 波纹能量：比触水（0.018）强，是清晰的拍击波。
    rippleEnergy: 0.032,
    // 受惊波及半径（单位）。0.95 时敲前壁只波及到缸深的前 2/3。
    radius: 0.95,
  },
})

const speciesIds = new Set([...fishSpecies, ...shrimpSpecies].map(({ id }) => id))

// 只在载入时校验。给出具体键名，避免错误到分配实例缓冲或计算漂移时才暴露。
export function validateGame(limits: typeof aquarium, food: typeof feed) {
  function check(ok: boolean, key: string, rule: string) {
    if (!ok) throw Error('配置错误 ' + key + ' ' + rule)
  }
  const positive = (n: number) => Number.isFinite(n) && n > 0
  const nonnegative = (n: number) => Number.isFinite(n) && n >= 0
  for (const key of ['maxLife', 'maxItems', 'maxPebbles', 'maxLayers', 'undoSteps'] as const) {
    check(Number.isSafeInteger(limits[key]) && limits[key] > 0, 'aquarium.' + key, '应为正整数')
  }
  for (const [id, count] of Object.entries(limits.initialLife)) {
    check(speciesIds.has(id), 'aquarium.initialLife.' + id, '未在生物目录注册')
    check(Number.isSafeInteger(count) && count >= 0, 'aquarium.initialLife.' + id, '应为非负整数')
  }
  check(
    Number.isSafeInteger(limits.initialPebbles) && limits.initialPebbles >= 0,
    'aquarium.initialPebbles',
    '应为非负整数',
  )
  check(Number.isSafeInteger(food.maxPellets) && food.maxPellets > 0, 'feed.maxPellets', '应为正整数')
  check(
    Number.isSafeInteger(food.portion) && food.portion >= 1 && food.portion <= food.maxPellets,
    'feed.portion',
    '应为 1 至 maxPellets 的整数',
  )
  check(nonnegative(food.sinkSpeed), 'feed.sinkSpeed', '应为非负数')
  for (const key of ['pelletRadius', 'expireSeconds'] as const)
    check(positive(food[key]), 'feed.' + key, '应为正数')
  for (const key of ['radius', 'rippleEnergy'] as const)
    check(positive(food.knock[key]), 'feed.knock.' + key, '应为正数')
  for (const key of ['floating', 'settled', 'sinking', 'fullFor'] as const)
    check(nonnegative(food.drift[key]), 'feed.drift.' + key, '应为非负数')
  check(
    positive(food.drift.settleFor) && food.drift.settleFor > food.drift.fullFor,
    'feed.drift.settleFor',
    '应大于 fullFor',
  )
  const range = (v: number[]) =>
    Array.isArray(v) && v.length === 2 && v.every(nonnegative) && v[0] <= v[1]
  check(range(food.drift.speedRange), 'feed.drift.speedRange', '应为从小到大的非负区间')
  for (const key of ['mixed', 'floating'] as const)
    check(range(food.floatSeconds[key]), 'feed.floatSeconds.' + key, '应为从小到大的非负区间')
}
validateGame(aquarium, feed)
