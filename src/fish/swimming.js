import { HALF_WIDTH, HALF_DEPTH } from '../editor/terrain.js'
import { H } from '../water/optics.js'
import { attachFishAttributes } from './fishAttributes.js'

const { cos, sin, abs, atan2, min, max, PI, hypot } = Math
const clamp = (v, a, b) => max(a, min(v, b))
const wrap = (angle) => atan2(sin(angle), cos(angle))
const blend = (a, b, k) => a + (b - a) * k

// +X 是鱼头方向，水平角向 +Z 增长。速度单位是场景单位 / 秒。
// 每条鱼只在选新方向时使用自己的伪随机序列，帧率不会影响随机数消耗。
function random(f) {
  f.rng = (Math.imul(f.rng, 1664525) + 1013904223) >>> 0
  return f.rng / 4294967296
}
export function createSwimmer({ x, y, z, yaw, size, pace, small = false, seed = 1, attributes = {} }) {
  const cruise = pace * (small ? 1.18 : 1.27)
  return attachFishAttributes(
    {
      x,
      y,
      z,
      yaw,
      size,
      small,
      cruise,
      seed,
      rng: Math.floor(104729 * seed + 997) >>> 0,
      speed: cruise,
      pitch: 0,
      turn: 0,
      phase: seed,
      home: y,
      course: yaw,
      level: y,
      clock: seed,
      nextChoice: 0.4 + abs(sin(3 * seed)) * 1.8,
      dash: 1,
      // 吞食后短暂休息，避免鱼一边消化一边追逐下一颗。
      feedPause: 0,
      // 接近鱼粮时短暂伸嘴，和 fishMouth 共用同一接触范围。
      biteStretch: 0,
      biteStretchTarget: 0,
      blockedFor: 0,
      // 啄食脉冲。只在最后接近阶段前突，不改变普通游动。
      peck: 0,
      peckTarget: 0,
      neighbors: [],
      full: false,
      digest: 0,
      bites: 0,
    },
    attributes,
  )
}

// 偶尔大幅转向，其余时间小幅探索，游动和滑行的时长因鱼而异。
function wander(f, dt) {
  f.clock += dt
  f.nextChoice -= dt
  if (f.nextChoice <= 0) {
    f.nextChoice = (1.3 + 2.6 * random(f)) * (f.small ? 0.77 : 1)
    const angle = (random(f) < 0.24 ? 1.22 : 0.27) + random(f) * 0.79
    f.course = f.yaw + (random(f) < 0.5 ? -angle : angle)
    f.level = clamp(f.home + 0.56 * (random(f) - 0.5), 0.45, H - 0.38 * f.size)
    f.dash = random(f) < 0.26 ? 0.44 : 0.87 + 0.54 * random(f)
  }
}
function sense(f, group) {
  // 所有速度来自同一时刻，遍历顺序不会让先更新的鱼拥有优先权。
  f.dx = cos(f.yaw)
  f.dz = sin(f.yaw)
  f.vx = f.dx * f.speed * cos(f.pitch)
  f.vz = f.dz * f.speed * cos(f.pitch)
  f.vy = f.speed * sin(f.pitch)
  f.neighbors.length = 0
  for (const b of group) {
    if (f === b) continue
    const d2 = (b.x - f.x) ** 2 + (b.z - f.z) ** 2 + (b.y - f.y) ** 2
    if (d2 < 1.55 ** 2) f.neighbors.push(b)
  }
}
function intention(f, food) {
  let heading = f.course + 0.23 * sin(1.37 * f.clock) + 0.11 * sin(0.71 * f.clock + f.seed)
  let level = f.level + 0.072 * sin(1.6 * f.clock)
  const pulse = 0.5 + 0.5 * sin(f.clock * 2.34 + 0.77 * sin(f.clock * 1.04))
  let speed = f.cruise * f.dash * (0.64 + 0.59 * pulse)
  if (f.small) {
    // 霓虹灯鱼参考附近同伴的朝向和重心，保留自己的探索方向。
    let x = 0,
      z = 0,
      y = 0,
      count = 0
    for (const b of f.neighbors) {
      if (!b.small) continue
      const distance = Math.hypot(f.x - b.x, f.y - b.y, f.z - b.z)
      if (distance > 0.86) continue
      x += b.dx + 1.6 * (b.x - f.x)
      z += b.dz + 1.6 * (b.z - f.z)
      y += b.y
      count++
    }
    if (count) {
      heading += 0.57 * wrap(atan2(z, x) - heading)
      level = blend(level, y / count, 0.48)
    }
  }
  if (food) {
    const dx = food.x - f.x,
      dz = food.z - f.z
    const distance = hypot(dx, dz)
    // 远距离持续指向目标，接近嘴部时由 steer 限制转角。直接使用当前
    // 目标方位，避免平滑角在颗粒正下方累积成螺旋。
    heading = atan2(dz, dx)
    level = food.y
    // 远处发现食物就立刻提速，接近鱼唇时仍保持足够的爬行速度。
    // 速度上限低于两倍半巡航速度，便于避让逻辑在追食时仍有余量。
    const near = 0.24 + 0.3 * f.size
    const chase = clamp((distance - near) / 0.98, 0, 1)
    const pursuit = 1.5 + 0.95 * chase
    // 最后 25 cm 让嘴尖而不是鱼身停下来，避免高速越过一颗小颗粒。
    // 沉底颗粒的水平距离可能已经很近，鱼仍要继续俯身。用三维距离
    // 判断最后减速，避免小鱼在砂面上方悬停直到追食超时。
    const mouthDistance = hypot(dx, dz, food.y - f.y)
    const biteApproach = clamp((mouthDistance - (0.467 * f.size + 0.055)) / 0.25, 0, 1)
    const biteWindow = 0.22 + 0.22 * f.size
    // 这是鱼身局部坐标的伸嘴量，乘上体型后才是世界距离。
    f.biteStretchTarget = 0.26 * clamp((biteWindow - mouthDistance) / biteWindow, 0, 1)
    const peckWindow = 0.2 + 0.35 * f.size
    f.peckTarget = clamp((peckWindow - mouthDistance) / peckWindow, 0, 1)
    // 接近颗粒时只收掉远距离冲刺的一部分，仍保持高于巡航的追食速度，
    // 避免鱼在鱼粮旁边突然失速，沉粮继续下沉后把鱼甩开。
    // 进入嘴部范围后仍保持明显的追食速度，避免鱼在颗粒旁边失速。
    speed = f.cruise * (1.35 + (pursuit - 1.35) * biteApproach)
  } else {
    f.biteStretchTarget = 0
    f.peckTarget = 0
  }
  return { heading, level, speed }
}

