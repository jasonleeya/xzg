import { HALF_WIDTH, HALF_DEPTH } from '../editor/terrain.ts'
import { H } from '../water/optics.ts'
import { recovery } from '../config/game.ts'
import { fishById, fishDefaults, type FishSpecies } from '../config/fish/index.ts'
import { mouth } from './fishMouth.ts'
import {
  attachFishAttributes,
  individualBoldness,
  stepCondition,
  type FishAttributes,
} from './fishAttributes.ts'
import type { Pellet } from './feeding.ts'
import type { HabitatMap } from '../aquascape/habitat.ts'

const { cos, sin, abs, atan2, min, max, PI, hypot } = Math
const clamp = (v: number, a: number, b: number) => max(a, min(v, b))
const wrap = (angle: number) => atan2(sin(angle), cos(angle))
const blend = (a: number, b: number, k: number) => a + (b - a) * k

/**
 * 一条鱼的全部模拟状态。swimming 自己维护游动字段；进食计时（meal/digest/
 * swallow 等）由 feeding.ts 写入，水面波纹字段由 optics.surfaceWake 写入，
 * 这里集中声明让三个模块共享同一个类型。
 */
export interface Swimmer {
  id?: string
  profile?: FishSpecies
  pace?: number
  burstBites?: number
  burstTime?: number
  holdStation?: boolean
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  pitchVelocity: number
  speed: number
  turn: number
  phase: number
  // 速度向量缓存，sense() 每次决策时刷新。
  dx?: number
  dz?: number
  vx?: number
  vy?: number
  vz?: number
  size: number
  small: boolean
  cruise: number
  dash: number
  seed: number
  rng: number
  course: number
  level: number
  home: number
  clock: number
  nextChoice: number
  neighbors: Swimmer[]
  full: boolean
  biteStretch: number
  biteStretchTarget: number
  blockedFor: number
  progressX: number
  progressY: number
  progressZ: number
  confinedFor: number
  escapeFor: number
  backFor: number
  peck: number
  peckTarget: number
  // steer 写入的目标姿态，advance 每帧向它们插值。
  desiredTurn: number
  desiredPitch: number
  desiredSpeed: number
  yieldUrgency: number // 即将与大鱼交会时用于加快小鱼的侧转，范围 0..1。
  // 进食字段（feeding.ts 维护）。satiety 是 fishAttributes 挂上的
  // 访问器属性，读写都落到 attributes 包里。
  satiety: number
  meal?: Pellet | null
  digest?: number
  biteLock?: number
  feedPause?: number
  wait?: number
  chase?: number
  reaction?: number
  swallow?: number
  // 实际咬中后的一次开合，0 为刚碰唇，1 为闭合完成。
  biteProgress?: number
  swallowFrom?: Pellet | null
  bites?: number
  // 受惊剩余时间（scare 写入）：期间跳过鱼群聚拢对齐，各自保持逃跑航向。
  panicFor?: number
  // 水面波纹（optics.surfaceWake 维护）。
  lastWake?: number
  surfaced?: boolean
  lastX?: number
  lastZ?: number
  settled?: boolean
  attributes?: Partial<FishAttributes>
}

// +X 是鱼头方向，水平角向 +Z 增长。速度单位是场景单位 / 秒。
// 每条鱼只在选新方向时使用自己的伪随机序列，帧率不会影响随机数消耗。
function random(fish: Swimmer) {
  fish.rng = (Math.imul(fish.rng, 1664525) + 1013904223) >>> 0
  return fish.rng / 4294967296
}

export function createSwimmer({
  x,
  y,
  z,
  yaw,
  size,
  pace,
  profile,
  small = profile?.small ?? false,
  seed = 1,
  ordinal = Math.round(seed * 10000),
  attributes = {},
}: {
  x: number
  y: number
  z: number
  yaw: number
  size: number
  pace: number
  profile?: FishSpecies
  small?: boolean
  seed?: number
  ordinal?: number
  attributes?: Partial<FishAttributes>
}): Swimmer {
  const cruise = pace * (profile ?? fishDefaults[small ? 'small' : 'large']).speedMultiplier
  return attachFishAttributes(
    {
      x,
      y,
      z,
      yaw,
      size,
      small,
      cruise,
      pace,
      profile,
      id: profile?.id,
      seed,
      rng: Math.floor(104729 * seed + 997) >>> 0,
      speed: cruise,
      pitch: 0,
      pitchVelocity: 0,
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
      progressX: x,
      progressY: y,
      progressZ: z,
      confinedFor: 0,
      escapeFor: 0,
      backFor: 0,
      // 啄食脉冲。只在最后接近阶段前突，不改变普通游动。
      peck: 0,
      peckTarget: 0,
      neighbors: [],
      full: false,
      digest: 0,
      bites: 0,
      // steer 每次决策都会先写入这些目标值。
      desiredTurn: 0,
      desiredPitch: 0,
      desiredSpeed: cruise,
      yieldUrgency: 0,
    },
    { boldness: individualBoldness(profile?.id ?? 'fish', ordinal), ...attributes },
  )
}

