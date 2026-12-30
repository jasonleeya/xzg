import { W, D, H } from '../water/optics.js'
import { touchesLips } from './fishMouth.js'
import { readFishAttribute, writeFishAttribute } from './fishAttributes.js'
export { mouth } from './fishMouth.js'
const { sin, cos, hypot, max, min } = Math
// 饱食度按游戏时间计，参数只用于玩法调试。
export const defaults = Object.freeze({
  portion: 5,
  smallGain: 35,
  largeGain: 16,
  decay: 5,
  digest: 1,
  sinkSpeed: 45,
})
export const MIN_BITE_INTERVAL = 1
export const PELLET_RADIUS = 0.0118
export const SWALLOW_TIME = 0.1
// 与水下实例缓冲区共用上限，只限制同时存在的颗粒数。
export const MAX_PELLETS = 768
const EXPIRE = 300
// 落底后的停留时间独立计量。漂浮时间拉长后，鱼粮仍能在砂面保留完整的觅食窗口。
const expired = (p) => (p.restingFor ?? 0) > EXPIRE
// 鱼的视野随体型变化。漂浮颗粒保留原有范围，沉降和落底颗粒放宽一点，
// 给鱼留出转向和俯身的时间。
export const FOOD_NOTICE_RANGE = Object.freeze({ small: 0.76, large: 1.04 })
const X_LIMIT = W - 0.03,
  Z_LIMIT = D - 0.03