// 对候选航向估计最近相遇点。r 是两条鱼前半身的位置差，v 是相对速度。
// |r + t v|² 对 t 求导为零时，两鱼达到最小间距，截取未来约 1.45 秒。
function encounter(x, y, z, vx, vy, vz, squaredSpeed, gap) {
  const approach = -(x * vx + y * vy + z * vz)
  const time = clamp(approach / squaredSpeed, 0, 1.45)
  const miss = (x + time * vx) ** 2 + (y + time * vy) ** 2 + (z + time * vz) ** 2
  if (miss >= gap * gap) return 0
  const pressure = 1 - Math.sqrt(miss) / gap
  return (approach > 0 ? 1 : 0.16) * pressure * pressure * (1 - 0.43 * time)
}
function traffic(f, dx, dz, speed, pitch) {
  const vx = dx * speed * cos(pitch),
    vz = dz * speed * cos(pitch),
    vy = speed * sin(pitch)
  let cost = 0
  for (const b of f.neighbors) {
    const rx = f.x - b.x + 0.24 * (dx * f.size - b.dx * b.size)
    const rz = f.z - b.z + 0.24 * (dz * f.size - b.dz * b.size)
    const ry = f.y - b.y
    const ux = vx - b.vx,
      uz = vz - b.vz,
      uy = vy - b.vy
    const squaredSpeed = ux * ux + uy * uy + uz * uz + 0.00001
    const gap = 0.36 * (f.size + b.size) + 0.051
    const front = encounter(rx, ry, rz, ux, uy, uz, squaredSpeed, gap)
    const middle = encounter(f.x - b.x, ry, f.z - b.z, ux, uy, uz, squaredSpeed, gap * 1.15)
    cost += max(front, middle)
  }
  return cost
}

