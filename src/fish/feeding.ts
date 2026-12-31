import { W, D, H } from '../water/optics.ts'
import { feed } from '../config/game.ts'
import { fishDefaults, type FishSpecies } from '../config/fish/index.ts'
import type { ShrimpSpecies } from '../config/shrimp/index.ts'
import { createTuning, defaults } from '../config/runtime.ts'
export { defaults } from '../config/runtime.ts'
import { touchesLips, mouth } from './fishMouth.ts'
import { readFishAttribute, writeFishAttribute } from './fishAttributes.ts'
import type { FishWithAttributes } from './fishAttributes.ts'
import type { Swimmer } from './swimming.ts'
import type { HabitatMap } from '../aquascape/habitat.ts'
export { mouth } from './fishMouth.ts'

// 一颗鱼粮的生命周期：floating（水面漂浮）→ sinking（下沉）→ resting（落底）
// → eaten（被吃掉）或 restingFor 超过 300 秒后被清理。
export interface Pellet {
  // 同一勺鱼粮可能逐粒入水，用同一个对象标记投喂批次。
  serving?: { fastChosen?: boolean; intercepts?: number }
  fastRate?: number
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
  // 虾抓牢后才获得独占权。余量按体积记录，松手后仍保留。
  heldBy?: Grazer | null
  remaining?: number
}

// 虾等底栖拾食者的最小状态。虾对象本身就是网格，直接暴露 position；
// 前进方向由运动层每帧刷新，饱食度走扩展属性包，与鱼的饱食度互不相干。
export interface Grazer extends FishWithAttributes {
  position: { x: number; y?: number; z: number }
  forwardX: number
  forwardZ: number
  // 嘴到身体中心的偏移，运动层按体型换算好写回。
  mouthOffset: number
  // 运动层给出的两只前螯夹点，使用与颗粒相同的世界坐标。
  grip?: { x: number; y: number; z: number }
  reach?: number
  landed?: boolean
  fleeing?: boolean
  wary?: boolean
  grazing?: number
  target: Pellet | null
  eatingFor: number
  eatFor: number
  digest: number
  bites?: number
  full: boolean
}

const { sin, cos, hypot, max, min } = Math
export const MIN_BITE_INTERVAL = 1
export const PELLET_RADIUS = feed.pelletRadius
export const SWALLOW_TIME = 0.1
// 与水下实例缓冲区共用上限，只限制同时存在的颗粒数。
export const MAX_PELLETS = feed.maxPellets
const EXPIRE = feed.expireSeconds
// 颗粒数量或漂浮/下沉/落底状态变化时递增。mealReport 只在变化后重建字符串。
let pelletsVersion = 0
// 落底后的停留时间独立计量。漂浮时间拉长后，鱼粮仍能在砂面保留完整的觅食窗口。
const expired = (pellet: Pellet) => (pellet.restingFor ?? 0) > EXPIRE
// 鱼的视野随体型变化。漂浮颗粒保留原有范围，沉降和落底颗粒放宽一点，
// 给鱼留出转向和俯身的时间。
export const FOOD_NOTICE_RANGE = Object.freeze({
  small: fishDefaults.small.noticeRange,
  large: fishDefaults.large.noticeRange,
})
const X_LIMIT = W - 0.03,
  Z_LIMIT = D - 0.03
const clamp = (v: number, low: number, high: number) => max(low, min(high, v))

// 逃跑、移除或放弃追逐都通过这里解除关联。余粮从松手处重新下沉。
export function releaseFood(g: Grazer) {
  const pellet = g.target
  if (pellet?.heldBy === g) {
    pellet.heldBy = null
    if (!pellet.eaten) {
      pellet.state = 'sinking'
      pellet.fastRate = undefined
      pellet.restingFor = 0
      pelletsVersion++
    }
  }
  g.target = null
  g.eatingFor = 0
}

