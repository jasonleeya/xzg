import { W, D, H } from '../water/optics.ts'
import { feed } from '../config.ts'
import { touchesLips } from './fishMouth.ts'
import { readFishAttribute, writeFishAttribute } from './fishAttributes.ts'
import type { FishWithAttributes } from './fishAttributes.ts'
import type { Swimmer } from './swimming.ts'
import type { HabitatMap } from '../aquascape/habitat.ts'
export { mouth } from './fishMouth.ts'

// 一颗鱼粮的生命周期：floating（水面漂浮）→ sinking（下沉）→ resting（落底）
// → eaten（被吃掉）或 restingFor 超过 300 秒后被清理。
export interface Pellet {
  x: number
  y: number
  z: number
  // 个体沉速（100 为原始速度），配合全缸 sinkSpeed 设置使用。
  rate: number
  // 个体漂速倍率：漂浮散开速度在 speedRange 内随机，快粮漂到缸边、
  // 慢粮留在缸中，缸中央始终有粮。
  drift: number
  // 漂移方向角；下沉时随年龄缓慢旋转。
  phase: number
  // 漂浮持续秒数，归零后开始下沉。
  floatFor: number
  age: number
  restingFor: number
  state: 'floating' | 'sinking' | 'resting'
  eaten: boolean
}

// 虾等底栖拾食者的最小状态。虾对象本身就是网格，直接暴露 position；
// 前进方向由运动层每帧刷新，饱食度走扩展属性包，与鱼的饱食度互不相干。
export interface Grazer extends FishWithAttributes {
  position: { x: number; z: number }
  forwardX: number
  forwardZ: number
  // 嘴到身体中心的偏移，运动层按体型换算好写回。
  mouthOffset: number
  target: Pellet | null
  eatingFor: number
  eatFor: number
  digest: number
  bites?: number
  full: boolean
}

const { sin, cos, hypot, max, min } = Math
// 饱食度按游戏时间计，运行时可调副本的默认值来自 config.ts（debug 面板重置用）。
export const defaults = Object.freeze({
  portion: feed.portion,
  smallGain: feed.smallGain,
  largeGain: feed.largeGain,
  decay: feed.decay,
  digest: feed.digest,
  sinkSpeed: feed.sinkSpeed,
})
export const MIN_BITE_INTERVAL = 1
export const PELLET_RADIUS = feed.pelletRadius
export const SWALLOW_TIME = 0.1
// 与水下实例缓冲区共用上限，只限制同时存在的颗粒数。
export const MAX_PELLETS = 768
const EXPIRE = feed.expireSeconds
// 颗粒数量或漂浮/下沉/落底状态变化时递增。mealReport 只在变化后重建字符串。
let pelletsVersion = 0
// 落底后的停留时间独立计量。漂浮时间拉长后，鱼粮仍能在砂面保留完整的觅食窗口。
const expired = (pellet: Pellet) => (pellet.restingFor ?? 0) > EXPIRE
// 鱼的视野随体型变化。漂浮颗粒保留原有范围，沉降和落底颗粒放宽一点，
// 给鱼留出转向和俯身的时间。
export const FOOD_NOTICE_RANGE = Object.freeze({ small: 0.76, large: 1.04 })
const X_LIMIT = W - 0.03,
  Z_LIMIT = D - 0.03