// 在不同方向探测鱼头和前方净空。游得越快，看得越远。
// 返回走这条路线的代价，同时记录能否抬头越过低矮的砂坡或岩石。
function probe(f, habitat, dx, dz, speed, pitch) {
  const radius = f.size * 0.32 + 0.024
  const nose = f.size * 0.52
  const reach = 0.14 + speed * 1.28
  let wall = 0,
    rock = 0,
    plant = 0,
    lift = 0
  for (let i = 0; i <= 8; i++) {
    const u = i / 8
    const dist = nose + u * reach
    const x = f.x + dx * dist,
      z = f.z + dz * dist
    const margin = min(HALF_WIDTH - abs(x), HALF_DEPTH - abs(z))
    const weight = 1 - 0.8 * u
    wall = max(wall, clamp((0.15 - margin) / 0.18, 0, 1) * weight)
    const y = f.y + sin(pitch) * dist
    const floor = habitat.floor(x, z)
    const deficit = floor + radius + 0.1 - y
    if (deficit > 0) {
      // 能以缓坡越过时优先抬头，避免一有高度变化就向两边闪躲。
      const climb = (floor + radius + 0.08 - f.y) / (0.05 + dist)
      if (climb < 0.39 && floor + radius < H - radius) {
        lift = max(lift, min(0.56, climb * 1.56))
        rock = max(rock, weight * 0.09)
      } else rock = max(rock, weight * min(1, deficit / 0.19))
    }
    if (habitat.plants(x, z) > y - radius) plant = max(plant, weight)
  }
  return { cost: 7 * wall + 6 * rock + 0.34 * plant, lift }
}

// 对一组可达方向评分。延续当前弧线有小幅奖励，减轻左右反复试探。
const options = [0, 0.23, -0.23, 0.49, -0.49, 0.82, -0.82, 1.21, -1.21, 1.68, -1.68, 2.27, -2.27, PI]
function steer(f, habitat, food) {
  const { heading, level, speed } = intention(f, food)
  // 接近同一水层的鱼沿高度差错开，降低抢食时同向擦碰的机会。
  let vertical = 0
  for (const b of f.neighbors) {
    const dx = f.x - b.x,
      dz = f.z - b.z,
      dy = f.y - b.y
    const room = (f.size + b.size) * 0.51 + 0.09
    const d2 = dx * dx + dz * dz + dy * dy
    if (d2 < room * room) {
      const side = dy === 0 ? Math.sign(f.seed - b.seed) : Math.sign(dy)
      vertical += side * (1 - d2 / (room * room)) ** 2
    }
  }
  let pitch = clamp((level - f.y) * 1.85 + vertical * 1.4, -0.48, 0.49)
  if (food) {
    // 够到浮粮与落底颗粒时可以更陡地抬头或俯身。保持嘴尖在水线下。
    const waterLimit = Math.asin(clamp((H - f.y - 0.012) / (0.47 * f.size), 0, 1))
    const horizontal = hypot(food.x - f.x, food.z - f.z)
    // 落底时嘴需要真正朝向砂面。过大的最小距离会把俯角限制在约
    // -0.7 弧度，鱼身虽已贴底，嘴尖仍悬在颗粒上方。
    const mouthReach = 0.467 * f.size
    const pitchDistance = max(horizontal - mouthReach, food.state === 'resting' ? 0.035 : 0.08)
    const approach = atan2(level - f.y, pitchDistance)
    pitch = clamp(approach + 0.17 * vertical, -0.85, min(0.9, waterLimit))
  }
  const predictedSpeed = max(f.speed, speed * 0.78)
  let best = Infinity,
    desiredTurn = 0,
    desiredPitch = pitch,
    brake = 0
  for (const angle of options) {
    const yaw = f.yaw + angle,
      dx = cos(yaw),
      dz = sin(yaw)
    const { cost, lift } = probe(f, habitat, dx, dz, predictedSpeed, pitch)
    const bottomBite =
      food && food.state === 'resting' && hypot(food.x - f.x, food.z - f.z) < f.size + 0.17
    const incline = lift > 0 && !bottomBite ? max(pitch, lift) : pitch
    const crowd = traffic(f, dx, dz, predictedSpeed, incline)
    const risk = cost + 4.6 * crowd
    if (angle === 0) brake = clamp(risk * 0.36, 0, 0.72)
    const deviation = wrap(heading - yaw)
    const effort = angle - 0.34 * f.turn
    const score = risk + (food ? 1.75 : 0.29) * deviation ** 2 + 0.32 * effort ** 2
    if (score < best) {
      best = score
      desiredTurn = angle
      desiredPitch = incline
    }
  }
  // 锁定最后的追食方位后只做小幅修正。候选角度中的大弯会让鱼在
  // 颗粒正下方反复翻转，画面上看起来像点头或螺旋。
  const foodHorizontal = food ? hypot(food.x - f.x, food.z - f.z) : Infinity
  // 贴底时鱼身不能继续下降，最后一段必须保持鱼头朝向颗粒，避免在砂面
  // 上绕圈。水中的颗粒仍交给避障候选方向处理，保留自然的转弯。
  const biteLockRange = food ? 0.42 + 0.4 * f.size : 0
  if (food && foodHorizontal <= biteLockRange) {
    desiredTurn = clamp(wrap(heading - f.yaw), -0.35, 0.35)
    desiredPitch = pitch
  }
  // 小于采样间隔的误差也允许缓慢修正，转过大弯后松开旧目标。
  if (desiredTurn === 0) desiredTurn = clamp(wrap(heading - f.yaw), -0.13, 0.13) * 0.54
  if (brake > 0.32 && abs(desiredTurn) > 0.48 && !food) {
    f.course = f.yaw + desiredTurn * 1.18
    f.nextChoice = max(f.nextChoice, 0.72)
  }
  f.desiredTurn = desiredTurn
  f.desiredPitch = desiredPitch
  // 追食时不能让避障刹车把鱼停在鱼粮旁边。路线选择仍然负责绕开硬景，
  // 速度保持在进食速度，鱼嘴接触窗口会处理最后一小段距离。
  f.desiredSpeed = food ? speed : speed * (1 - 0.78 * brake) * (1 - 0.19 * min(1, abs(desiredTurn)))
}

