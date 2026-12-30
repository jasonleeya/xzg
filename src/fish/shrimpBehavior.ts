import { Group, Matrix4, Quaternion, Vector3, MathUtils } from 'three'
import { feed } from '../config.ts'
import { H, time } from '../water/optics.ts'
import type { HabitatMap } from '../aquascape/habitat.ts'
import { swayShrimpPoint, type ShrimpPoint, type ShrimpHabitat } from '../aquascape/shrimpHabitat.ts'
import { releaseFood, type Grazer, type Pellet } from './feeding.ts'
import { attachFishAttributes, type FishAttributes } from './fishAttributes.ts'
import { limitX, limitZ, openSand, walkPath, walkable } from './shrimpPaths.ts'
import type { ShrimpPose } from './shrimpMotion.ts'
import type { Swimmer } from './swimming.ts'

const { PI, abs, hypot, sin, cos, atan2, min, max } = Math
const { clamp, damp } = MathUtils
const cfg = feed.shrimp
const up = new Vector3(0, 1, 0),
  forward = new Vector3(),
  side = new Vector3(),
  normal = new Vector3()
const rot = new Quaternion(),
  basis = new Matrix4(),
  a = new Vector3(),
  b = new Vector3()
const delta = (a: number, b: number) => atan2(sin(b - a), cos(b - a))
type Site = { x: number; z: number }
const distance = (a: Site, b: Site) => hypot(a.x - b.x, a.z - b.z)
type Mode =
  | 'walk'
  | 'hide'
  | 'rest'
  | 'climb'
  | 'perch'
  | 'pursue'
  | 'carry'
  | 'eat'
  | 'escape'
  | 'land'
  | 'swim'