function withinGrip(g: Grazer, pellet: Pellet, shrimp: ShrimpSpecies) {
  if (g.grip) {
    const { x, y, z } = g.grip
    return hypot(pellet.x - x, pellet.y - y, pellet.z - z) <= min(0.029, g.reach ?? 0.018)
  }
  // 仅兼容没有高度的二维拾食者。游戏里的三维模型必须等前螯真正到位。
  if (g.position.y != null || pellet.state !== 'resting') return false
  const x = g.position.x + g.forwardX * g.mouthOffset
  const z = g.position.z + g.forwardZ * g.mouthOffset
  return hypot(pellet.x - x, pellet.z - z) <= shrimp.grabDistance
}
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
// 以选定的水面落点为中心，颗粒沿不同方向散开。混合料四浮一沉。
export function ration(
  kind: 'mixed' | 'floating' | 'sinking',
  x: number,
  z: number,
  random: () => number = Math.random,
  count = defaults.portion,
): Pellet[] {
  const rotation = random() * Math.PI * 2
  const serving = count > 1 ? {} : undefined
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
      serving,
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
      heldBy: null,
      remaining: 1,
    }
  })
}
export function drift(pellet: Pellet, dt: number, habitat: HabitatMap, sinkSpeed = defaults.sinkSpeed) {
  if (pellet.heldBy) return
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
      ? (feed.drift.floating * (1 - taper * taper * (3 - 2 * taper)) + feed.drift.settled) * pellet.drift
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
    pellet.y = max(floor, pellet.y - (dt * (pellet.fastRate ?? pellet.rate) * sinkSpeed) / 100)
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
function notice(
  group: Swimmer[],
  pellets: Pellet[],
  habitat: HabitatMap,
  profiles: Record<string, FishSpecies>,
) {
  // 按距离分配视野内的目标，每颗只由一条鱼追逐。先发现的鱼不会被远处的鱼抢走目标。
  const claimed = new Set(group.map((fish) => fish.meal).filter(Boolean))
  const choices: { fish: Swimmer; pellet: Pellet; distance: number }[] = []
  for (const fish of group) {
    if (
      fish.meal ||
      fish.full ||
      (fish.digest > 0 && !fish.burstBites) ||
      fish.feedPause > 0 ||
      fish.wait > 0
    )
      continue
    const profile = profiles[fish.id]
    const lips = profile?.burst ? mouth(fish) : null
    const baseRange =
      profile?.noticeRange ?? (fish.small ? FOOD_NOTICE_RANGE.small : FOOD_NOTICE_RANGE.large)
    for (const pellet of pellets) {
      if (claimed.has(pellet) || pellet.eaten || pellet.heldBy) continue
      // 沉降中的颗粒会跨过鱼的高度差。给它更宽的垂直观察范围，鱼才有
      // 时间俯身追到砂面，漂浮颗粒仍保留原有的近距离发现范围。
      const range = pellet.state === 'floating' ? baseRange : baseRange + 0.4
      const dx = pellet.x - fish.x,
        dz = pellet.z - fish.z
      const distance = hypot(dx, dz, pellet.y - fish.y)
      if (distance > range) continue
      const forward = dx * cos(fish.yaw) + dz * sin(fish.yaw)
      // 视野不是一条窄射线。只排除鱼尾正后方的颗粒，转身后即可追食。
      if (distance > 0.26 && forward < -0.58 * distance) continue
      const lipGap = lips ? hypot(lips.x - pellet.x, lips.y - pellet.y, lips.z - pellet.z) : Infinity
      // 快沉粮入水初期不吸引远处的鱼。已经游到嘴边的鱼依然能抢先吃掉。
      if (pellet.fastRate && pellet.state === 'sinking' && pellet.age < 10) {
        const tip = lips ?? mouth(fish)
        if (hypot(tip.x - pellet.x, tip.y - pellet.y, tip.z - pellet.z) > 0.075) continue
      }
      if (visible(fish, pellet, habitat))
        choices.push({
          fish,
          pellet,
          distance: lips && lipGap < profile.burst.closeRange ? lipGap : distance,
        })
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
export function createFeeding(tuning = createTuning(), interceptRoll: () => number = Math.random) {
  const { settings, fish: profiles, shrimp } = tuning
  const grazers = new Set<Grazer>()
  // 每只虾每批只判定一次。批次所有颗粒消失后状态自动回收。
  const attempts = new WeakMap<object, WeakSet<Grazer>>()
  function intercept(g: Grazer, p: Pellet) {
    if ((p.serving?.intercepts ?? 0) >= shrimp.interceptLimit) return false
    const batch = p.serving ?? p
    let seen = attempts.get(batch)
    if (!seen) {
      seen = new WeakSet()
      attempts.set(batch, seen)
    }
    if (seen.has(g)) return false
    seen.add(g)
    if (interceptRoll() >= shrimp.interceptChance) return false
    if (p.serving) p.serving.intercepts = (p.serving.intercepts ?? 0) + 1
    return true
  }
  let shrimpScan = 0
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
    if (!pellets.length) scan = shrimpScan = 0
    pellets.push(...batch)
    dropped += batch.length
    pelletsVersion++
    emptyFor = 0
    return true
  }
  function clear(group: Swimmer[]) {
    for (const g of grazers) releaseFood(g)
    grazers.clear()
    pelletsVersion++
    pellets.length = 0
    dropped = eaten = emptyFor = scan = shrimpScan = 0
    for (const fish of group) {
      fish.meal = null
      fish.swallow = 0
      fish.biteProgress = undefined
      fish.swallowFrom = null
      fish.burstBites = fish.burstTime = 0
      fish.holdStation = false
    }
  }
  function update(group: Swimmer[], dt: number, habitat: HabitatMap, shrimpGroup?: Grazer[]) {
    if (dt <= 0) return
    // 最后一颗消失后短暂保留本轮结果。期间追加投喂仍计入同一轮。
    if (dropped && !pellets.length) {
      emptyFor += dt
      if (emptyFor >= 3) dropped = eaten = 0
    }
    scan -= dt
    for (const pellet of pellets) {
      // 投喂器逐粒入水，整批共享一次机会。没有虾、虾已饱或只有一粒时保持原沉速。
      if (
        pellet.age === 0 &&
        pellet.state === 'sinking' &&
        pellet.serving &&
        !pellet.serving.fastChosen &&
        settings.sinkSpeed > 0 &&
        shrimp.interceptChance > 0 &&
        shrimp.interceptSinkRate > pellet.rate &&
        shrimpGroup?.some(
          (g) =>
            !g.full &&
            !g.fleeing &&
            !g.wary &&
            !g.target &&
            g.digest <= 0 &&
            hypot(g.position.x - pellet.x, g.position.z - pellet.z) <= shrimp.interceptRange,
        )
      ) {
        pellet.serving.fastChosen = true
        pellet.fastRate = shrimp.interceptSinkRate
      }
      drift(pellet, dt, habitat, settings.sinkSpeed)
    }
    for (const fish of group) {
      const profile = profiles[fish.id]
      const burst = profile?.burst
      const satiety = writeFishAttribute(
        fish,
        'satiety',
        max(0, readFishAttribute(fish, 'satiety', 0) - (dt * (profile?.decay ?? settings.decay)) / 60),
      )
      if (satiety >= 100) {
        fish.full = true
        fish.meal = null
      }
      // 饱食后需消耗一部分再觅食，避免刚降到 99.99% 就追下一颗。
      if (fish.satiety <= 80) fish.full = false
      fish.swallow = max(0, (fish.swallow ?? 0) - dt)
      if (fish.biteProgress != null) {
        const duration = min(0.2, max(SWALLOW_TIME, profile?.burst?.biteSeconds ?? 0.2))
        fish.biteProgress += dt / duration
        if (fish.biteProgress >= 1) fish.biteProgress = undefined
      }
      if (!fish.swallow) fish.swallowFrom = null
      fish.biteLock = max(0, (fish.biteLock ?? 0) - dt)
      if (fish.burstBites) {
        fish.burstTime -= dt
        if (fish.burstTime <= 0) fish.burstBites = 0
      }
      fish.digest = max(fish.biteLock, (fish.digest ?? 0) - dt)
      fish.feedPause = max(0, (fish.feedPause ?? 0) - dt)
      if (fish.digest <= 0 || fish.full || fish.panicFor > 0) fish.holdStation = false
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
        pellet.heldBy ||
        fish.chase > chaseLimit ||
        hypot(pellet.x - fish.x, pellet.z - fish.z, pellet.y - fish.y) >
          max(1.14, (profile?.noticeRange ?? 0) + (pellet.state === 'floating' ? 0 : 0.4)) ||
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
          readFishAttribute(fish, 'satiety', 0) +
            (profile?.satietyGain ?? (fish.small ? settings.smallGain : settings.largeGain)),
        )
        fish.swallow = SWALLOW_TIME
        if (fish.id === 'koi') fish.biteProgress = 0
        // 保留颗粒最后的位置用于吞入口腔的动画，已吃掉的颗粒不再参与漂移或追逐。
        fish.swallowFrom = pellet
        if (burst && !fish.full && (fish.burstBites ?? 0) + 1 < burst.bitesPerBurst) {
          fish.burstBites = (fish.burstBites ?? 0) + 1
          fish.burstTime = burst.resetSeconds
          fish.biteLock = fish.digest = max(SWALLOW_TIME, burst.biteSeconds)
          fish.feedPause = 0
          scan = 0
          fish.course = fish.yaw
          fish.level = fish.y
          fish.nextChoice = max(fish.nextChoice, fish.biteLock + 0.15)
          continue
        }
        fish.burstBites = fish.burstTime = 0
        fish.biteLock = MIN_BITE_INTERVAL
        fish.digest = max(
          MIN_BITE_INTERVAL,
          (profile?.digest ?? settings.digest) * (1 + (4 / 9) * Math.abs(sin(fish.seed * 2))),
        )
        fish.feedPause = fish.digest
        // 这一组吃完后，附近还有粮就原地换气，避免转整圈再找同一堆粮。
        if (
          burst &&
          !fish.full &&
          pellets.some(
            (p) =>
              !p.eaten &&
              !p.heldBy &&
              hypot(p.x - pellet.x, p.y - pellet.y, p.z - pellet.z) < burst.closeRange,
          )
        ) {
          fish.course = fish.yaw
          fish.level = fish.y
          fish.nextChoice = fish.digest + 0.2
          fish.holdStation = true
          continue
        }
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
      notice(group, pellets, habitat, profiles)
      scan = 0.12
    }
  }
  // 先检查已经锁定的粮，再低频分配新目标。每个子步在虾更新夹点后调用。
  function graze(states: Grazer[], dt: number, habitat?: Pick<HabitatMap, 'algaeAt'>) {
    if (dt <= 0) return
    for (const g of grazers) {
      if (!g.target || !states.includes(g)) {
        releaseFood(g)
        grazers.delete(g)
      }
    }
    if (!states.length) return
    shrimpScan -= dt
    for (const g of states) {
      const before = readFishAttribute(g, 'satiety', 0)
      const { x, y, z } = g.position
      const algae = clamp(habitat?.algaeAt?.(x, y ?? 0, z) ?? 1, 0, 1)
      // 藻膜提供基础口粮。低于下限时（如手动清空）也要实际刮食才能逐渐恢复。
      const reserve = min(before, shrimp.algaeReserve * algae)
      const afterDecay = max(reserve, before - (dt * shrimp.decay) / 60)
      const gain =
        !g.target && !g.fleeing && g.landed
          ? ((g.grazing ?? 0) * algae * shrimp.algaeGainPerMinute * dt) / 60
          : 0
      const satiety = writeFishAttribute(
        g,
        'satiety',
        afterDecay + min(gain, max(0, shrimp.algaeSatietyCap * algae - afterDecay)),
      )
      // 满食标记看衰减前的值：刚好吃到 100% 的那一帧也算饱。
      if (before >= 100 || satiety >= 100) g.full = true
      if (g.full && satiety <= 80) g.full = false
      g.digest = max(0, g.digest - dt)
      const pellet = g.target
      if (!pellet) continue
      grazers.add(g)
      if (
        g.fleeing ||
        g.full ||
        pellet.eaten ||
        expired(pellet) ||
        pellet.state === 'floating' ||
        (pellet.heldBy && pellet.heldBy !== g)
      ) {
        releaseFood(g)
        continue
      }
      if (!pellet.heldBy) {
        if (!withinGrip(g, pellet, shrimp)) continue
        pellet.heldBy = g
        pellet.restingFor = 0
        pelletsVersion++
      }
      if (g.grip) {
        pellet.x = g.grip.x
        pellet.y = g.grip.y
        pellet.z = g.grip.z
      }
      // 半空中只抱持，落稳后才消耗。剩余体积归颗粒所有，换虾也不会重置。
      if (!(g.landed ?? pellet.state === 'resting')) continue
      g.eatingFor += dt
      pellet.remaining = max(0, (pellet.remaining ?? 1) - dt / max(0.001, g.eatFor))
      if (pellet.remaining > 1e-8) continue
      pellet.remaining = 0
      pellet.eaten = true
      eaten++
      g.bites = (g.bites ?? 0) + 1
      const fed = min(100, satiety + shrimp.satietyGain)
      writeFishAttribute(g, 'satiety', fed)
      if (fed >= 100) g.full = true
      g.digest = shrimp.digestSeconds * (0.8 + 0.4 * Math.random())
      releaseFood(g)
      // 本帧已经执行过 update 的压缩，直接移除以免统计和画面多留一帧。
      const index = pellets.indexOf(pellet)
      if (index >= 0) pellets.splice(index, 1)
      pelletsVersion++
    }
    // 锁定新目标走低频扫描：虾移动慢，不需要每个子步都全表搜。
    if (shrimpScan > 0 || !pellets.length) return
    shrimpScan = 0.25
    const claimed = new Set(states.map((g) => g.target).filter(Boolean))
    const choices: { g: Grazer; pellet: Pellet; distance: number }[] = []
    for (const g of states) {
      if (g.target || g.full || g.fleeing || g.wary || g.digest > 0) continue
      const y = g.position.y ?? g.grip?.y
      for (const pellet of pellets) {
        if (
          pellet.eaten ||
          expired(pellet) ||
          pellet.heldBy ||
          pellet.state === 'floating' ||
          claimed.has(pellet)
        )
          continue
        if (y == null && pellet.state !== 'resting') continue
        // 未抽中或已经尝试过的批次，后续扫描不再加入排序。
        if (
          pellet.state === 'sinking' &&
          ((pellet.serving?.intercepts ?? 0) >= shrimp.interceptLimit ||
            attempts.get(pellet.serving ?? pellet)?.has(g))
        )
          continue
        const distance = hypot(
          pellet.x - g.position.x,
          pellet.y - (y ?? pellet.y),
          pellet.z - g.position.z,
        )
        if (distance <= (pellet.state === 'sinking' ? shrimp.interceptRange : shrimp.noticeRange))
          choices.push({ g, pellet, distance })
      }
    }
    // 先按距离分完落底粮，剩下的虾才可能游起。真正夹住前，鱼仍可先到先吃。
    choices.sort(
      (a, b) =>
        Number(a.pellet.state !== 'resting') - Number(b.pellet.state !== 'resting') ||
        a.distance - b.distance,
    )
    for (const { g, pellet } of choices) {
      if (g.target || claimed.has(pellet)) continue
      if (pellet.state === 'sinking' && !intercept(g, pellet)) continue
      claimed.add(pellet)
      grazers.add(g)
      g.target = pellet
      const [lo, hi] = shrimp.eatSeconds
      g.eatFor = lo + (hi - lo) * Math.random()
      g.eatingFor = 0
    }
  }
  let reportCache = ''
  let reportCacheVersion = -1
  function report() {
    if (!dropped) return ''
    if (reportCacheVersion === pelletsVersion) return reportCache
    reportCacheVersion = pelletsVersion
    let floating = 0,
      resting = 0,
      held = 0
    for (const pellet of pellets) {
      if (pellet.heldBy) held++
      else if (pellet.state === 'floating') floating++
      else if (pellet.state === 'resting') resting++
    }
    const sinking = pellets.length - floating - resting - held
    const expiredCount = dropped - eaten - pellets.length
    const heldText = held ? `　虾抱住 ${held}` : ''
    const counts = `已投 ${dropped}　漂浮 ${floating}　下沉 ${sinking}　落底 ${resting}${heldText}　已吃 ${eaten}`
    reportCache = expiredCount ? counts + '　清理 ' + expiredCount : counts
    return reportCache
  }
  return {
    tuning,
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