// 偶尔大幅转向，其余时间小幅探索，游动和滑行的时长因鱼而异。
function wander(fish: Swimmer, dt: number) {
  const profile = fish.profile ?? fishDefaults[fish.small ? 'small' : 'large']
  stepCondition(fish, dt, profile.calmRate, fish.speed / max(0.001, fish.cruise))
  fish.clock += dt
  fish.escapeFor = max(0, fish.escapeFor - dt)
  fish.backFor = max(0, fish.backFor - dt)
  if (fish.panicFor > 0 || fish.meal) fish.escapeFor = fish.backFor = 0
  fish.nextChoice -= dt
  fish.panicFor = max(0, (fish.panicFor ?? 0) - dt)
  if (fish.nextChoice <= 0) {
    // 受惊期间不换向：保持逃跑航向直到 panicFor 归零。
    if ((fish.panicFor ?? 0) > 0) {
      fish.nextChoice = 0.12
      return
    }
    fish.nextChoice = (1.3 + 2.6 * random(fish)) * (fish.small ? 0.77 : 1)
    const angle = (random(fish) < 0.24 ? 1.22 : 0.27) + random(fish) * 0.79
    fish.course = fish.yaw + (random(fish) < 0.5 ? -angle : angle)
    fish.level = clamp(fish.home + 0.56 * (random(fish) - 0.5), 0.45, H - 0.38 * fish.size)
    fish.dash = random(fish) < 0.26 ? 0.44 : 0.87 + 0.54 * random(fish)
  }
}
// 只在体型明显悬殊时单向让路，大小相近的鱼仍然相互避让。
function yieldsTo(fish: Swimmer, other: Swimmer) {
  return fish.small && !other.small && fish.size * 1.5 <= other.size
}
function sense(fish: Swimmer, group: Swimmer[]) {
  if (fish.profile) fish.cruise = fish.pace * fish.profile.speedMultiplier
  // 所有速度来自同一时刻，遍历顺序不会让先更新的鱼拥有优先权。
  fish.dx = cos(fish.yaw)
  fish.dz = sin(fish.yaw)
  fish.vx = fish.dx * fish.speed * cos(fish.pitch)
  fish.vz = fish.dz * fish.speed * cos(fish.pitch)
  fish.vy = fish.speed * sin(fish.pitch)
  fish.neighbors.length = 0
  for (const other of group) {
    // 小鱼自行绕行，整群经过时不向大鱼叠加刹车、转向和升降指令。
    if (fish === other || yieldsTo(other, fish)) continue
    const d2 = (other.x - fish.x) ** 2 + (other.z - fish.z) ** 2 + (other.y - fish.y) ** 2
    if (d2 < 1.55 ** 2) fish.neighbors.push(other)
  }
}
const burstOf = (fish: Swimmer) => (fish.profile ?? fishById[fish.id])?.burst
const intentionResult = { heading: 0, level: 0, speed: 0 }
function intention(fish: Swimmer, food: Pellet | null) {
  let heading = fish.course + 0.23 * sin(1.37 * fish.clock) + 0.11 * sin(0.71 * fish.clock + fish.seed)
  let level = fish.level + 0.072 * sin(1.6 * fish.clock)
  const pulse = 0.5 + 0.5 * sin(fish.clock * 2.34 + 0.77 * sin(fish.clock * 1.04))
  // 受惊时爆发速度不带脉冲谷底，保持全速逃窜。
  const panicking = (fish.panicFor ?? 0) > 0
  let speed = panicking ? fish.cruise * fish.dash : fish.cruise * fish.dash * (0.64 + 0.59 * pulse)
  if (fish.small && !panicking) {
    // 霓虹灯鱼参考附近同伴的朝向和重心，保留自己的探索方向。
    let x = 0,
      z = 0,
      y = 0,
      count = 0
    for (const other of fish.neighbors) {
      if (!other.small) continue
      const distance = Math.hypot(fish.x - other.x, fish.y - other.y, fish.z - other.z)
      if (distance > 0.86) continue
      x += other.dx + 1.6 * (other.x - fish.x)
      z += other.dz + 1.6 * (other.z - fish.z)
      y += other.y
      count++
    }
    if (count) {
      heading += 0.57 * wrap(atan2(z, x) - heading)
      level = blend(level, y / count, 0.48)
    }
  }
  if (food) {
    const dx = food.x - fish.x,
      dz = food.z - fish.z
    const distance = hypot(dx, dz)
    // 远距离持续指向目标，接近嘴部时由 steer 限制转角。直接使用当前
    // 目标方位，避免平滑角在颗粒正下方累积成螺旋。
    heading = atan2(dz, dx)
    level = food.y
    // 远处发现食物就立刻提速，接近鱼唇时仍保持足够的爬行速度。
    // 速度上限低于两倍半巡航速度，便于避让逻辑在追食时仍有余量。
    const near = 0.24 + 0.3 * fish.size
    const chase = clamp((distance - near) / 0.98, 0, 1)
    const pursuit = 1.5 + 0.95 * chase
    // 最后 25 cm 让嘴尖而不是鱼身停下来，避免高速越过一颗小颗粒。
    // 沉底颗粒的水平距离可能已经很近，鱼仍要继续俯身。用三维距离
    // 判断最后减速，避免小鱼在砂面上方悬停直到追食超时。
    const mouthDistance = hypot(dx, dz, food.y - fish.y)
    const biteApproach = clamp((mouthDistance - (0.467 * fish.size + 0.055)) / 0.25, 0, 1)
    const biteWindow = 0.22 + 0.22 * fish.size
    // 这是鱼身局部坐标的伸嘴量，乘上体型后才是世界距离。
    fish.biteStretchTarget = 0.26 * clamp((biteWindow - mouthDistance) / biteWindow, 0, 1)
    const peckWindow = 0.2 + 0.35 * fish.size
    fish.peckTarget = clamp((peckWindow - mouthDistance) / peckWindow, 0, 1)
    // 接近颗粒时只收掉远距离冲刺的一部分，仍保持高于巡航的追食速度，
    // 避免鱼在鱼粮旁边突然失速，沉粮继续下沉后把鱼甩开。
    // 进入嘴部范围后仍保持明显的追食速度，避免鱼在颗粒旁边失速。
    speed = fish.cruise * (1.35 + (pursuit - 1.35) * biteApproach)
    // 锦鲤在密集颗粒前减速，避免刚吞下一粒就游过下一粒。
    const burst = burstOf(fish)
    if (burst) {
      const lips = mouth(fish)
      const gap = hypot(food.x - lips.x, food.y - lips.y, food.z - lips.z)
      const near = clamp(1 - gap / burst.closeRange, 0, 1)
      speed *= 1 - 0.96 * near
      fish.peckTarget *= 1 - near
      fish.biteStretchTarget *= 1 - near
    }
  } else {
    fish.biteStretchTarget = 0
    fish.peckTarget = 0
    if (burstOf(fish) && fish.burstBites && fish.biteLock > 0) speed = fish.cruise * 0.1
    if (fish.holdStation && !panicking) {
      heading = fish.yaw
      level = fish.y + fish.pitch / 1.85
      speed = fish.cruise * 0.035
    }
  }
  // steer 同样在下一次调用前读完，复用同一个结果对象。
  if (fish.escapeFor > 0 && !panicking && !food) {
    heading = fish.course
    level = fish.level
    speed = fish.cruise
  }
  intentionResult.heading = heading
  intentionResult.level = level
  intentionResult.speed = speed
  return intentionResult
}