// position 是步足基面中心，局部 X 沿虾头，Y 指向背甲。状态不写入造景存档。
export class Shrimp extends Group implements Grazer {
  readonly pose: ShrimpPose = {
    clock: 0,
    stride: 0,
    walk: 0,
    swim: 0,
    hold: 0,
    eat: 0,
    graze: 0,
    groom: 0,
    curl: 0,
  }
  animatePose?: (pose: ShrimpPose) => void
  declare satiety: number
  declare attributes: Partial<FishAttributes>
  target: Pellet | null = null
  eatingFor = 0
  eatFor = 0
  digest = 0
  bites = 0
  full = false
  landed = true
  fleeing = false
  readonly grip = new Vector3()
  readonly reach = 0.015
  forwardX = 1
  forwardZ = 0
  mouthOffset: number
  heading: number
  mode: Mode = 'rest'
  private h: ShrimpHabitat
  private rng: number
  private age = 0
  private until = 0
  private safeFor = 0
  private checkFish = 0
  private speed = 0
  private crawl: number
  private route: Site[] = []
  private shelter?: ShrimpPoint
  private climb?: ShrimpPoint[]
  private segment = 0
  private progress = 0
  private pendingHide = false
  private climbNext = false
  private placed = false
  private escapeX = 0
  private escapeZ = 0
  private readonly before = new Vector3()
  private readonly swimGoal = new Vector3()
  private readonly floorNormal = new Vector3()
  private readonly lastDir = new Vector3(1, 0, 0)
  private readonly lastNormal = new Vector3(0, 1, 0)
  constructor(readonly ordinal: number) {
    super()
    this.name = 'CherryShrimp_' + ordinal
    this.rng = ((ordinal + 1) * 1327217885) >>> 0
    const size = 0.119 + this.random() * 0.025
    this.scale.setScalar(size)
    this.mouthOffset = size * 0.375
    this.crawl = cfg.crawlSpeed * (0.88 + 0.28 * this.random())
    this.heading = ordinal * 2.39996 + 0.83
    this.pose.clock = 11 * this.random()
    this.pose.stride = PI * 2 * this.random()
    this.position.set(1.41 * sin(ordinal * 2.4), 0, 0.43 + 0.15 * cos(ordinal * 3.1))
    attachFishAttributes(this)
  }
  private random() {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0
    return this.rng / 4294967296
  }
  get activity() {
    switch (this.mode) {
      case 'escape':
        return '卷腹逃离'
      case 'carry':
        return '抱食下潜'
      case 'eat':
        return '夹食中'
      case 'pursue':
        return this.landed ? '靠近饲料' : '游起接食'
      case 'swim':
        return '短游'
      case 'land':
        return '下潜落脚'
      case 'walk':
        return this.shelter ? '寻找隐蔽处' : '爬行'
      case 'climb':
        return this.climb?.[1].kind === 'plant' ? '攀爬水草' : '攀爬造景'
      case 'hide':
        return this.pose.groom > 0.5 ? '藏身梳理' : this.pose.graze > 0.5 ? '隐蔽刮食' : '躲藏'
      default:
        return this.pose.groom > 0.5 ? '梳理触角' : this.pose.graze > 0.5 ? '刮食' : '停歇'
    }
  }
  private enter(mode: Mode, seconds = 0) {
    this.mode = mode
    this.age = 0
    this.until = seconds
  }
  setHabitat(map: HabitatMap, others: Shrimp[]) {
    this.h = map.shrimp ?? {
      ground: map.surface ?? map.floor,
      blocked: () => false,
      climbs: [],
      shelters: [],
    }
    const h = this.h,
      p = this.position
    this.route = []
    this.climb = this.shelter = undefined
    this.pendingHide = false
    // 初次布置让部分个体隐蔽，另一些沿可见的前景开始探索。之后只在造景变化时重新落脚。
    const first = !this.placed && !!map.shrimp
    if (first && this.ordinal % 3 !== 0 && h.shelters.length) {
      const available = h.shelters.filter(
        (t) =>
          openSand(h, t.x, t.z) && others.every((s) => s === this || distance(s.position, t) > 0.12),
      )
      const site = available[Math.floor(this.random() * available.length)]
      if (site) {
        p.set(site.x, site.y, site.z)
        this.shelter = site
      }
    }
    if (!openSand(h, p.x, p.z)) {
      for (let i = 1; i < 500; i++) {
        const r = 0.039 * Math.sqrt(i) * (i > 120 ? 2.5 : 1)
        const x = p.x + r * cos(2.4 * i),
          z = p.z + r * sin(2.4 * i)
        if (openSand(h, x, z)) {
          p.set(x, 0, z)
          break
        }
      }
    }
    if (map.shrimp) this.placed = true
    p.y = h.ground(p.x, p.z)
    this.landed = true
    this.fleeing = false
    this.speed = 0
    this.climbNext = this.ordinal % 3 === 0
    this.pendingHide = !this.shelter && !this.climbNext
    this.enter(
      this.shelter ? 'hide' : 'rest',
      this.shelter ? 5 + this.random() * 23 : 0.5 + this.random() * 1.5,
    )
    this.onSand(1)
    this.locateGrip()
  }
  private choose(others: Shrimp[]) {
    const h = this.h,
      p = this.position
    const hide = this.pendingHide && h.shelters.length > 0
    this.pendingHide = false
    this.shelter = undefined
    this.climb = undefined
    const climb = !hide && h.climbs.length && (this.climbNext || this.random() < 0.57)
    this.climbNext = false
    const choices = hide ? h.shelters : climb ? h.climbs.map((path) => path[0]) : []
    if (choices.length) {
      const ranked = choices
        .map((spot, i) => {
          const d = distance(p, spot)
          // 更爱水草与悬挑下的空隙；避免一群虾堆在同一处。
          const preference = hide && spot.kind === 'base' ? 0.17 : 0
          const busy = others.some(
            (s) =>
              s !== this &&
              (distance(s.position, spot) < 0.1 || s.shelter === spot || s.climb?.[0] === spot),
          )
          return { spot, i, score: d + preference + (busy ? 0.42 : 0) + this.random() * 0.33 }
        })
        .sort((a, b) => a.score - b.score)
      for (const { spot, i } of ranked.slice(0, 10)) {
        const path = walkPath(h, p, spot)
        if (!path) continue
        this.route = path
        if (hide) this.shelter = spot
        else this.climb = h.climbs[i]
        this.enter('walk')
        return
      }
    }
    // 在附近短暂移动，偶尔以泳足换个落脚点。
    this.pendingHide = true
    for (let i = 0; i < 12; i++) {
      const yaw = this.heading + (this.random() - 0.5) * (i < 4 ? 2.1 : 6.28)
      const r = 0.09 + this.random() * 0.21
      const to = { x: p.x + r * cos(yaw), z: p.z + r * sin(yaw) }
      if (!walkable(h, p, to)) continue
      if (this.random() < 0.2) {
        this.swimGoal.set(to.x, h.ground(to.x, to.z) + 0.09 + 0.1 * this.random(), to.z)
        this.enter('swim', 1.35)
        this.landed = false
      } else {
        this.route = [to]
        this.enter('walk')
      }
      return
    }
    this.enter('rest', 1.5)
  }
  // 先求足下的切平面，再对姿态插值；从水平砂面过渡到竖直树干时不会整只弹起。
  private orient(dir: Vector3, n: Vector3, dt: number) {
    normal.copy(n).normalize()
    side.crossVectors(dir, normal)
    if (side.lengthSq() < 1e-7) return
    side.normalize()
    forward.crossVectors(normal, side).normalize()
    rot.setFromRotationMatrix(basis.makeBasis(forward, normal, side))
    this.quaternion.slerp(rot, 1 - Math.exp(-dt * 16))
  }
  private onSand(dt: number) {
    const { x, z } = this.position,
      g = this.h.ground,
      r = 0.031
    this.position.y = g(x, z)
    this.floorNormal.set(g(x - r, z) - g(x + r, z), r * 2, g(x, z - r) - g(x, z + r)).normalize()
    this.orient(a.set(cos(this.heading), 0, sin(this.heading)), this.floorNormal, dt)
  }
  private turn(yaw: number, dt: number, rate = 3.5) {
    this.heading += clamp(delta(this.heading, yaw), -rate * dt, rate * dt)
  }
  private walk(to: Site, speed: number, dt: number) {
    const p = this.position,
      dx = to.x - p.x,
      dz = to.z - p.z,
      d = hypot(dx, dz)
    const angle = d > 1e-6 ? atan2(dz, dx) : this.heading
    this.turn(angle, dt)
    const align = max(0, cos(delta(this.heading, angle))) ** 4
    this.speed = damp(this.speed, speed * align, 9, dt)
    const step = min(d, this.speed * dt * align)
    if (d > 1e-6) {
      p.x += (dx * step) / d
      p.z += (dz * step) / d
    }
    this.onSand(dt)
    return d - step < 0.002
  }
  private roam(dt: number) {
    if (!this.walk(this.route[0], this.crawl * (0.9 + 0.15 * sin(this.pose.clock * 2.7)), dt)) return
    this.route.shift()
    if (this.route.length) return
    this.speed = 0
    if (this.shelter) {
      const [lo, hi] = cfg.shelterSeconds
      this.enter('hide', lo + (hi - lo) * this.random())
    } else if (this.climb) {
      this.segment = 0
      this.progress = 0
      this.enter('climb')
    } else this.enter('rest', 1.2 + this.random() * 3)
  }
  private ascend(dt: number) {
    const path = this.climb!
    if (this.mode === 'climb') {
      let travel = this.crawl * dt * 1.25
      while (this.segment < path.length - 1) {
        const v = path[this.segment],
          w = path[this.segment + 1]
        const length = max(1e-6, hypot(w.x - v.x, w.y - v.y, w.z - v.z))
        const left = (1 - this.progress) * length
        if (travel < left) {
          this.progress += travel / length
          break
        }
        travel -= left
        if (this.segment === path.length - 2) {
          this.enter('perch', 2.5 + this.random() * 4)
          this.progress = 1
          break
        }
        this.segment++
        this.progress = 0
      }
    }
    const v = path[this.segment],
      w = path[this.segment + 1],
      u = this.progress
    swayShrimpPoint(v, time.value, a)
    swayShrimpPoint(w, time.value, b)
    this.position.lerpVectors(a, b, u)
    this.lastDir.subVectors(b, a).normalize()
    this.lastNormal
      .set(v.nx + (w.nx - v.nx) * u, v.ny + (w.ny - v.ny) * u, v.nz + (w.nz - v.nz) * u)
      .normalize()
    this.orient(this.lastDir, this.lastNormal, dt)
    if (hypot(this.lastDir.x, this.lastDir.z) > 0.1) this.heading = atan2(this.lastDir.z, this.lastDir.x)
    if (this.mode === 'perch' && this.age > this.until) {
      // 从叶尖或石顶蹬离，向原来的砂面方向自由下潜。
      const base = path[0],
        p = this.position
      this.swimGoal.set(base.x, min(H - 0.085, max(p.y + 0.08, base.y + 0.15)), base.z)
      this.climb = undefined
      this.landed = false
      this.enter('swim', 1.65)
    }
  }
  // 身体在脚底上方，硬景检测要留出背甲的净空。低草不进入实心体积。
  private fly(x: number, y: number, z: number, dt: number) {
    const p = this.position,
      h = this.h
    x = clamp(x, -limitX, limitX)
    z = clamp(z, -limitZ, limitZ)
    y = clamp(y, h.ground(x, z), H - 0.073)
    if (!h.blocked(x, y + 0.035, z, 0.021) && !h.blocked(x, y + 0.007, z, 0.006)) {
      p.set(x, y, z)
      return true
    }
    // 陡面出发时脚底会落在体素边界内。沿表面法线或周围最近的开阔方向蹬离。
    if (h.blocked(p.x, p.y + 0.035, p.z, 0.021) || h.blocked(p.x, p.y + 0.007, p.z, 0.006)) {
      for (let i = -1; i < 13; i++) {
        const angle = this.heading + 2.4 * i
        const n =
          i === -1
            ? this.lastNormal
            : a.set(0.9 * cos(angle), i % 3 === 0 ? 1 : 0.34, 0.9 * sin(angle)).normalize()
        const tx = p.x + n.x * 0.046,
          ty = p.y + n.y * 0.046,
          tz = p.z + n.z * 0.046
        if (
          abs(tx) > limitX ||
          abs(tz) > limitZ ||
          ty <= h.ground(tx, tz) ||
          ty >= H - 0.07 ||
          h.blocked(tx, ty + 0.032, tz, 0.024) ||
          h.blocked(tx, ty + 0.006, tz, 0.006)
        )
          continue
        p.addScaledVector(n, dt * 0.24)
        return false
      }
    }
    // 上方有遮挡时可沿着洞底退出，迎面碰壁时先上浮。
    if (!h.blocked(x, p.y + 0.034, z, 0.022) && !h.blocked(x, p.y + 0.008, z, 0.006)) {
      p.x = x
      p.z = z
    } else if (p.y < H - 0.08 && !h.blocked(p.x, p.y + 0.045, p.z, 0.023)) {
      p.y += 0.19 * dt
    }
    return false
  }
  private swimToward(goal: Vector3, dt: number) {
    const p = this.position
    const dx = goal.x - p.x,
      dy = goal.y - p.y,
      dz = goal.z - p.z,
      d = hypot(dx, dz)
    const len = hypot(d, dy)
    if (d > 0.004) this.turn(atan2(dz, dx), dt, 5.4)
    this.speed = damp(this.speed, min(cfg.swimSpeed, len * 5), 8, dt)
    const step = min(this.speed * dt, len)
    const t = step / max(0.00001, len)
    this.fly(p.x + dx * t, p.y + dy * t, p.z + dz * t, dt)
    const pitch = clamp(dy / max(d, 0.04), -0.55, 0.63) * min(1, len / 0.14)
    this.orient(a.set(cos(this.heading), pitch, sin(this.heading)), up, dt)
    return len < 0.02
  }
  private land(dt: number, carrying: boolean) {
    const p = this.position,
      h = this.h
    const bed = h.ground(p.x, p.z)
    // 有石面时由上往下落在石面；在下方的洞里仍按实际可用空间落脚。
    const next = max(bed, p.y - dt * min(0.235, 0.048 + max(0, p.y - bed) * 1.65))
    if (
      next <= bed + 0.0005 ||
      h.blocked(p.x, next + 0.003, p.z, 0.004) ||
      h.blocked(p.x, next + 0.035, p.z, 0.021)
    ) {
      this.landed = true
      this.speed = 0
      if (next <= bed + 0.0005) p.y = bed
      if (carrying) this.enter('eat')
      else if (p.y > bed + 0.02) this.enter('perch', 1.2 + this.random() * 2)
      else this.enter('rest', 0.5 + this.random())
      if (!carrying) this.pendingHide = true
    } else p.y = next
    this.orient(a.set(cos(this.heading), this.landed ? 0 : -0.18, sin(this.heading)), up, dt)
  }
  private pursue(food: Pellet, dt: number) {
    if (this.mode !== 'pursue') {
      this.enter('pursue')
      this.shelter = undefined
      this.climb = undefined
      this.route = []
      this.pendingHide = true
    }
    const p = this.position,
      h = this.h,
      d = distance(p, food)
    if (this.age > 9 || d > 1.2) {
      releaseFood(this)
      this.digest = 1.8
      this.enter('land')
      this.landed = false
      return
    }
    // 食物很近时固定朝向，允许后退半步把螯对准，避免在目标正下方绕圈。
    const yaw = d > this.mouthOffset * 0.65 ? atan2(food.z - p.z, food.x - p.x) : this.heading
    this.turn(yaw, dt, 4.8)
    const dx = cos(this.heading),
      dz = sin(this.heading)
    const goal = this.swimGoal
    goal.set(
      clamp(food.x - dx * this.mouthOffset, -limitX, limitX),
      food.y - (0.0043 * this.scale.x) / 0.032,
      clamp(food.z - dz * this.mouthOffset, -limitZ, limitZ),
    )
    const bed = h.ground(goal.x, goal.z)
    goal.y = max(bed, goal.y)
    if (
      this.landed &&
      goal.y < bed + 0.02 &&
      abs(p.y - h.ground(p.x, p.z)) < 0.02 &&
      walkable(h, p, goal)
    ) {
      const l = distance(goal, p)
      const step = min(1, (dt * cfg.dartSpeed) / max(0.001, l)) * max(0.1, cos(delta(this.heading, yaw)))
      p.x += (goal.x - p.x) * step
      p.z += (goal.z - p.z) * step
      this.onSand(dt)
    } else {
      this.landed = false
      // 提前跨过障碍，再降低高度。高处觅食时仍保持头朝向颗粒。
      if (d > 0.09) {
        const ahead = min(0.14 / d, 0.85),
          x = p.x + (food.x - p.x) * ahead,
          z = p.z + (food.z - p.z) * ahead
        if (h.blocked(x, p.y + 0.032, z, 0.03)) goal.y = max(p.y + 0.15, goal.y)
      }
      const len = p.distanceTo(goal)
      const t = min(1, (min(len * 6, cfg.swimSpeed) * dt) / max(len, 0.0001))
      this.fly(p.x + (goal.x - p.x) * t, p.y + (goal.y - p.y) * t, p.z + (goal.z - p.z) * t, dt)
      const pitch = clamp((goal.y - p.y) * 3.7, -0.5, 0.65)
      this.orient(a.set(dx, pitch, dz), up, dt)
    }
  }
  private locateGrip() {
    const k = this.scale.x / 0.032
    const beat = this.pose.eat * sin(this.pose.clock * 13)
    this.grip
      .set((0.012 - 0.00045 * beat) * k, (0.0043 + 0.00045 * beat) * k, 0)
      .applyQuaternion(this.quaternion)
      .add(this.position)
    this.forwardX = cos(this.heading)
    this.forwardZ = sin(this.heading)
  }
  startle(x: number, z: number) {
    if (this.fleeing) return
    releaseFood(this)
    this.climb = this.shelter = undefined
    this.route = []
    this.fleeing = true
    this.landed = false
    this.pendingHide = true
    this.safeFor = 5 + 3 * this.random()
    // 先收腹向尾侧弹开，方向略偏离刺激源，避免原地掉头。
    const away = atan2(this.position.z - z, this.position.x - x)
    const back = this.heading + PI
    const direction = back + clamp(delta(back, away), -1.05, 1.05)
    this.escapeX = cos(direction)
    this.escapeZ = sin(direction)
    this.enter('escape', 0.6)
  }
  private escape(dt: number) {
    const t = this.age,
      p = this.position
    const burst = clamp((t - 0.035) / 0.045, 0, 1) * Math.exp(-max(0, t - 0.09) * 6)
    this.pose.curl = clamp((t - 0.035) / 0.08, 0, 1) * Math.exp(-max(0, t - 0.125) * 7.6)
    const lift = t < 0.13 ? 0.46 : 0.095
    this.fly(
      p.x + this.escapeX * burst * 1.28 * dt,
      p.y + lift * dt,
      p.z + this.escapeZ * burst * 1.28 * dt,
      dt,
    )
    this.orient(a.set(cos(this.heading), -0.28 * burst, sin(this.heading)), up, dt)
    if (t >= this.until) {
      this.fleeing = false
      this.digest = max(0.85, this.digest)
      this.enter('land')
    }
  }
  private alarm(group: Swimmer[], dt: number) {
    this.safeFor -= dt
    this.checkFish -= dt
    if (this.safeFor > 0 || this.checkFish > 0 || this.mode === 'hide') return
    this.checkFish = 0.12
    for (const f of group) {
      if (f.small || f.speed < f.cruise * 0.82) continue
      const x = this.position.x - f.x,
        z = this.position.z - f.z
      const approach = x * cos(f.yaw) + z * sin(f.yaw)
      if (approach < 0.13 * f.size) continue
      const nose = 0.44 * f.size
      if (
        hypot(
          x - nose * cos(f.yaw),
          this.position.y + 0.036 - f.y - nose * sin(f.pitch),
          z - nose * sin(f.yaw),
        ) < 0.125
      ) {
        this.startle(f.x, f.z)
        break
      }
    }
  }
  step(dt: number, others: Shrimp[], fish: Swimmer[]) {
    if (dt <= 0) return
    const p = this.position,
      pose = this.pose
    this.before.copy(p)
    this.age += dt
    pose.clock += dt
    this.alarm(fish, dt)
    const pellet = this.target
    const held = pellet?.heldBy === this
    if (this.fleeing) this.escape(dt)
    else if (held) {
      if (!this.landed) {
        if (this.mode !== 'carry') this.enter('carry')
        this.land(dt, true)
      } else {
        if (this.mode !== 'eat') this.enter('eat')
        if (abs(p.y - this.h.ground(p.x, p.z)) < 0.003) this.onSand(dt)
        else this.orient(a.set(cos(this.heading), 0, sin(this.heading)), up, dt)
      }
    } else if (pellet && !pellet.eaten && !pellet.heldBy) this.pursue(pellet, dt)
    else if (this.mode === 'pursue' || this.mode === 'eat' || this.mode === 'carry') {
      this.landed = false
      this.enter('land')
    } else if (this.mode === 'walk') this.roam(dt)
    else if (this.mode === 'climb' || (this.mode === 'perch' && this.climb)) this.ascend(dt)
    else if (this.mode === 'swim') {
      if (this.swimToward(this.swimGoal, dt) || this.age > this.until) this.enter('land')
    } else if (this.mode === 'land') this.land(dt, false)
    else if (this.mode === 'perch') {
      if (this.age > this.until) {
        this.landed = false
        // 选附近可落脚的砂面，离开石顶时先蹬起。
        let best = Infinity
        for (const spot of this.h.shelters) {
          const score = distance(p, spot)
          if (score < best && openSand(this.h, spot.x, spot.z)) {
            best = score
            this.swimGoal.set(spot.x, min(H - 0.08, p.y + 0.095), spot.z)
          }
        }
        if (!Number.isFinite(best)) this.swimGoal.set(p.x + 0.17, min(H - 0.08, p.y + 0.08), p.z)
        this.enter('swim', clamp(best / 0.26, 0.9, 3))
      }
    } else if (this.age > this.until) this.choose(others)
    const moved = this.before.distanceTo(p)
    const walking =
      this.landed && (this.mode === 'walk' || this.mode === 'climb' || this.mode === 'pursue')
    const resting = this.mode === 'hide' || this.mode === 'rest' || this.mode === 'perch'
    const cleaning = resting && sin(pose.clock * 1.17 + this.ordinal) > 0.86
    pose.stride += 2 * PI * min(4.8 * dt, walking ? moved / ((0.0052 * this.scale.x) / 0.032) : 0)
    pose.walk = damp(pose.walk, walking ? min(1, moved / (dt * 0.025)) : 0, 16, dt)
    pose.swim = damp(pose.swim, this.landed ? 0 : 1, 11, dt)
    pose.hold = damp(pose.hold, held ? 1 : 0, 24, dt)
    pose.foodScale = held ? Math.cbrt(pellet.remaining ?? 1) : 1
    pose.eat = damp(pose.eat, held && this.landed ? 1 : 0, 15, dt)
    pose.groom = damp(pose.groom, cleaning ? 1 : 0, 8, dt)
    pose.graze = damp(pose.graze, resting && !cleaning && sin(pose.clock * 0.81) > -0.51 ? 1 : 0, 11, dt)
    if (!this.fleeing) pose.curl = damp(pose.curl, 0, 18, dt)
    this.locateGrip()
  }
}