const clamp = (v, low, high) => max(low, min(high, v))
export function setSatiety(f, value) {
  const satiety = writeFishAttribute(f, 'satiety', clamp(value, 0, 100))
  f.full = satiety >= 100
  if (f.full) {
    f.meal = null
  }
}
// 调试时可跳过额外的等待，保留每条鱼从上次吞食起的一秒下限。
export function clearCooldown(f) {
  f.digest = f.biteLock ?? 0
  f.feedPause = f.digest
  f.wait = 0
}
// 以选定的水面落点为中心，五粒沿不同方向散开。混合料四浮一沉。
export function ration(kind, x, z, random = Math.random, count = defaults.portion) {
  const rotation = random() * Math.PI * 2
  return Array.from({ length: count }, (_, i) => {
    const floats = kind === 'floating' || (kind === 'mixed' && i % 5 !== 0)
    const angle = rotation + (i * Math.PI * 2) / count
    const r = 0.033 + 0.032 * random()
    return {
      x: clamp(x + r * cos(angle), -X_LIMIT, X_LIMIT),
      z: clamp(z + r * sin(angle), -Z_LIMIT, Z_LIMIT),
      y: H - 0.012,
      rate: 0.062 + 0.056 * random(),
      phase: angle,
      // 混合料先漂浮 25–45 秒，纯漂浮料 40–70 秒，水面进食占主要比例。
      floatFor: floats ? (kind === 'floating' ? 40 : 25) + random() * 30 : 0,
      age: 0,
      restingFor: 0,
      state: floats ? 'floating' : 'sinking',
      eaten: false,
    }
  })
}
export function drift(p, dt, habitat, sinkSpeed = defaults.sinkSpeed) {
  p.age += dt
  const afloat = p.age < p.floatFor
  const wasResting = p.state === 'resting'
  if (p.state !== 'resting') {
    // 浮在水面的颗粒沿各自方向持续缓慢漂开，避免反复折返后仍聚在投喂点。
    // 下沉颗粒继续保留原本更轻、带摆动的水平偏移。
    const drift = afloat ? 0.024 : 0.009
    const heading = afloat ? p.phase : p.phase + 0.6 * p.age
    const headingZ = afloat ? heading : p.phase + 0.44 * p.age
    p.x = clamp(p.x + dt * drift * cos(heading), -X_LIMIT, X_LIMIT)
    p.z = clamp(p.z + dt * drift * sin(headingZ), -Z_LIMIT, Z_LIMIT)
  }
  const floor = min(H - 0.012, (habitat.surface ?? habitat.floor)(p.x, p.z) + 0.012)
  if (afloat) {
    p.y = H - 0.012 + 0.0033 * sin(p.phase + 3 * p.age)
    p.state = 'floating'
    p.restingFor = 0
  } else {
    // 100% 为原始沉速，保留不同颗粒之间的差异，调试时可直接作用于缸内余粮。
    p.y = max(floor, p.y - (dt * p.rate * sinkSpeed) / 100)
    p.state = p.y <= floor ? 'resting' : 'sinking'
    // 一个很大的时间步可能同时跨过下沉和落底，只有在本步开始前已经
    // 落稳时才累计停留时间，避免刚碰到底床就被整步时间误判为残饵。
    p.restingFor = p.state === 'resting' ? (wasResting ? (p.restingFor ?? 0) + dt : 0) : 0
  }
}
function visible(f, p, habitat) {
  const surface = habitat.surface ?? habitat.floor
  for (let i = 1; i < 8; i++) {
    const k = i / 8
    if (surface(f.x + k * (p.x - f.x), f.z + k * (p.z - f.z)) > f.y + k * (p.y - f.y)) {
      // 落在石面上的颗粒从侧面会被硬景遮挡，但鱼在上方时应能看到
      // 石面并俯身靠近。这样不会让鱼从石头内部穿过去，只放宽发现条件。
      if (p.state !== 'resting' || f.y <= p.y + 0.08) return false
    }
  }
  return true
}
function notice(group, pellets, habitat) {
  // 按距离分配视野内的目标，每颗只由一条鱼追逐。先发现的鱼不会被远处的鱼抢走目标。
  const claimed = new Set(group.map((f) => f.meal).filter(Boolean))
  const choices = []
  for (const f of group) {
    if (f.meal || f.full || f.digest > 0 || f.feedPause > 0 || f.wait > 0) continue
    for (const p of pellets) {
      if (claimed.has(p) || p.eaten) continue
      // 沉降中的颗粒会跨过鱼的高度差。给它更宽的垂直观察范围，鱼才有
      // 时间俯身追到砂面，漂浮颗粒仍保留原有的近距离发现范围。
      const baseRange = f.small ? FOOD_NOTICE_RANGE.small : FOOD_NOTICE_RANGE.large
      const range = p.state === 'floating' ? baseRange : baseRange + 0.4
      const dx = p.x - f.x,
        dz = p.z - f.z
      const distance = hypot(dx, dz, p.y - f.y)
      if (distance > range) continue
      const forward = dx * cos(f.yaw) + dz * sin(f.yaw)
      // 视野不是一条窄射线。只排除鱼尾正后方的颗粒，转身后即可追食。
      if (distance > 0.26 && forward < -0.58 * distance) continue
      if (visible(f, p, habitat)) choices.push({ f, p, distance })
    }
  }
  choices.sort((a, b) => a.distance - b.distance)
  for (const { f, p, distance } of choices) {
    if (f.meal || claimed.has(p)) continue
    f.meal = p
    // 看到就开始追，最后的吞咽仍由鱼唇接触判定。
    f.reaction = 0
    f.chase = 0
    claimed.add(p)
  }
}
export function createFeeding() {
  const settings = { ...defaults }
  let pellets = [],
    dropped = 0,
    emptyFor = 0,
    scan = 0,
    eaten = 0
  function canAdd(count) {
    return count > 0 && pellets.length + count <= MAX_PELLETS
  }
  function add(batch) {
    if (!canAdd(batch.length)) return false
    if (!pellets.length) scan = 0
    pellets.push(...batch)
    dropped += batch.length
    emptyFor = 0
    return true
  }
  function clear(group) {
    pellets.length = 0
    dropped = eaten = emptyFor = scan = 0
    for (const f of group) {
      f.meal = null
      f.swallow = 0
      f.swallowFrom = null
    }
  }
  function update(group, dt, habitat) {
    if (dt <= 0) return
    // 最后一颗消失后短暂保留本轮结果。期间追加投喂仍计入同一轮。
    if (dropped && !pellets.length) {
      emptyFor += dt
      if (emptyFor >= 3) dropped = eaten = 0
    }
    scan -= dt
    for (const p of pellets) drift(p, dt, habitat, settings.sinkSpeed)
    for (const f of group) {
      const satiety = writeFishAttribute(
        f,
        'satiety',
        max(0, readFishAttribute(f, 'satiety', 0) - (dt * settings.decay) / 60),
      )
      if (satiety >= 100) {
        f.full = true
        f.meal = null
      }
      // 饱食后需消耗一部分再觅食，避免刚降到 99.99% 就追下一颗。
      if (f.satiety <= 80) f.full = false
      f.swallow = max(0, (f.swallow ?? 0) - dt)
      if (!f.swallow) f.swallowFrom = null
      f.biteLock = max(0, (f.biteLock ?? 0) - dt)
      f.digest = max(f.biteLock, (f.digest ?? 0) - dt)
      f.feedPause = max(0, (f.feedPause ?? 0) - dt)
      f.wait = max(0, (f.wait ?? 0) - dt)
      if (f.feedPause > 0 && f.meal) {
        f.meal = null
      }
      const p = f.meal
      if (!p) continue
      f.reaction -= dt
      f.chase += dt
      const chaseLimit = p.state === 'resting' ? 20 : 10
      const nearRestingTarget =
        p.state === 'resting' && hypot(p.x - f.x, p.z - f.z) < 0.5 + 0.35 * f.size
      if (
        expired(p) ||
        f.chase > chaseLimit ||
        hypot(p.x - f.x, p.z - f.z, p.y - f.y) > 1.14 ||
        (!nearRestingTarget && !visible(f, p, habitat))
      ) {
        f.meal = null
        f.wait = 1.4
        continue
      }
      if (f.reaction > 0 || f.digest > 0 || f.full) continue
      if (touchesLips(f, p, PELLET_RADIUS)) {
        p.eaten = true
        eaten++
        f.meal = null
        f.bites = (f.bites ?? 0) + 1
        setSatiety(
          f,
          readFishAttribute(f, 'satiety', 0) + (f.small ? settings.smallGain : settings.largeGain),
        )
        f.swallow = SWALLOW_TIME
        // 保留颗粒最后的位置用于吞入口腔的动画，已吃掉的颗粒不再参与漂移或追逐。
        f.swallowFrom = p
        f.biteLock = MIN_BITE_INTERVAL
        f.digest = max(MIN_BITE_INTERVAL, settings.digest * (1 + (4 / 9) * Math.abs(sin(f.seed * 2))))
        f.feedPause = f.digest
        // 吞咽后滑开，在下一次饥饿前不再锁定饲料。
        f.course = f.yaw + (cos(f.seed) > 0 ? 0.94 : -0.94)
        f.level = f.home
        f.nextChoice = 1.75
        f.dash = 0.75
      }
    }
    if (pellets.length) {
      pellets = pellets.filter((p) => !p.eaten && !expired(p))
      if (scan <= 0) {
        notice(group, pellets, habitat)
        scan = 0.12
      }
    }
  }
  function report() {
    if (!dropped) return ''
    let floating = 0,
      resting = 0
    for (const p of pellets) {
      if (p.state === 'floating') floating++
      if (p.state === 'resting') resting++
    }
    const sinking = pellets.length - floating - resting
    const expired = dropped - eaten - pellets.length
    const counts = `已投 ${dropped}　漂浮 ${floating}　下沉 ${sinking}　落底 ${resting}　已吃 ${eaten}`
    return expired ? counts + '　清理 ' + expired : counts
  }
  return {
    settings,
    ...(import.meta.env?.PROD ? {} : { clear }),
    add,
    canAdd,
    update,
    report,
    get pellets() {
      return pellets
    },
    get eaten() {
      return eaten
    },
  }
}