// 对候选航向估计最近相遇点。rx/ry/rz 是两条鱼前半身的位置差，vx/vy/vz 是相对速度。
// |r + t v|² 对 t 求导为零时，两鱼达到最小间距，截取未来约 1.45 秒。
function encounter(
  rx: number,
  ry: number,
  rz: number,
  vx: number,
  vy: number,
  vz: number,
  squaredSpeed: number,
  gap: number,
) {
  const approach = -(rx * vx + ry * vy + rz * vz)
  const time = clamp(approach / squaredSpeed, 0, 1.45)
  const miss = (rx + time * vx) ** 2 + (ry + time * vy) ** 2 + (rz + time * vz) ** 2
  if (miss >= gap * gap) return 0
  const pressure = 1 - Math.sqrt(miss) / gap
  return (approach > 0 ? 1 : 0.16) * pressure * pressure * (1 - 0.43 * time)
}
const trafficResult = { crowd: 0, giveWay: 0, urgency: 0 }
function traffic(
  fish: Swimmer,
  dx: number,
  dz: number,
  speed: number,
  pitch: number,
  straight: boolean,
) {
  const vx = dx * speed * cos(pitch),
    vz = dz * speed * cos(pitch),
    vy = speed * sin(pitch)
  let crowd = 0,
    giveWay = 0,
    urgency = 0
  for (const other of fish.neighbors) {
    const rx = fish.x - other.x + 0.24 * (dx * fish.size - other.dx * other.size)
    const rz = fish.z - other.z + 0.24 * (dz * fish.size - other.dz * other.size)
    const ry = fish.y - other.y
    const ux = vx - other.vx,
      uz = vz - other.vz,
      uy = vy - other.vy
    const squaredSpeed = ux * ux + uy * uy + uz * uz + 0.00001
    const yielding = yieldsTo(fish, other)
    const gap = (0.36 * (fish.size + other.size) + 0.051) * (yielding ? 1.35 : 1)
    const front = encounter(rx, ry, rz, ux, uy, uz, squaredSpeed, gap)
    const middle = encounter(
      fish.x - other.x,
      ry,
      fish.z - other.z,
      ux,
      uy,
      uz,
      squaredSpeed,
      gap * 1.15,
    )
    const pressure = max(front, middle)
    if (!yielding) {
      crowd += pressure
      continue
    }
    // 让出大鱼的前进路线。只对直行时确实有交会风险的那条鱼估算紧迫度。
    giveWay = max(giveWay, pressure)
    if (straight && pressure > 0) {
      const nose = 0.4 * other.size
      const distance = hypot(fish.x - other.x - nose * other.dx, ry, fish.z - other.z - nose * other.dz)
      const near = clamp((0.55 - distance) / 0.32, 0, 1)
      urgency = max(urgency, near * min(1, pressure * 4))
    }
  }
  trafficResult.crowd = crowd
  trafficResult.giveWay = giveWay
  trafficResult.urgency = urgency
  return trafficResult
}