// 沿鱼身取五个采样点，估计这一方向的最低安全高度。
function clearance(f, x, z, yaw, habitat) {
  const dx = cos(yaw) * f.size,
    dz = sin(yaw) * f.size
  let level = 0
  for (const u of [-0.49, -0.24, 0, 0.24, 0.47]) {
    level = max(level, habitat.floor(x + u * dx, z + u * dz))
  }
  return level + 0.31 * f.size + 0.026
}
// 在新鱼入缸、重新注水或导入布局后检查起点。若原处新增很高的石头，
// 在附近找可容纳鱼身的位置。原有鱼只在受到新地形影响时重新选点。
export function settle(group, habitat) {
  nextSense.delete(group)
  const placed = []
  for (const f of group) {
    if (f.settled && clearance(f, f.x, f.z, f.yaw, habitat) <= f.y) {
      placed.push(f)
      continue
    }
    const boundX = HALF_WIDTH - 0.61 * f.size
    const boundZ = HALF_DEPTH - 0.61 * f.size
    const top = H - 0.33 * f.size
    let best = Infinity,
      site
    for (let i = 0; i < 96; i++) {
      const r = 0.072 * Math.sqrt(i) * (i > 40 ? 2.2 : 1)
      const x = clamp(f.x + r * cos(i * 2.4), -boundX, boundX)
      const z = clamp(f.z + r * sin(i * 2.4), -boundZ, boundZ)
      const low = clearance(f, x, z, f.yaw, habitat)
      const y = clamp(f.y, low, top)
      let score = Math.hypot(x - f.x, z - f.z, y - f.y) + max(0, low - top) * 10
      for (const b of placed) {
        const gap = 0.39 * (f.size + b.size)
        score += max(0, gap - Math.hypot(x - b.x, y - b.y, z - b.z)) * 6
      }
      if (score < best) {
        best = score
        site = { x, y, z }
      }
      if (score < 0.0001) break
    }
    Object.assign(f, site)
    f.settled = true
    placed.push(f)
  }
}

