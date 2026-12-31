import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSwimmer, settle, stepSchool } from '../src/fish/swimming.ts'
import { buildHabitat } from '../src/aquascape/habitat.ts'
import { makeHeights } from '../src/editor/terrain.ts'
import { makeGarden } from '../src/aquascape/garden.ts'
import { initialLayout } from '../src/editor/state.ts'
import { BoxGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial } from 'three'
import { createFeeding, ration, setSatiety, clearCooldown, PELLET_RADIUS } from '../src/fish/feeding.ts'
import { mouth, touchesLips } from '../src/fish/fishMouth.ts'

const tank = { floor: () => 0.15, plants: () => 0 }
const dt = 1 / 60
function fish(x, yaw = 0, seed = 1) {
  const f = createSwimmer({ x, y: 1, z: 0, yaw, seed, size: 0.42, pace: 0.28 })
  f.nextChoice = 10
  return f
}
test('单鱼在开阔区也会加速、滑行和改向，暂停后完全静止', () => {
  const f = fish(-0.72)
  f.nextChoice = 0.35
  const group = [f]
  const speeds = []
  let angle = 0
  for (let i = 0; i < 180; i++) {
    stepSchool(group, dt, tank)
    speeds.push(f.speed)
    angle = Math.max(angle, Math.abs(f.yaw))
  }
  assert(angle > 0.36)
  assert(Math.max(...speeds) - Math.min(...speeds) > 0.08)
  const previous = structuredClone(f)
  stepSchool(group, 0, tank)
  assert.deepEqual(previous, f)
})
test('鱼持续顶在无法通过的硬景前时会换向并释放卡住的进食目标', () => {
  const f = fish(0)
  const meal = { x: 0.8, y: 1.68, z: 0, state: 'floating' }
  f.meal = meal
  const habitat = { floor: () => 2, plants: () => 0 }
  const group = [f]
  for (let i = 0; i < 3 / dt; i++) stepSchool(group, dt, habitat)
  assert.equal(f.meal, null)
  assert(f.wait > 0)
  assert.notEqual(f.course, f.yaw)
})
test('迎面游动时在鱼头接触前转向，保持间距', () => {
  const a = fish(-0.64),
    b = fish(0.64, Math.PI, 2)
  const group = [a, b]
  let margin = 0,
    minGap = Infinity
  for (let i = 0; i < 300; i++) {
    stepSchool(group, dt, tank)
    const gap = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
    if (!margin && Math.abs(a.yaw) > 0.12) margin = gap - 0.42
    minGap = Math.min(minGap, gap)
  }
  assert(margin > 0.24, '预判余量 ' + margin)
  assert(minGap > 0.3, '最小间距 ' + minGap)
})
function koiAndNeons(start, count) {
  const koi = createSwimmer({ x: -0.32, y: 1, z: 0, yaw: 0, size: 0.48, pace: 0.24, seed: 1 })
  const neons = Array.from({ length: count }, (_, i) =>
    createSwimmer({
      x: start + i * 0.045,
      y: i ? 1 + 0.022 * Math.cos(2 * i) : 1,
      z: (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.08,
      yaw: Math.PI,
      size: 0.128,
      small: true,
      pace: 0.35,
      seed: 2 + 0.2 * i,
    }),
  )
  const group = [koi, ...neons]
  for (const f of group) f.nextChoice = 9
  return group
}

test('霓虹灯鱼群近距离迎面通过，锦鲤不因小鱼减速、掉头或上下急摆', () => {
  const group = koiAndNeons(0.08, 12)
  const solo = koiAndNeons(0, 0)
  const [koi] = group
  const [reference] = solo
  let minGap = Infinity
  for (let i = 0; i < 180; i++) {
    stepSchool(group, dt, tank)
    stepSchool(solo, dt, tank)
    assert(Math.abs(koi.y - reference.y) < 0.008)
    assert(Math.abs(koi.pitch - reference.pitch) < 0.04)
    assert(Math.abs(koi.yaw - reference.yaw) < 0.08)
    assert(koi.speed > 0.94 * reference.speed)
    for (const other of group) {
      if (other === koi) continue
      minGap = Math.min(minGap, Math.hypot(koi.x - other.x, koi.y - other.y, koi.z - other.z))
    }
  }
  assert(minGap > 0.16, '小鱼应及时游开，最小中心间距 ' + minGap)
})

test('霓虹灯鱼会提前侧游让路，近距离追食也不会锁死方向', () => {
  for (const feeding of [false, true]) {
    const group = koiAndNeons(0.33, 1)
    const [koi, neon] = group
    group.reverse()
    const meal = { x: -0.04, y: 1, z: 0, state: 'sinking' }
    if (feeding) neon.meal = meal
    let lateral = 0
    for (let i = 0; i < 60; i++) {
      stepSchool(group, dt, tank)
      lateral = Math.max(lateral, Math.abs(neon.z - koi.z))
      if (i === 11) assert(Math.abs(neon.turn) > 0.5, '相遇前应开始侧转')
      assert(Math.hypot(koi.x - neon.x, koi.y - neon.y, koi.z - neon.z) > 0.19)
    }
    assert(lateral > 0.16, '绕行时应留出侧向间距')
    if (feeding) assert.equal(neon.meal, meal)
  }
})

test('高石前主动绕行，低坡前抬头，缸壁前提前转弯', () => {
  function against(f, floor) {
    const group = [f]
    for (let i = 0; i < 78; i++) stepSchool(group, dt, { floor, plants: tank.plants })
    return f
  }
  const rock = against(fish(-0.86), (x, z) => (Math.abs(x) < 0.22 && Math.abs(z) < 0.21 ? 1.49 : 0.15))
  assert(Math.abs(rock.yaw) > 0.3 && rock.x < -0.43, '绕石 ' + rock.yaw + ' ' + rock.x)
  const wall = against(fish(1.05), tank.floor)
  assert(Math.abs(wall.yaw) > 0.29 && wall.x < 1.54)
  const hill = against(fish(-0.86), (x) => (x > -0.22 ? 0.91 : 0.2))
  assert(hill.y > 1.015, '提前上浮 ' + hill.y)
})
test('自放石块和水草取自网格，底砂升高和撤去景物后随之更新', () => {
  const garden = makeGarden(new Group(), new MeshBasicMaterial())
  const layout = initialLayout()
  layout.preset = false
  layout.items = [
    { kind: 'rock', x: 0, z: 0, size: 1.45, seed: 300 },
    { kind: 'red', x: 1, z: 0.35, size: 1, seed: 666 },
  ]
  garden.update(layout)
  const h = garden.habitat(layout.heights)
  assert(h.floor(0, 0) > 0.55)
  assert(h.plants(1, 0.35) > 0.35)
  layout.heights.fill(0.5)
  garden.update(layout)
  const high = garden.habitat(layout.heights)
  assert(high.floor(0, 0) > h.floor(0, 0) + 0.2)
  layout.items = []
  garden.update(layout)
  const clean = garden.habitat(layout.heights)
  assert.equal(clean.floor(0, 0), 0.5)
  assert.equal(clean.plants(1, 0.35), 0)
})
test('拱桥下的空隙可穿行：分层 floor 只统计鱼身高度之下的实心面', () => {
  const heights = makeHeights()
  const material = new MeshBasicMaterial()
  // 合成拱门：两根柱 x=±0.45（0~0.9 高），横梁 y 0.9~1.05。旧的单层
  // 最大值投影会把梁下 0.7 单位的空隙当成实心柱，锦鲤在洞里反复触发脱困。
  const box = (w, h, d, x, y, z) => {
    const geometry = new BoxGeometry(w, h, d)
    geometry.translate(x, y, z)
    geometry.setAttribute(
      'info',
      new Float32BufferAttribute(new Float32Array(geometry.attributes.position.count).fill(1), 1),
    )
    return new Mesh(geometry, material)
  }
  const parts = [
    box(0.14, 0.9, 0.18, -0.45, 0.45, 0),
    box(0.14, 0.9, 0.18, 0.45, 0.45, 0),
    box(1.06, 0.15, 0.18, 0, 0.975, 0),
  ].map((mesh) => ({ mesh }))
  const habitat = buildHabitat(heights, parts)
  const ground = buildHabitat(heights, []).floor(0, 0)
  assert(Math.abs(habitat.floor(0, 0, 0.5) - ground) < 0.03, '梁下查询应返回底砂')
  assert(Math.abs(habitat.floor(0, 0, 0.95) - 0.9) < 0.05, '梁底是独立的一层实心面')
  assert(habitat.floor(0, 0) > 1.0, '无高度查询返回最高实心面（旧语义）')
  // 锦鲤体型从拱门西侧直穿到东侧，全程不触发脱困。
  const koi = createSwimmer({ x: -0.8, y: 0.55, z: 0, yaw: 0, size: 0.48, pace: 0.24, seed: 1 })
  koi.nextChoice = 9
  for (let i = 0; i < 6 / dt; i++) stepSchool([koi], dt, habitat)
  assert(koi.x > 0.5, '锦鲤应从拱下穿过，实际 x=' + koi.x.toFixed(2))
  assert.equal(koi.escapeFor, 0, '穿行期间不应触发脱困')
  material.dispose()
})
test('附近的鱼发现颗粒并吃下，吞咽后暂时停止追食', () => {
  const f = fish(-0.43, 0)
  const group = [f]
  const feeding = createFeeding()
  const crumbs = ration('sinking', 0, 0, () => 0.4).slice(0, 2)
  for (const p of crumbs) Object.assign(p, { x: 0.18, y: 1, z: 0, rate: 0.007 })
  feeding.add(crumbs)
  let elapsed = 0
  for (; elapsed < 4 && !feeding.eaten; elapsed += dt) {
    feeding.update(group, dt, tank)
    stepSchool(group, dt, tank)
  }
  assert.equal(feeding.eaten, 1)
  assert.equal(feeding.pellets.length, 1)
  assert.equal(f.satiety, 16)
  assert.equal(f.attributes.satiety, 16)
  assert(f.swallow > 0)
  assert(f.digest >= 1 && f.digest <= 1.45)
  assert(feeding.add(ration('mixed', f.x, f.z, Math.random, 5)))
  assert.equal(feeding.report(), '已投 7　漂浮 4　下沉 2　落底 0　已吃 1')
  for (let i = 0; i < 55; i++) {
    feeding.update(group, dt, tank)
    stepSchool(group, dt, tank)
    assert(!f.meal)
  }
  assert.equal(feeding.eaten, 1)
  for (let i = 0; i < 120; i++) {
    feeding.update(group, dt, tank)
    stepSchool(group, dt, tank)
    if (f.meal) break
  }
  assert(f.digest >= 0)
})

test('锦鲤连续三口再休息，仍逐粒碰唇并在饱食后停下', () => {
  const f = createSwimmer({ x: -0.68, y: 1, z: 0, yaw: 0, seed: 1, size: 0.48, pace: 0.24 })
  f.id = 'koi'
  f.nextChoice = 9
  const feeding = createFeeding()
  const pile = ration('sinking', 0, 0, () => 0.4, 10)
  for (const p of pile) p.y = 1
  feeding.add(pile)
  const group = [f],
    times = []
  for (let i = 0; i < 60 * 15; i++) {
    feeding.update(group, dt, tank)
    if (feeding.eaten > times.length) times.push(i * dt)
    stepSchool(group, dt, tank)
  }
  assert(times.length >= 4)
  assert(times[1] - times[0] >= 0.23 && times[2] - times[0] < 1)
  assert(times[3] - times[2] >= 1)
  assert.equal(feeding.eaten, f.bites)
  assert(feeding.eaten <= 7)
  if (f.full) assert(!f.meal)
})

test('大鱼转头仰身时，嘴前、脸颊旁的颗粒必须碰到鱼唇才能吃掉', () => {
  const f = fish(-0.22, 1.24)
  Object.assign(f, { size: 0.495, pitch: 0.75, turn: 1.3, phase: 3.7 })
  const contact = mouth(f)
  const feeding = createFeeding()
  const [pellet] = ration('sinking', 0, 0)
  Object.assign(pellet, contact, { rate: 0 })
  pellet.y += 0.065
  f.meal = pellet
  f.reaction = f.chase = 0
  feeding.add([pellet])
  feeding.update([f], dt, tank)
  assert.equal(feeding.eaten, 0)
  assert.equal(f.satiety, 0)
  Object.assign(pellet, contact)
  pellet.x += 0.044
  feeding.update([f], dt, tank)
  assert.equal(feeding.eaten, 0)
  Object.assign(pellet, contact)
  feeding.update([f], dt, tank)
  assert.equal(feeding.eaten, 1)
  assert.equal(f.satiety, 16)
})

test('最大锦鲤既能抵达浮粮也能俯身吃到底粮，入口时鱼唇接触颗粒', () => {
  for (const floating of [true, false]) {
    const feeding = createFeeding()
    const f = fish(-0.75)
    f.size = 0.495
    f.y = f.home = f.level = floating ? 1.35 : 0.5
    const group = [f]
    const [pellet] = ration(floating ? 'floating' : 'sinking', 0, 0, () => 0.5)
    Object.assign(pellet, { x: 0, z: 0, y: floating ? 1.688 : 0.162 })
    feeding.add([pellet])
    for (let i = 0; i < 7 / dt; i++) {
      feeding.update(group, dt, tank)
      if (pellet.eaten) break
      stepSchool(group, dt, tank)
    }
    assert(pellet.eaten, floating ? '浮粮' : '底粮')
    assert(touchesLips(f, pellet, PELLET_RADIUS))
    assert(mouth(f).y >= 0.15 && mouth(f).y <= 1.7)
  }
})

test('沉底鱼粮扩大观察范围后，小鱼会加速俯身并吃到砂面颗粒', () => {
  const feeding = createFeeding()
  const f = createSwimmer({
    x: -0.75,
    y: 1.25,
    z: 0,
    yaw: 0,
    seed: 2,
    size: 0.2,
    pace: 0.28,
    small: true,
  })
  const [pellet] = ration('sinking', 0, 0, () => 0.5)
  Object.assign(pellet, { x: 0, z: 0, y: 0.162, state: 'resting' })
  feeding.add([pellet])
  let peaked = false
  for (let i = 0; i < 12 / dt && !pellet.eaten; i++) {
    feeding.update([f], dt, tank)
    stepSchool([f], dt, tank)
    peaked ||= f.peck > 0.12
  }
  assert(pellet.eaten)
  assert(peaked)
  assert.equal(f.satiety, 35)
  assert.equal(f.attributes.satiety, 35)
})

test('落在石面上的沉底鱼粮可从上方被发现并吃到', () => {
  const feeding = createFeeding()
  const habitat = {
    floor: (x) => (x > -0.2 ? 0.72 : 0.15),
    surface: (x) => (x > -0.2 ? 0.68 : 0.15),
    plants: () => 0,
  }
  const f = createSwimmer({
    x: -0.75,
    y: 1.25,
    z: 0,
    yaw: 0,
    seed: 3,
    size: 0.2,
    pace: 0.28,
    small: true,
  })
  const [pellet] = ration('sinking', 0, 0, () => 0.5)
  Object.assign(pellet, { x: 0, z: 0, y: 0.692, state: 'resting' })
  feeding.add([pellet])
  for (let i = 0; i < 8 / dt && !pellet.eaten; i++) {
    feeding.update([f], dt, habitat)
    stepSchool([f], dt, habitat)
  }
  assert(pellet.eaten)
})

test('追食状态会以更高速度和加速度启动', () => {
  const feeding = createFeeding()
  const f = createSwimmer({ x: -0.5, y: 1, z: 0, yaw: 0, seed: 7, size: 0.2, pace: 0.28, small: true })
  const [pellet] = ration('sinking', 0, 0, () => 0.5)
  Object.assign(pellet, { x: 0.5, z: 0, y: 1, state: 'sinking' })
  feeding.add([pellet])
  const start = f.speed
  for (let i = 0; i < 15; i++) {
    feeding.update([f], dt, tank)
    stepSchool([f], dt, tank)
  }
  assert(f.meal)
  assert(f.speed > f.cruise * 1.6)
  assert(f.speed - start > f.cruise * 0.5)
})

test('饱食、暂停、消耗和重置独立生效，喂饱会停止已锁定的追逐', () => {
  const feeding = createFeeding()
  const f = fish(-0.42)
  const group = [f]
  const [pellet] = ration('sinking', 0, 0)
  pellet.y = 1
  feeding.add([pellet])
  feeding.update(group, dt, tank)
  assert.equal(f.meal, pellet)
  setSatiety(f, 100)
  assert.equal(f.meal, null)
  feeding.update(group, 0, tank)
  assert.equal(f.satiety, 100)
  feeding.update(group, 180, tank)
  assert.equal(f.satiety, 85)
  assert(f.full)
  feeding.update(group, 60, tank)
  assert.equal(f.satiety, 80)
  assert(!f.full)
  setSatiety(f, 0)
  assert.equal(f.attributes.satiety, 0)
  f.small = true
  feeding.clear(group)
  feeding.settings.digest = 0
  const [fresh] = ration('sinking', 0, 0)
  Object.assign(fresh, mouth(f), { rate: 0 })
  feeding.add([fresh])
  for (let i = 0; i < 60 && !fresh.eaten; i++) feeding.update(group, dt, tank)
  assert.equal(f.satiety, 35)
  assert.equal(f.digest, 1)
  feeding.clear(group)
  assert.equal(feeding.report(), '')
  assert.equal(f.swallow, 0)
})

test('清除冷却仍保留一秒下限，暂停不缩短间隔，时间到后可以继续吞食', () => {
  const feeding = createFeeding()
  const f = fish(0)
  const group = [f]
  const batch = ration('sinking', 0, 0, () => 0.25).slice(0, 2)
  for (const p of batch) Object.assign(p, mouth(f), { rate: 0 })
  feeding.add(batch)
  for (let i = 0; i < 60 && !feeding.eaten; i++) feeding.update(group, dt, tank)
  assert.equal(feeding.eaten, 1)
  clearCooldown(f)
  assert.equal(f.digest, 1)
  feeding.update(group, 0, tank)
  assert.equal(f.digest, 1)
  for (let i = 0; i < 59; i++) {
    clearCooldown(f)
    feeding.update(group, dt, tank)
    assert(!f.meal)
  }
  assert.equal(feeding.eaten, 1)
  for (let i = 0; i < 60 && feeding.eaten < 2; i++) feeding.update(group, dt, tank)
  assert.equal(feeding.eaten, 2)
})

test('64 条鱼从拥挤起点入缸，争食和分散时不越界，位置与速度保持有限', () => {
  const group = Array.from({ length: 64 }, (_, i) =>
    createSwimmer({
      x: Math.sin(i) * 1.1,
      z: 0.21 * Math.cos(i),
      y: 0.9 + 0.18 * Math.sin(i * 1.22),
      yaw: 2.4 * i,
      size: i % 3 ? 0.2 : 0.42,
      small: i % 3 !== 0,
      pace: 0.31,
      seed: i + 0.31,
    }),
  )
  const habitat = buildHabitat(makeHeights(), [])
  settle(group, habitat)
  const feeding = createFeeding()
  for (let t = 0; t < 480; t++) {
    if (t < 4) assert(feeding.add(ration('mixed', (t - 1.5) * 0.15, 0.12, () => 0.53)))
    feeding.update(group, 0.025, habitat)
    stepSchool(group, 0.025, habitat)
    for (const f of group) {
      assert(Math.abs(f.x) < 1.8 && Math.abs(f.z) < 0.78 && f.y < 1.7 && f.y > habitat.floor(f.x, f.z))
      assert(f.speed >= 0 && f.speed < 1 && Number.isFinite(f.phase))
    }
  }
})

test('锦鲤吃成堆的底粮，组间休息时贴近砂面，之后还能吃到饱', () => {
  const f = createSwimmer({ x: -0.68, y: 0.46, z: 0, yaw: 0, seed: 1, size: 0.48, pace: 0.24 })
  f.id = 'koi'
  f.nextChoice = 9
  const group = [f],
    feeding = createFeeding()
  const pile = ration('sinking', 0, 0, () => 0.4, 10)
  for (const p of pile) Object.assign(p, { state: 'resting', y: 0.162 })
  feeding.add(pile)
  const times = []
  for (let i = 0; i < 8 / dt && !f.full; i++) {
    const contact = f.meal && touchesLips(f, f.meal, PELLET_RADIUS)
    feeding.update(group, dt, tank)
    if (feeding.eaten > times.length) {
      assert(contact, '唇部接触后才能摄入')
      times.push(i * dt)
    }
    stepSchool(group, dt, tank)
    if (f.holdStation) assert(f.pitch < 0, '在粮堆前休息时保持俯身')
  }
  assert(f.full)
  assert.equal(times.length, 7)
  assert(times[3] - times[2] >= 1 && times[6] - times[5] >= 1)
})