// 在不同方向探测鱼头和前方净空。游得越快，看得越远。
// 返回走这条路线的代价，同时记录能否抬头越过低矮的砂坡或岩石。
// 复用的探测结果对象，避免每帧生成数千个临时对象。
const probeResult = { cost: 0, lift: 0 }
function probe(
  fish: Swimmer,
  habitat: HabitatMap,
  dx: number,
  dz: number,
  speed: number,
  pitch: number,
): { cost: number; lift: number } {
  const radius = fish.size * 0.27 + 0.02
  const nose = fish.size * 0.52
  const reach = 0.14 + speed * 1.28
  let wall = 0,
    rock = 0,
    plant = 0,
    lift = 0
  for (let i = 0; i <= 8; i++) {
    const u = i / 8
    const dist = nose + u * reach
    const x = fish.x + dx * dist,
      z = fish.z + dz * dist
    const margin = min(HALF_WIDTH - abs(x), HALF_DEPTH - abs(z))
    const weight = 1 - 0.8 * u
    wall = max(wall, clamp((0.15 - margin) / 0.18, 0, 1) * weight)
    const y = fish.y + sin(pitch) * dist
    // 采样点自身高度参与查询：拱桥、石檐下方的采样点不再命中头顶的木面。
    const floor = habitat.floor(x, z, y)
    const deficit = floor + radius + 0.1 - y
    if (deficit > 0) {
      // 能以缓坡越过时优先抬头，避免一有高度变化就向两边闪躲。
      const climb = (floor + radius + 0.08 - fish.y) / (0.05 + dist)
      if (climb < 0.39 && floor + radius < H - radius) {
        lift = max(lift, min(0.56, climb * 1.56))
        rock = max(rock, weight * 0.09)
      } else rock = max(rock, weight * min(1, deficit / 0.19))
    }
    if (habitat.plants(x, z) > y - radius) plant = max(plant, weight)
  }
  // 写入模块级复用对象：steer 在下一次探测前就读完了 cost/lift。
  probeResult.cost = 7 * wall + 6 * rock + 0.34 * plant
  probeResult.lift = lift
  return probeResult
}