const clamp = (v: number, low: number, high: number) => max(low, min(high, v))
export function setSatiety(fish: Swimmer, value: number) {
  const satiety = writeFishAttribute(fish, 'satiety', clamp(value, 0, 100))
  fish.full = satiety >= 100
  if (fish.full) {
    fish.meal = null
  }
}
// 调试时可跳过额外的等待，保留每条鱼从上次吞食起的一秒下限。
export function clearCooldown(fish: Swimmer) {
  fish.digest = fish.biteLock ?? 0
  fish.feedPause = fish.digest
  fish.wait = 0
}
// 以选定的水面落点为中心，五粒沿不同方向散开。混合料四浮一沉。
export function ration(
  kind: 'mixed' | 'floating' | 'sinking',
  x: number,
  z: number,
  random: () => number = Math.random,
  count = defaults.portion,
): Pellet[] {
  const rotation = random() * Math.PI * 2
  return Array.from({ length: count }, (_, i) => {
    const floats = kind === 'floating' || (kind === 'mixed' && i % 5 !== 0)
    const angle = rotation + (i * Math.PI * 2) / count
    const r = 0.033 + 0.032 * random()
    // 上浮时长在配置区间内随机取值；不漂浮的颗粒区间为 0，入水即开始下沉。
    const [floatLo, floatHi] = floats
      ? feed.floatSeconds[kind === 'floating' ? 'floating' : 'mixed']
      : [0, 0]
    const [driftLo, driftHi] = feed.drift.speedRange
    return {
      x: clamp(x + r * cos(angle), -X_LIMIT, X_LIMIT),
      z: clamp(z + r * sin(angle), -Z_LIMIT, Z_LIMIT),
      y: H - 0.012,
      rate: 0.062 + 0.056 * random(),
      drift: driftLo + (driftHi - driftLo) * random(),
      phase: angle,
      floatFor: floatLo + random() * (floatHi - floatLo),
      age: 0,
      restingFor: 0,
      state: floats ? ('floating' as const) : ('sinking' as const),
      eaten: false,
    }
  })
}
export function drift(pellet: Pellet, dt: number, habitat: HabitatMap, sinkSpeed = defaults.sinkSpeed) {
  const previousState = pellet.state
  pellet.age += dt
  const afloat = pellet.age < pellet.floatFor
  const wasResting = pellet.state === 'resting'
  if (pellet.state !== 'resting') {
    // 浮在水面的颗粒沿各自方向持续缓慢漂开。漂速带个体倍率（speedRange）：
    // 快粮漂到缸边，慢粮留在缸中，不会整批同时推到四壁。
    // 上浮时间拉长后漂速还随浮龄衰减（节奏来自 config.drift），只留缓慢游移。
    // 下沉颗粒继续保留原本更轻、带摆动的水平偏移。
    const taper = afloat
      ? min(1, max(0, (pellet.age - feed.drift.fullFor) / (feed.drift.settleFor - feed.drift.fullFor)))
      : 0
    const drift = afloat
      ? (feed.drift.floating * (1 - taper * taper * (3 - 2 * taper)) + feed.drift.settled) *
        pellet.drift
      : feed.drift.sinking
    const heading = afloat ? pellet.phase : pellet.phase + 0.6 * pellet.age
    const headingZ = afloat ? heading : pellet.phase + 0.44 * pellet.age
    pellet.x = clamp(pellet.x + dt * drift * cos(heading), -X_LIMIT, X_LIMIT)
    pellet.z = clamp(pellet.z + dt * drift * sin(headingZ), -Z_LIMIT, Z_LIMIT)
  }
  const floor = min(H - 0.012, (habitat.surface ?? habitat.floor)(pellet.x, pellet.z) + 0.012)
  if (afloat) {
    pellet.y = H - 0.012 + 0.0033 * sin(pellet.phase + 3 * pellet.age)
    pellet.state = 'floating'
    pellet.restingFor = 0
  } else {
    // 100% 为原始沉速，保留不同颗粒之间的差异，调试时可直接作用于缸内余粮。
    pellet.y = max(floor, pellet.y - (dt * pellet.rate * sinkSpeed) / 100)
    pellet.state = pellet.y <= floor ? 'resting' : 'sinking'
    // 一个很大的时间步可能同时跨过下沉和落底，只有在本步开始前已经
    // 落稳时才累计停留时间，避免刚碰到底床就被整步时间误判为残饵。
    pellet.restingFor = pellet.state === 'resting' ? (wasResting ? (pellet.restingFor ?? 0) + dt : 0) : 0
  }
  if (pellet.state !== previousState) pelletsVersion++
}
function visible(fish: Swimmer, pellet: Pellet, habitat: HabitatMap) {
  const surface = habitat.surface ?? habitat.floor
  for (let i = 1; i < 8; i++) {
    const k = i / 8
    if (
      surface(fish.x + k * (pellet.x - fish.x), fish.z + k * (pellet.z - fish.z)) >
      fish.y + k * (pellet.y - fish.y)
    ) {
      // 落在石面上的颗粒从侧面会被硬景遮挡，但鱼在上方时应能看到
      // 石面并俯身靠近。这样不会让鱼从石头内部穿过去，只放宽发现条件。
      if (pellet.state !== 'resting' || fish.y <= pellet.y + 0.08) return false
    }
  }
  return true
}
// 视野内的一条候选：哪条鱼（fish）看中了哪颗粮（pellet），按距离排序分配。
function notice(group: Swimmer[], pellets: Pellet[], habitat: HabitatMap) {
  // 按距离分配视野内的目标，每颗只由一条鱼追逐。先发现的鱼不会被远处的鱼抢走目标。
  const claimed = new Set(group.map((fish) => fish.meal).filter(Boolean))
  const choices: { fish: Swimmer; pellet: Pellet; distance: number }[] = []
  for (const fish of group) {
    if (fish.meal || fish.full || fish.digest > 0 || fish.feedPause > 0 || fish.wait > 0) continue
    for (const pellet of pellets) {
      if (claimed.has(pellet) || pellet.eaten) continue
      // 沉降中的颗粒会跨过鱼的高度差。给它更宽的垂直观察范围，鱼才有
      // 时间俯身追到砂面，漂浮颗粒仍保留原有的近距离发现范围。
      const baseRange = fish.small ? FOOD_NOTICE_RANGE.small : FOOD_NOTICE_RANGE.large
      const range = pellet.state === 'floating' ? baseRange : baseRange + 0.4
      const dx = pellet.x - fish.x,
        dz = pellet.z - fish.z
      const distance = hypot(dx, dz, pellet.y - fish.y)
      if (distance > range) continue
      const forward = dx * cos(fish.yaw) + dz * sin(fish.yaw)
      // 视野不是一条窄射线。只排除鱼尾正后方的颗粒，转身后即可追食。
      if (distance > 0.26 && forward < -0.58 * distance) continue
      if (visible(fish, pellet, habitat)) choices.push({ fish, pellet, distance })
    }
  }
  choices.sort((a, b) => a.distance - b.distance)
  for (const { fish, pellet } of choices) {
    if (fish.meal || claimed.has(pellet)) continue
    fish.meal = pellet
    // 看到就开始追，最后的吞咽仍由鱼唇接触判定。
    fish.reaction = 0
    fish.chase = 0
    claimed.add(pellet)
  }
}
export function createFeeding() {
  const settings = { ...defaults }
  let pellets: Pellet[] = [],
    dropped = 0,
    emptyFor = 0,
    scan = 0,
    eaten = 0
  function canAdd(count: number) {
    return count > 0 && pellets.length + count <= MAX_PELLETS
  }
  function add(batch: Pellet[]) {
    if (!canAdd(batch.length)) return false
    if (!pellets.length) scan = 0
    pellets.push(...batch)
    dropped += batch.length
    pelletsVersion++
    emptyFor = 0
    return true
  }
  function clear(group: Swimmer[]) {
    pelletsVersion++
    pellets.length = 0
    dropped = eaten = emptyFor = scan = 0
    for (const fish of group) {
      fish.meal = null
      fish.swallow = 0
      fish.swallowFrom = null
    }
  }
  function update(group: Swimmer[], dt: number, habitat: HabitatMap) {
    if (dt <= 0) return
    // 最后一颗消失后短暂保留本轮结果。期间追加投喂仍计入同一轮。
    if (dropped && !pellets.length) {
      emptyFor += dt
      if (emptyFor >= 3) dropped = eaten = 0
    }
    scan -= dt
    for (const pellet of pellets) drift(pellet, dt, habitat, settings.sinkSpeed)
    for (const fish of group) {
      const satiety = writeFishAttribute(
        fish,
        'satiety',
        max(0, readFishAttribute(fish, 'satiety', 0) - (dt * settings.decay) / 60),
      )
      if (satiety >= 100) {
        fish.full = true
        fish.meal = null
      }
      // 饱食后需消耗一部分再觅食，避免刚降到 99.99% 就追下一颗。
      if (fish.satiety <= 80) fish.full = false
      fish.swallow = max(0, (fish.swallow ?? 0) - dt)
      if (!fish.swallow) fish.swallowFrom = null
      fish.biteLock = max(0, (fish.biteLock ?? 0) - dt)
      fish.digest = max(fish.biteLock, (fish.digest ?? 0) - dt)
      fish.feedPause = max(0, (fish.feedPause ?? 0) - dt)
      fish.wait = max(0, (fish.wait ?? 0) - dt)
      if (fish.feedPause > 0 && fish.meal) {
        fish.meal = null
      }
      const pellet = fish.meal
      if (!pellet) continue
      fish.reaction -= dt
      fish.chase += dt
      const chaseLimit = pellet.state === 'resting' ? 20 : 10
      const nearRestingTarget =
        pellet.state === 'resting' &&
        hypot(pellet.x - fish.x, pellet.z - fish.z) < 0.5 + 0.35 * fish.size
      if (
        expired(pellet) ||
        pellet.eaten ||
        fish.chase > chaseLimit ||
        hypot(pellet.x - fish.x, pellet.z - fish.z, pellet.y - fish.y) > 1.14 ||
        (!nearRestingTarget && !visible(fish, pellet, habitat))
      ) {
        fish.meal = null
        fish.wait = 1.4
        continue
      }
      if (fish.reaction > 0 || fish.digest > 0 || fish.full) continue
      // 已被虾或其他个体吃掉的颗粒不再入口，避免同粒重复计数。
      if (!pellet.eaten && touchesLips(fish, pellet, PELLET_RADIUS)) {
        pellet.eaten = true
        eaten++
        fish.meal = null
        fish.bites = (fish.bites ?? 0) + 1
        setSatiety(
          fish,
          readFishAttribute(fish, 'satiety', 0) + (fish.small ? settings.smallGain : settings.largeGain),
        )
        fish.swallow = SWALLOW_TIME
        // 保留颗粒最后的位置用于吞入口腔的动画，已吃掉的颗粒不再参与漂移或追逐。
        fish.swallowFrom = pellet
        fish.biteLock = MIN_BITE_INTERVAL
        fish.digest = max(
          MIN_BITE_INTERVAL,
          settings.digest * (1 + (4 / 9) * Math.abs(sin(fish.seed * 2))),
        )
        fish.feedPause = fish.digest
        // 吞咽后滑开，在下一次饥饿前不再锁定饲料。
        fish.course = fish.yaw + (cos(fish.seed) > 0 ? 0.94 : -0.94)
        fish.level = fish.home
        fish.nextChoice = 1.75
        fish.dash = 0.75
      }
    }
    // 原地压缩：吃掉和过期的颗粒前移覆盖，避免每个模拟子步都分配新数组。
    let kept = 0
    for (let i = 0; i < pellets.length; i++) {
      const leftover = pellets[i]
      if (!leftover.eaten && !expired(leftover)) pellets[kept++] = leftover
    }
    if (kept !== pellets.length) {
      pellets.length = kept
      pelletsVersion++
    }
    if (pellets.length && scan <= 0) {
      notice(group, pellets, habitat)
      scan = 0.12
    }
  }
  // 虾的进食经济：饱食度衰减、锁定沉底残饵、停在食物前啃食计时。
  // 位置与朝向由虾的运动层维护，这里只做数值与颗粒的增删。
  // 啃食时粮留在原地——像虾抱住食物逐口吃；鱼仍可能半路抢走。
  let shrimpScan = 0
  function graze(states: Grazer[], dt: number) {
    if (dt <= 0 || !states.length) return
    shrimpScan -= dt
    for (const g of states) {
      const before = readFishAttribute(g, 'satiety', 0)
      const satiety = writeFishAttribute(
        g,
        'satiety',
        max(0, before - (dt * feed.shrimp.decay) / 60),
      )
      // 满食标记看衰减前的值：刚好吃到 100% 的那一帧也算饱。
      if (before >= 100 || satiety >= 100) g.full = true
      if (g.full && satiety <= 80) g.full = false
      g.digest = max(0, g.digest - dt)
      const pellet = g.target
      if (pellet) {
        if (pellet.eaten || expired(pellet) || pellet.state !== 'resting') {
          g.target = null
          g.eatingFor = 0
        } else {
          const mouthX = g.position.x + g.forwardX * g.mouthOffset
          const mouthZ = g.position.z + g.forwardZ * g.mouthOffset
          if (hypot(pellet.x - mouthX, pellet.z - mouthZ) <= feed.shrimp.grabDistance) {
            // 到口：停在食物前开始累计啃食时间，时长到即整粒吃完。
            g.eatingFor += dt
            if (g.eatingFor >= g.eatFor) {
              pellet.eaten = true
              eaten++
              g.bites = (g.bites ?? 0) + 1
              const fed = min(100, satiety + feed.shrimp.gain)
              writeFishAttribute(g, 'satiety', fed)
              if (fed >= 100) g.full = true
              g.digest = feed.shrimp.digestSeconds * (0.8 + 0.4 * Math.random())
              g.target = null
              g.eatingFor = 0
            }
          } else g.eatingFor = 0
        }
      }
    }
    // 锁定新目标走低频扫描：虾移动慢，不需要每个子步都全表搜。
    if (shrimpScan > 0) return
    shrimpScan = 0.25
    for (const g of states) {
      if (g.target || g.full || g.digest > 0) continue
      let best: Pellet | null = null
      let bestDistance: number = feed.shrimp.noticeRange
      for (const pellet of pellets) {
        if (pellet.eaten || pellet.state !== 'resting') continue
        const distance = hypot(pellet.x - g.position.x, pellet.z - g.position.z)
        if (distance < bestDistance) {
          bestDistance = distance
          best = pellet
        }
      }
      if (best) {
        g.target = best
        const [lo, hi] = feed.shrimp.eatSeconds
        g.eatFor = lo + (hi - lo) * Math.random()
        g.eatingFor = 0
      }
    }
  }
  let reportCache = ''
  let reportCacheVersion = -1
  function report() {
    if (!dropped) return ''
    if (reportCacheVersion === pelletsVersion) return reportCache
    reportCacheVersion = pelletsVersion
    let floating = 0,
      resting = 0
    for (const pellet of pellets) {
      if (pellet.state === 'floating') floating++
      if (pellet.state === 'resting') resting++
    }
    const sinking = pellets.length - floating - resting
    const expiredCount = dropped - eaten - pellets.length
    const counts = `已投 ${dropped}　漂浮 ${floating}　下沉 ${sinking}　落底 ${resting}　已吃 ${eaten}`
    reportCache = expiredCount ? counts + '　清理 ' + expiredCount : counts
    return reportCache
  }
  return {
    settings,
    ...(import.meta.env?.PROD ? {} : { clear }),
    add,
    canAdd,
    update,
    graze,
    report,
    get pellets() {
      return pellets
    },
    get eaten() {
      return eaten
    },
  }
}
export type Feeding = ReturnType<typeof createFeeding>