function advance(f, dt, habitat) {
  // 追食时鱼需要快速把嘴对准小颗粒，远距离加速仍受交通探测限制。
  const maxRate = f.meal ? (f.small ? 4.2 : 3.35) : f.small ? 3.15 : 2.15
  const turn = clamp(f.desiredTurn * 2.35, -maxRate, maxRate)
  f.turn = blend(f.turn, turn, 1 - Math.exp(-dt * (f.meal ? 8 : f.small ? 7 : 5.2)))
  f.biteStretch = blend(
    f.biteStretch ?? 0,
    f.meal ? (f.biteStretchTarget ?? 0) : 0,
    1 - Math.exp(-dt * (f.meal ? 18 : 8)),
  )
  f.peck = blend(f.peck ?? 0, f.meal ? (f.peckTarget ?? 0) : 0, 1 - Math.exp(-dt * 28))
  // 追食时立即俯身或抬头，落底颗粒不必等到鱼游到附近才调整姿态。
  // 下沉目标的高度变化连续而缓慢，给俯仰更长的响应时间可减少点头。
  // 漂浮和落底目标仍保持快速俯身，确保嘴尖能及时接触颗粒。
  const pitchRate = f.meal ? (f.meal.state === 'sinking' ? 8 : 12) : 4
  f.pitch = blend(f.pitch, f.desiredPitch, 1 - Math.exp(-dt * pitchRate))
  const speedRate = f.meal ? (f.speed > f.desiredSpeed ? 5.5 : 8) : f.speed > f.desiredSpeed ? 3.8 : 2.1
  f.speed = blend(f.speed, f.desiredSpeed, 1 - Math.exp(-dt * speedRate))
  f.yaw = wrap(f.yaw + dt * f.turn)
  const dx = cos(f.yaw),
    dz = sin(f.yaw)
  let step = dt * f.speed * cos(f.pitch)
  if (f.meal && f.peck > 0.12) {
    // 啄食阶段给一个瞬时前突，避免鱼唇和颗粒都在移动时擦肩而过。
    // 前突仍经过下面的硬景净空检查，不会穿过石头。
    step += dt * 0.52 * clamp(f.peck, 0, 1)
  }
  const xBound = HALF_WIDTH - f.size * (0.19 + 0.41 * abs(dx))
  const zBound = HALF_DEPTH - f.size * (0.19 + 0.41 * abs(dz))
  const previousX = f.x,
    previousZ = f.z
  const x = clamp(f.x + dx * step, -xBound, xBound)
  const z = clamp(f.z + dz * step, -zBound, zBound)
  // 近身保险只负责最后一小段，在陡壁前减速，限制每步可爬升的高度。
  const low = clearance(f, x, z, f.yaw, habitat)
  const top = H - 0.33 * f.size
  if (low <= f.y + dt * 0.32 && low <= top) {
    f.x = x
    f.z = z
  } else f.speed *= Math.exp(-dt * 4)
  f.y = clamp(f.y + dt * f.speed * sin(f.pitch), min(low, f.y + dt * 0.32), top)
  const moved = hypot(f.x - previousX, f.z - previousZ)
  const expected = dt * max(f.desiredSpeed ?? 0, f.cruise * 0.5)
  f.blockedFor =
    moved < expected * 0.12 ? (f.blockedFor ?? 0) + dt : max(0, (f.blockedFor ?? 0) - dt * 2)
  if (f.blockedFor >= 1.4) {
    // 连续推进行不通时先松开目标并换一个斜向，给狭窄转角和硬景一次脱困机会。
    const side = random(f) < 0.5 ? -1 : 1
    f.course = f.yaw + side * (1.05 + 0.42 * random(f))
    f.nextChoice = max(f.nextChoice, 1.35)
    f.speed = max(f.speed, f.cruise * 0.7)
    if (f.meal) {
      f.meal = null
      f.chase = 0
      f.wait = max(f.wait ?? 0, 1.8)
    }
    f.blockedFor = 0
  }
  f.phase +=
    dt * ((f.small ? 5.4 : 3.1) + ((f.small ? 11.6 : 6.7) * f.speed) / f.cruise + 1.54 * abs(f.turn))
}

// 每组鱼单独计时，换组或清空后原来的记录可自动回收。
const nextSense = new WeakMap()
export function stepSchool(group, dt, habitat) {
  if (dt <= 0) return
  // 每秒约 20 次同步决策，渲染帧之间持续推进转弯、摆尾和速度。
  if (!group.length) return
  const next = (nextSense.get(group) ?? dt) - dt
  if (next <= 1e-8) {
    for (const f of group) sense(f, group)
    // 发现食物即改变航向和速度。reaction 只保留为吞咽判定的兼容字段，
    // 不再让鱼在目标前原地等待。
    for (const f of group) steer(f, habitat, f.meal && !f.full ? f.meal : null)
    nextSense.set(group, 0.05 + max(-0.025, next))
  } else nextSense.set(group, next)
  for (const f of group) wander(f, dt)
  for (const f of group) advance(f, dt, habitat)
}