// 对一组可达方向评分。延续当前弧线有小幅奖励，减轻左右反复试探。
const options = [0, 0.23, -0.23, 0.49, -0.49, 0.82, -0.82, 1.21, -1.21, 1.68, -1.68, 2.27, -2.27, PI]
function steer(fish: Swimmer, habitat: HabitatMap, food: Pellet | null) {
  const { heading, level, speed } = intention(fish, food)
  // 接近同一水层的鱼沿高度差错开，降低抢食时同向擦碰的机会。
  let vertical = 0
  for (const other of fish.neighbors) {
    if (yieldsTo(fish, other)) continue
    const dx = fish.x - other.x,
      dz = fish.z - other.z,
      dy = fish.y - other.y
    const room = (fish.size + other.size) * 0.51 + 0.09
    const d2 = dx * dx + dz * dz + dy * dy
    if (d2 < room * room) {
      const side = dy === 0 ? Math.sign(fish.seed - other.seed) : Math.sign(dy)
      vertical += side * (1 - d2 / (room * room)) ** 2
    }
  }
  let pitch = clamp((level - fish.y) * 1.85 + vertical * 1.4, -0.48, 0.49)
  if (food) {
    // 够到浮粮与落底颗粒时可以更陡地抬头或俯身。保持嘴尖在水线下。
    const waterLimit = Math.asin(clamp((H - fish.y - 0.012) / (0.47 * fish.size), 0, 1))
    const horizontal = hypot(food.x - fish.x, food.z - fish.z)
    // 落底时嘴需要真正朝向砂面。过大的最小距离会把俯角限制在约
    // -0.7 弧度，鱼身虽已贴底，嘴尖仍悬在颗粒上方。
    const mouthReach = 0.467 * fish.size
    const pitchDistance = max(horizontal - mouthReach, food.state === 'resting' ? 0.035 : 0.08)
    const approach = atan2(level - fish.y, pitchDistance)
    pitch = clamp(approach + 0.17 * vertical, -0.85, min(0.9, waterLimit))
    // 接近时改用从鱼心到颗粒的角度，避免在正前方把吻部抬过头。
    const burst = burstOf(fish)
    if (burst && food.state !== 'resting') {
      const lips = mouth(fish)
      const d = hypot(lips.x - food.x, lips.y - food.y, lips.z - food.z)
      pitch = blend(
        pitch,
        clamp(atan2(level - fish.y, horizontal), -0.85, min(0.9, waterLimit)),
        clamp(1 - d / burst.closeRange, 0, 1),
      )
    }
  }
  const predictedSpeed = max(fish.speed, speed * 0.78)
  // 受惊时逃命航向压倒一切：偏离权重远高于巡航，转向消耗几乎不计，
  // 鱼才会真正放弃当前巡航方向掉头窜逃。
  const panicking = (fish.panicFor ?? 0) > 0
  let best = Infinity,
    desiredTurn = 0,
    desiredPitch = pitch,
    crossing = 0,
    trackFood = !!food,
    brake = 0
  for (const angle of options) {
    const yaw = fish.yaw + angle,
      dx = cos(yaw),
      dz = sin(yaw)
    const { cost, lift } = probe(fish, habitat, dx, dz, predictedSpeed, pitch)
    const bottomBite =
      food && food.state === 'resting' && hypot(food.x - fish.x, food.z - fish.z) < fish.size + 0.17
    // 贴底连吃的换气阶段保留俯身姿态，避免把脚下砂面误认成迎面斜坡。
    const incline = lift > 0 && !bottomBite && !fish.holdStation ? max(pitch, lift) : pitch
    const { crowd, giveWay, urgency } = traffic(fish, dx, dz, predictedSpeed, incline, angle === 0)
    const risk = cost + 4.6 * crowd
    // 直行是第一个候选。遇到大鱼时只增加转向意愿，刹停会堵住来路。
    if (angle === 0) {
      brake = clamp(risk * 0.36, 0, 0.72)
      crossing = giveWay
      fish.yieldUrgency = urgency
      // 暂时允许小鱼绕开抢食的大鱼，错身后仍可追逐原来的颗粒。
      trackFood = !!food && crossing < 0.06
    }
    const deviation = wrap(heading - yaw)
    const effort = angle - 0.34 * fish.turn
    const score =
      risk +
      8 * giveWay +
      (trackFood ? 1.75 : panicking ? 7 : fish.escapeFor > 0 ? 1.8 : 0.29) * deviation ** 2 +
      (panicking ? 0.06 : 0.32) * effort ** 2
    if (score < best) {
      best = score
      desiredTurn = angle
      desiredPitch = incline
    }
  }
  // 锁定最后的追食方位后只做小幅修正。候选角度中的大弯会让鱼在
  // 颗粒正下方反复翻转，画面上看起来像点头或螺旋。
  const foodHorizontal = food ? hypot(food.x - fish.x, food.z - fish.z) : Infinity
  // 贴底时鱼身不能继续下降，最后一段必须保持鱼头朝向颗粒，避免在砂面
  // 上绕圈。水中的颗粒仍交给避障候选方向处理，保留自然的转弯。
  const biteLockRange = food ? 0.42 + 0.4 * fish.size : 0
  if (trackFood && foodHorizontal <= biteLockRange) {
    desiredTurn = clamp(wrap(heading - fish.yaw), -0.35, 0.35)
    desiredPitch = pitch
  }
  // 小于采样间隔的误差也允许缓慢修正，转过大弯后松开旧目标。
  if (desiredTurn === 0) desiredTurn = clamp(wrap(heading - fish.yaw), -0.13, 0.13) * 0.54
  if (brake > 0.32 && abs(desiredTurn) > 0.48 && !food && !fish.escapeFor) {
    fish.course = fish.yaw + desiredTurn * 1.18
    fish.nextChoice = max(fish.nextChoice, 0.72)
  }
  fish.desiredTurn = fish.backFor > 0 ? 0 : desiredTurn
  fish.desiredPitch = desiredPitch
  // 追食时不能让避障刹车把鱼停在鱼粮旁边。路线选择仍然负责绕开硬景，
  // 速度保持在进食速度，鱼嘴接触窗口会处理最后一小段距离。
  // 受惊时全程满速：转弯和避障刹车都不减速，逃窜距离才够长。
  fish.desiredSpeed = panicking
    ? speed
    : food
      ? speed
      : speed * (1 - 0.78 * brake) * (1 - 0.19 * min(1, abs(desiredTurn)))
  const danger = min(1, crossing * 4)
  if (danger > 0 && !panicking && !food) {
    const escape = fish.cruise * 1.42 * (1 - 0.78 * brake)
    fish.desiredSpeed = blend(fish.desiredSpeed, max(fish.desiredSpeed, escape), danger)
  }
}

