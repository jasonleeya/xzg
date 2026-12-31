import test from 'node:test'
import assert from 'node:assert/strict'
import { createFeeding, ration } from '../src/fish/feeding.ts'
import { Shrimp } from '../src/fish/shrimpBehavior.ts'
import { makeGarden } from '../src/aquascape/garden.ts'
import { initialLayout } from '../src/editor/state.ts'
import { Group, MeshBasicMaterial } from 'three'
import { time } from '../src/water/optics.ts'

const sand = () => 0.19
const tank = {
  surface: sand,
  floor: sand,
  plants: () => 0,
  shrimp: { ground: sand, blocked: () => false, climbs: [], shelters: [] },
}
const dt = 1 / 60

test('实际刮食动作能恢复饱食度，未拦截的下沉粮等落底再吃', () => {
  const s = new Shrimp(0),
    group = [s],
    feeding = createFeeding(undefined, () => 0.8)
  s.setHabitat(tank, group)
  s.until = 120
  const start = s.satiety
  for (let i = 0; i < 1800; i++) {
    s.step(dt, group, [])
    feeding.graze(group, dt, tank)
  }
  assert(s.satiety > start && s.bites === 0)
  const [food] = ration('sinking', 0, 0, () => 0.5, 1)
  Object.assign(food, { x: s.position.x + 0.13, y: 0.66, z: s.position.z - 0.08, rate: 0.12 })
  feeding.add([food])
  for (let i = 0; i < 1100 && !food.eaten; i++) {
    feeding.update([], dt, tank)
    s.step(dt, group, [])
    feeding.graze(group, dt, tank)
    if (food.state === 'sinking') assert.equal(s.target, null)
    assert.equal(s.landed, true)
  }
  assert(food.eaten && s.bites === 1)
})

test('半空拦截下沉粮，抱住时持续可见，落地后逐渐吃完', () => {
  const s = new Shrimp(0),
    group = [s],
    feeding = createFeeding(undefined, () => 0)
  s.setHabitat(tank, group)
  const [food] = ration('sinking', 0, 0, () => 0.5, 1)
  Object.assign(food, { x: s.position.x + 0.19, z: s.position.z - 0.1, y: 0.74, rate: 0.055 })
  feeding.add([food])
  let held = 0,
    landed = 0,
    partial = false,
    complete = 0
  for (let i = 1; i <= 900; i++) {
    feeding.update([], dt, tank)
    s.step(dt, group, [])
    feeding.graze(group, dt)
    if (food.heldBy) {
      assert.equal(food.heldBy, s)
      assert(s.grip.distanceTo(food) < 0.001)
      assert.equal(feeding.pellets.length, 1)
      if (!held) held = i
      if (!s.landed) assert.equal(food.remaining, 1)
      else if (!landed) landed = i
      if (food.remaining < 0.7 && food.remaining > 0.4) partial = true
    }
    if (food.eaten) {
      complete = i
      break
    }
  }
  assert(held > 0 && landed > held + 20)
  assert(partial && complete > landed + 230)
  assert.equal(feeding.eaten, 1)
  assert.equal(s.bites, 1)
  assert.equal(feeding.pellets.length, 0)
})
test('底床拾食中受惊会丢下余粮并卷腹后弹，暂停时姿态保持', () => {
  const s = new Shrimp(0),
    group = [s],
    feeding = createFeeding()
  s.setHabitat(tank, group)
  const [food] = ration('sinking', 0, 0, () => 0.5, 1)
  Object.assign(food, { x: s.position.x + 0.2, z: s.position.z - 0.1, y: 0.202, state: 'resting' })
  feeding.add([food])
  for (let i = 0; i < 260; i++) {
    feeding.update([], dt, tank)
    s.step(dt, group, [])
    feeding.graze(group, dt)
    if (s.eatingFor > 0.4) break
  }
  assert(s.eatingFor > 0.4)
  const start = s.position.clone(),
    initial = s.pose.clock
  s.step(0, group, [])
  assert.equal(initial, s.pose.clock)
  s.startle(start.x + s.forwardX * 0.1, start.z + s.forwardZ * 0.1)
  assert(!food.heldBy && !s.target)
  assert(food.remaining > 0 && food.remaining < 1)
  for (let i = 0; i < 8; i++) s.step(dt, group, [])
  assert(s.pose.curl > 0.7 && s.position.y > start.y + 0.025)
  assert((s.position.x - start.x) * s.forwardX + (s.position.z - start.z) * s.forwardZ < -0.04)
  for (let i = 0; i < 200; i++) s.step(dt, group, [])
  assert(s.landed && !s.fleeing)
})
test('凸岩上能游离或贴着侧壁下行，不能反复原地起落或爬玻璃', () => {
  const garden = makeGarden(new Group(), new MeshBasicMaterial())
  const layout = initialLayout()
  layout.preset = false
  layout.items = [{ kind: 'rock', x: 0, z: 0, size: 1, variant: 2, seed: 101 }]
  garden.update(layout)
  const map = garden.habitat(layout.heights)
  const s = new Shrimp(0),
    group = [s]
  s.setHabitat(map, group)
  s.position.set(0, map.surface(0, 0) + 0.06, 0)
  s.mode = 'land'
  s.landed = false
  let left = false,
    switched = 0,
    prev = ''
  for (let i = 0; i < 25 * 40; i++) {
    const before = s.position.clone()
    s.step(0.025, group, [])
    if (s.mode === 'swim' && prev !== s.mode) switched++
    if (s.landed && s.position.y < map.shrimp.ground(s.position.x, s.position.z) + 0.009) {
      left = true
      break
    }
    assert(before.distanceTo(s.position) < 0.018)
    prev = s.mode
  }
  assert(left && switched < 4, '应能离开石面并回到底床')
  layout.items = []
  garden.update(layout)
  assert.equal(garden.habitat(layout.heights).shrimp.climbs.length, 0)
})

test('实景中的樱花虾会爬高、藏身、梳理和刮食，造景移除后离开旧路线', () => {
  const garden = makeGarden(new Group(), new MeshBasicMaterial())
  const layout = initialLayout()
  garden.update(layout)
  const map = garden.habitat(layout.heights)
  const group = Array.from({ length: 8 }, (_, i) => new Shrimp(i))
  for (const s of group) s.setHabitat(map, group)
  let hidden = 0,
    climbing = 0,
    high = 0,
    groom = false,
    graze = false,
    maxStep = 0
  for (let i = 0; i < 120 * 40; i++) {
    time.value = i / 40
    for (const s of group) {
      const p = s.position.clone()
      s.step(0.025, group, [])
      assert(Math.abs(s.position.x) < 1.8 && Math.abs(s.position.z) < 0.78 && s.position.y < 1.7)
      maxStep = Math.max(maxStep, p.distanceTo(s.position))
      if (s.mode === 'hide') hidden++
      if (s.mode === 'climb') climbing++
      high = Math.max(high, s.position.y - map.shrimp.ground(s.position.x, s.position.z))
      groom ||= s.pose.groom > 0.7
      graze ||= s.pose.graze > 0.7
    }
  }
  assert(high > 0.15 && climbing > 0 && groom && graze)
  assert(hidden > 120 * 40 * group.length * 0.5, '藏身比例 ' + hidden / (120 * 40 * group.length))
  assert(maxStep < 0.04, '最大单步位移 ' + maxStep)
  for (const s of group) {
    s.setHabitat(tank, group)
    assert(s.landed && s.position.y === 0.19)
  }
})