// 沿鱼身取五个采样点，估计这一方向的最低安全高度。
// 采样高度用鱼身当前高度参与分层查询，拱洞下方不再被头顶木面挡住。
function clearance(
  fish: Swimmer,
  x: number,
  z: number,
  yaw: number,
  habitat: HabitatMap,
  lipHeight = 0,
) {
  const dx = cos(yaw) * fish.size,
    dz = sin(yaw) * fish.size
  let level = 0
  for (const u of [-0.49, -0.24, 0, 0.24, 0.47]) {
    level = max(level, habitat.floor(x + u * dx, z + u * dz, fish.y))
  }
  // 鱼心到腹面的净空略高于半身高即可：0.24×体型 + 2 厘米。
  return level + max(0.24 * fish.size + 0.02, 0.004 - lipHeight)
}
// 在新鱼入缸、重新注水或导入布局后检查起点。若原处新增很高的石头，
// 在附近找可容纳鱼身的位置。原有鱼只在受到新地形影响时重新选点。
export function settle(group: Swimmer[], habitat: HabitatMap) {
  nextSense.delete(group)
  const placed: Swimmer[] = []
  for (const fish of group) {
    fish.escapeFor = fish.backFor = fish.confinedFor = fish.blockedFor = 0
    if (fish.settled && clearance(fish, fish.x, fish.z, fish.yaw, habitat) <= fish.y) {
      placed.push(fish)
      continue
    }
    const boundX = HALF_WIDTH - 0.61 * fish.size
    const boundZ = HALF_DEPTH - 0.61 * fish.size
    const top = H - 0.33 * fish.size
    let best = Infinity,
      site: { x: number; y: number; z: number } | undefined
    for (let i = 0; i < 96; i++) {
      const r = 0.072 * Math.sqrt(i) * (i > 40 ? 2.2 : 1)
      const x = clamp(fish.x + r * cos(i * 2.4), -boundX, boundX)
      const z = clamp(fish.z + r * sin(i * 2.4), -boundZ, boundZ)
      const low = clearance(fish, x, z, fish.yaw, habitat)
      const y = clamp(fish.y, low, top)
      let score = Math.hypot(x - fish.x, z - fish.z, y - fish.y) + max(0, low - top) * 10
      for (const other of placed) {
        const gap = 0.39 * (fish.size + other.size)
        score += max(0, gap - Math.hypot(x - other.x, y - other.y, z - other.z)) * 6
      }
      if (score < best) {
        best = score
        site = { x, y, z }
      }
      if (score < 0.0001) break
    }
    Object.assign(fish, site)
    fish.settled = true
    placed.push(fish)
  }
}

// 仅受困时探测一圈可游距离，按整条鱼的净空判定。前方无空间转身时先倒水。
function findExit(fish: Swimmer, habitat: HabitatMap) {
  const top = H - 0.33 * fish.size,
    reach = max(0.38, fish.size * 1.35)
  let best = -Infinity,
    course = fish.yaw + PI,
    level = fish.y,
    back = 0
  for (let i = 0; i < 24; i++) {
    const yaw = fish.yaw + (i * PI) / 12,
      dx = cos(yaw),
      dz = sin(yaw)
    const turn = wrap(yaw - fish.yaw)
    let run = 0,
      low = fish.y,
      tailRoom = 0
    for (let k = 1; k <= 18; k++) {
      const d = (reach * k) / 18,
        x = fish.x + dx * d,
        z = fish.z + dz * d
      if (
        abs(x) > HALF_WIDTH - fish.size * (0.17 + 0.38 * abs(dx)) ||
        abs(z) > HALF_DEPTH - fish.size * (0.17 + 0.38 * abs(dz))
      )
        break
      const floor = clearance(fish, x, z, yaw, habitat)
      if (floor > top || floor > fish.y + 0.07 + d * 0.56) break
      if (i === 12 && floor <= fish.y + 0.01) tailRoom = d
      run = d
      low = max(low, floor)
    }
    if (!run) continue
    let tight = false
    for (let k = 1; k <= 6; k++) {
      const a = fish.yaw + (turn * k) / 6
      if (clearance(fish, fish.x, fish.z, a, habitat) > fish.y + 0.06) {
        tight = true
        break
      }
    }
    const reverse = tight && tailRoom > 0.08
    const score = run - (low - fish.y) * 0.55 - 0.025 * abs(turn) - (tight && !reverse ? 0.4 : 0)
    if (score > best) {
      best = score
      course = yaw
      level = min(top, low + 0.05)
      // 退到鱼身能掉头的位置，无法调头时走完可倒退的安全距离再重新判断。
      back = 0
      if (reverse) {
        const rate = min(0.14, fish.cruise * 0.5)
        let distance = tailRoom
        for (let d = 0.06; d <= tailRoom; d += 0.025) {
          const x = fish.x + dx * d,
            z = fish.z + dz * d
          if (abs(x) > HALF_WIDTH - 0.61 * fish.size || abs(z) > HALF_DEPTH - 0.61 * fish.size) continue
          let room = true
          for (let j = 0; j < 12; j++)
            if (clearance(fish, x, z, fish.yaw + (j * PI) / 12, habitat) > fish.y + 0.03) {
              room = false
              break
            }
          if (room) {
            distance = d
            break
          }
        }
        back = distance / rate
      }
    }
  }
  fish.meal = null
  fish.chase = fish.burstBites = fish.burstTime = 0
  fish.course = course
  fish.level = best === -Infinity ? min(top, fish.y + 0.3) : level
  fish.backFor = back
  fish.escapeFor = 1.85 + back
  fish.nextChoice = fish.escapeFor + 0.25
  fish.wait = max(fish.wait ?? 0, fish.escapeFor)
  fish.confinedFor = fish.blockedFor = 0
}

function advance(fish: Swimmer, dt: number, habitat: HabitatMap) {
  // 追食时鱼需要快速把嘴对准小颗粒，远距离加速仍受交通探测限制。
  // 受惊时转弯和提速都大幅放宽，保证瞬间炸开。
  const panicking = (fish.panicFor ?? 0) > 0
  const maxRate = fish.meal
    ? fish.small
      ? 4.2
      : 3.35
    : panicking
      ? fish.small
        ? 5.2
        : 4
      : fish.small
        ? 3.15
        : 2.15
  const urgency = fish.yieldUrgency
  const limit = blend(maxRate, 8, urgency)
  const turn = clamp(fish.desiredTurn * blend(2.35, 8, urgency), -limit, limit)
  const response = fish.meal ? 8 : panicking ? 9.5 : fish.small ? 7 : 5.2
  fish.turn = blend(fish.turn, turn, 1 - Math.exp(-dt * (response + 12 * urgency)))
  fish.biteStretch = blend(
    fish.biteStretch ?? 0,
    fish.meal ? (fish.biteStretchTarget ?? 0) : 0,
    1 - Math.exp(-dt * (fish.meal ? 18 : 8)),
  )
  fish.peck = blend(fish.peck ?? 0, fish.meal ? (fish.peckTarget ?? 0) : 0, 1 - Math.exp(-dt * 28))
  // 临界阻尼的解析解。目标每 50ms 刷新，保留角速度让起步、反向和收尾都连续。
  const previousPitch = fish.pitch
  const rate = fish.meal ? (fish.meal.state === 'sinking' ? 8 : 10) : fish.small ? 6.3 : 4.9
  const error = previousPitch - fish.desiredPitch
  const velocity = fish.pitchVelocity ?? 0
  const slope = velocity + rate * error
  const decay = Math.exp(-rate * dt)
  fish.pitch = fish.desiredPitch + (error + slope * dt) * decay
  fish.pitchVelocity = (velocity - rate * slope * dt) * decay
  const speedRate = fish.meal
    ? fish.speed > fish.desiredSpeed
      ? 5.5
      : 8
    : fish.speed > fish.desiredSpeed
      ? 3.8
      : panicking
        ? 7.5
        : 2.1
  const nibbling = burstOf(fish) && fish.meal && fish.desiredSpeed < fish.cruise
  fish.speed = blend(
    fish.speed,
    fish.desiredSpeed,
    1 - Math.exp(-dt * (nibbling || fish.holdStation ? 16 : speedRate)),
  )
  const previousYaw = fish.yaw
  fish.yaw = wrap(fish.yaw + dt * fish.turn)
  const dx = cos(fish.yaw),
    dz = sin(fish.yaw)
  // 俯仰绕眼后方转动，平移补偿写入实际鱼心，让鱼唇、避障和画面保持同步。
  const pivot = 0.29 * fish.size
  const pivotY = pivot * (sin(previousPitch) - sin(fish.pitch))
  let step = dt * fish.speed * cos(fish.pitch) + pivot * (cos(previousPitch) - cos(fish.pitch))
  if (fish.backFor > 0) step = -dt * min(0.14, fish.cruise * 0.5)
  if (nibbling) {
    // 胸鳍制动，必要时小幅倒水，使下一口仍在嘴前。所有位移继续走净空检查。
    const lips = mouth(fish)
    const remaining = (fish.meal.x - lips.x) * dx + (fish.meal.z - lips.z) * dz
    step = min(step, dt * clamp(remaining * 4, -0.105, 0.24))
  }
  if (fish.meal && fish.peck > 0.12) {
    // 啄食阶段给一个瞬时前突，避免鱼唇和颗粒都在移动时擦肩而过。
    // 前突仍经过下面的硬景净空检查，不会穿过石头。
    step += dt * 0.52 * clamp(fish.peck, 0, 1)
  }
  const xBound = HALF_WIDTH - fish.size * (0.17 + 0.38 * abs(dx))
  const zBound = HALF_DEPTH - fish.size * (0.17 + 0.38 * abs(dz))
  const previousX = fish.x,
    previousZ = fish.z
  const x = clamp(fish.x + dx * step, -xBound, xBound)
  const z = clamp(fish.z + dz * step, -zBound, zBound)
  // 近身保险只负责最后一小段，在陡壁前减速，限制每步可爬升的高度。
  // 俯仰有惯性，最后几帧仍可能继续靠近砂面或水面。按当前嘴尖补足净空。
  const lipHeight = 0.467 * fish.size * sin(fish.pitch)
  const low = clearance(fish, x, z, fish.yaw, habitat, lipHeight)
  const top = H - max(0.33 * fish.size, lipHeight + 0.004)
  if (low <= fish.y + dt * 0.32 && low <= top) {
    fish.x = x
    fish.z = z
  } else {
    fish.speed *= Math.exp(-dt * 4)
    if (low > top && clearance(fish, previousX, previousZ, fish.yaw, habitat, lipHeight) > top) {
      fish.yaw = previousYaw
      fish.turn *= Math.exp(-dt * 8)
    }
  }
  // 无法越过的高墙不能被当作脚下地面，避免下限反超水面后瞬移。
  const floor = low <= top ? low : clearance(fish, fish.x, fish.z, fish.yaw, habitat, lipHeight)
  fish.y = clamp(
    fish.y + pivotY + dt * fish.speed * sin(fish.pitch),
    min(floor, fish.y + dt * 0.32, top),
    top,
  )
  const moved = hypot(fish.x - previousX, fish.z - previousZ)
  const expected = dt * max(fish.desiredSpeed ?? 0, fish.cruise * 0.5)
  const exempt =
    fish.holdStation || fish.biteLock > 0 || fish.swallow > 0 || fish.escapeFor > 0 || panicking
  const radius = min(0.22, max(0.105, 0.46 * fish.size), fish.cruise * 0.65)
  if (
    exempt ||
    (fish.x - fish.progressX) ** 2 + (fish.y - fish.progressY) ** 2 + (fish.z - fish.progressZ) ** 2 >
      radius ** 2
  ) {
    fish.progressX = fish.x
    fish.progressY = fish.y
    fish.progressZ = fish.z
    fish.confinedFor = 0
  } else fish.confinedFor += dt
  fish.blockedFor = exempt
    ? 0
    : moved < expected * 0.12
      ? fish.blockedFor + dt
      : max(0, fish.blockedFor - dt * 2)
  if (fish.blockedFor >= recovery.fishBlockedSeconds || fish.confinedFor >= recovery.fishConfinedSeconds)
    findExit(fish, habitat)
  fish.phase +=
    dt *
    ((fish.small ? 5.4 : 3.1) +
      ((fish.small ? 11.6 : 6.7) * fish.speed) / fish.cruise +
      1.54 * abs(fish.turn))
}

// 每组鱼单独计时，换组或清空后原来的记录可自动回收。
const nextSense = new WeakMap<Swimmer[], number>()
export function stepSchool(group: Swimmer[], dt: number, habitat: HabitatMap) {
  if (dt <= 0) return
  // 每秒约 20 次同步决策，渲染帧之间持续推进转弯、摆尾和速度。
  if (!group.length) return
  const next = (nextSense.get(group) ?? dt) - dt
  if (next <= 1e-8) {
    for (const fish of group) sense(fish, group)
    // 发现食物即改变航向和速度。reaction 只保留为吞咽判定的兼容字段，
    // 不再让鱼在目标前原地等待。
    for (const fish of group) steer(fish, habitat, fish.meal && !fish.full ? fish.meal : null)
    nextSense.set(group, 0.05 + max(-0.025, next))
  } else nextSense.set(group, next)
  for (const fish of group) wander(fish, dt)
  for (const fish of group) advance(fish, dt, habitat)
}
