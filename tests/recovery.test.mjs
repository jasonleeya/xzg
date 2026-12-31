import test from 'node:test'
import assert from 'node:assert/strict'
import { createFeeding, ration } from '../src/fish/feeding.ts'
import { createSwimmer, stepSchool } from '../src/fish/swimming.ts'
import { addFear } from '../src/fish/fishAttributes.ts'
import { fishById, fishSpecies } from '../src/config/fish/index.ts'
import { H } from '../src/water/optics.ts'
import { Shrimp } from '../src/fish/shrimpBehavior.ts'
import { cherry } from '../src/config/index.ts'
import { makeGarden } from '../src/aquascape/garden.ts'
import { initialLayout } from '../src/editor/state.ts'
import { Group, MeshBasicMaterial } from 'three'
const sand = () => 0.19,
  tank = {
    surface: sand,
    floor: sand,
    plants: () => 0,
    shrimp: { ground: sand, blocked: () => false, climbs: [], shelters: [] },
  }
function shrimpAt(x = 0, z = 0, map = tank, cfg = cherry, ordinal = 0) {
  const s = new Shrimp(ordinal, cfg)
  s.setHabitat(map, [s])
  s.position.set(x, map.shrimp.ground(x, z), z)
  s.mode = 'rest'
  s.until = 0
  s.climbNext = s.pendingHide = false
  s.shelter = undefined
  return s
}
const cover = {
  ...tank,
  shrimp: { ...tank.shrimp, shelters: [{ x: 0.1, y: 0.19, z: 0, kind: 'plant' }] },
}
const well = {
  ...tank,
  shrimp: {
    ...tank.shrimp,
    blocked: (x, y, z) => y < 0.39 && Math.hypot(x, z) > 0.018 && Math.hypot(x, z) < 0.105,
  },
}
const garden = makeGarden(new Group(), new MeshBasicMaterial()),
  layout = initialLayout()
garden.update(layout)
const preset = garden.habitat(layout.heights)

const dt = 0.025

test('全部鱼种在窄巷放弃墙后饲料，退出并转向，全程不跃出水面', () => {
  for (const profile of fishSpecies) {
    const size = profile.displayLengthCm / 25
    const fish = createSwimmer({
      x: 0,
      y: 0.9,
      z: 0,
      yaw: 0,
      size,
      pace: profile.small ? 0.32 : 0.23,
      profile,
    })
    fish.nextChoice = 12
    fish.meal = { x: 0.42, y: 0.89, z: 0, state: 'sinking' }
    const tank = {
      floor: (x, z) => (x > size * 0.48 || (x > -0.24 && Math.abs(z) > 0.19 * size) ? 1.66 : 0.15),
      plants: () => 0,
    }
    const group = [fish]
    let maxStep = 0,
      back = false,
      first = -1,
      detour = false
    for (let i = 0; i < 600; i++) {
      let { x, y, z } = fish
      stepSchool(group, 0.025, tank)
      assert(fish.y <= H - 0.33 * size + 1e-6 && fish.y >= 0.15, profile.id)
      maxStep = Math.max(maxStep, Math.hypot(fish.x - x, fish.y - y, fish.z - z))
      back ||= fish.backFor > 0
      detour ||= fish.escapeFor > 0
      if (fish.x < -0.28 && first < 0) first = i / 40
    }
    assert(first >= 0 && first < 10, profile.id)
    assert(back && detour && !fish.meal, profile.id)
    assert(maxStep < 0.025, profile.id)
  }
})
test('预设石脚和四周封闭的小块砂面都能游出，没越过硬景边界', () => {
  for (const s of [shrimpAt(0.6244, 0.0121, preset), shrimpAt(0, 0, well)]) {
    const start = s.position.clone(),
      last = start.clone()
    let rose = false
    for (let i = 0; i < 150; i++) {
      s.step(dt, [s], [])
      assert(s.position.distanceTo(last) < 0.012)
      last.copy(s.position)
      if (s.h === well.shrimp) {
        assert(!well.shrimp.blocked(last.x, last.y + 0.007, last.z))
        if (last.y > 0.39 && Math.hypot(last.x, last.z) < 0.018) rose = true
      }
    }
    if (s.h === well.shrimp) assert(rose)
    assert(Math.hypot(last.x - start.x, last.z - start.z) > 0.1)
  }
})
test('主动巡游平滑离底和落脚，可以中途受惊', () => {
  const s = shrimpAt(0, 0, tank, { ...cherry, cruiseChance: 1 })
  let peak = 0
  s.step(dt, [s], [])
  assert.equal(s.mode, 'cruise')
  for (let i = 0; i < 450 && !s.landed; i++) {
    const last = s.position.clone()
    s.step(dt, [s], [])
    assert(last.distanceTo(s.position) < 0.01)
    peak = Math.max(peak, s.position.y - sand())
  }
  assert(peak > 0.1 && s.landed && Math.hypot(s.position.x, s.position.z) > 0.25)
  assert.equal(s.position.y, sand())
  s.until = 0
  s.step(dt, [s], [])
  assert.equal(s.mode, 'cruise')
  s.startle(s.position.x - 0.09, s.position.z)
  assert(s.fleeing && s.mode === 'escape')
})
test('同样的可选活动，越受惊越常主动寻找藏处，同一藏处停留更久并有上限', () => {
  function count(fear) {
    let n = 0
    for (let i = 0; i < 160; i++) {
      const s = shrimpAt(0, 0, cover, cherry, i)
      s.attributes.fear = fear
      s.step(dt, [s], [])
      if (s.shelter) n++
    }
    return n
  }
  const choices = [0, 25, 50, 75, 100].map(count)
  assert(choices.every((v, i) => !i || v > choices[i - 1]))
  function hide(fear) {
    const s = shrimpAt(0, 0, cover)
    s.pendingHide = true
    s.attributes.fear = fear
    for (let i = 0; i < 200 && s.mode !== 'hide'; i++) s.step(dt, [s], [])
    assert.equal(s.mode, 'hide')
    return s
  }
  const calm = hide(0),
    alert = hide(50),
    afraid = hide(100)
  assert(calm.until >= 30 && calm.until <= 50)
  assert(calm.until < alert.until && alert.until < afraid.until && afraid.until <= 80)
  const initial = afraid.attributes.fear,
    duration = afraid.until
  for (let i = 0; i < 40; i++) afraid.step(dt, [afraid], [])
  assert(
    Math.abs(initial - afraid.attributes.fear - cherry.calmRate * cherry.shelterCalmMultiplier) < 1e-6,
  )
  assert.equal(afraid.until, duration)
  for (let i = 0; i < Math.ceil(duration / dt); i++) afraid.step(dt, [afraid], [])
  assert.notEqual(afraid.mode, 'hide')
})
test('敲击累积惊吓但不重启逃跑，暂停冻结，平静后恢复，个体互不影响', () => {
  const s = shrimpAt(),
    other = shrimpAt()
  s.attributes.boldness = 50
  s.startle(0.03, 0)
  assert.equal(s.attributes.fear, cherry.startleGain)
  s.step(dt, [s], [])
  for (let i = 0; i < 4; i++) s.startle(0.03, 0)
  assert.equal(s.age, dt)
  assert.equal(s.attributes.fear, 100)
  assert.equal(other.attributes.fear, 0)
  assert(s.attributes.stamina < 100 && other.attributes.stamina === 100)
  const copy = { ...s.attributes }
  s.step(0, [s], [])
  assert.deepEqual(s.attributes, copy)
  for (let i = 0; i < 6500; i++) s.step(dt, [s], [])
  assert.equal(s.attributes.fear, 0)
})
function approaching(profile, cm = 2, ordinal = 0) {
  const size = profile.displayLengthCm / 25
  return createSwimmer({
    profile,
    ordinal,
    size,
    x: -size * 0.467 - cm / 25,
    z: 0,
    y: sand() + 0.036,
    yaw: 0,
    pace: 0.17,
  })
}
test('14 个鱼种按鱼嘴至虾身距离判定，普通大鱼不惊虾，小型斗鱼也有威胁', () => {
  for (const profile of fishSpecies) {
    const threshold = { angelfish: 5, betta: 3.5 }[profile.id] ?? 0
    assert.equal(profile.shrimpThreatRangeCm, threshold)
    for (const cm of [0.5, 3, 4, 6]) {
      const s = shrimpAt(),
        f = approaching(profile, cm)
      s.attributes.boldness = 50
      f.speed = f.cruise * 0.4
      s.step(dt, [s], [f])
      assert.equal(s.fleeing, cm < threshold, profile.id + ' ' + cm)
      assert.equal(s.attributes.fear, cm < threshold ? cherry.startleGain * cherry.fishThreatScale : 0)
    }
  }
})
test('遮挡、藏好、背向、倒退、静止和高度差不会吓虾，敲缸仍有效', () => {
  const blocked = { ...tank, shrimp: { ...tank.shrimp, blocked: (x) => x < -0.025 && x > -0.06 } }
  for (const situation of ['wall', 'away', 'back', 'still', 'high', 'hide', 'disabled']) {
    const s = shrimpAt(
      0,
      0,
      situation === 'wall' ? blocked : tank,
      situation === 'disabled' ? { ...cherry, fishThreatScale: 0 } : cherry,
    )
    const f = approaching(fishById.betta)
    if (situation === 'away') {
      f.x = 0.004
    }
    if (situation === 'still') f.speed = 0
    if (situation === 'high') f.y += 0.25
    if (situation === 'back') f.backFor = 1
    if (situation === 'hide') {
      s.mode = 'hide'
      s.until = 30
    }
    s.step(dt, [s], [f])
    assert.equal(s.attributes.fear, 0, situation)
    s.startle(0.1, 0)
    assert(s.fleeing && s.attributes.fear > 0)
  }
})
test('多条威胁鱼同时逼近只受惊一次，单种调试可临时关闭或开启威胁', () => {
  const f = approaching({ ...fishById.betta, shrimpThreatRangeCm: 0 })
  const koi = approaching({ ...fishById.koi, shrimpThreatRangeCm: 0 })
  const s = shrimpAt()
  s.attributes.boldness = 50
  s.until = 30
  s.step(dt, [s], [f, koi])
  assert.equal(s.attributes.fear, 0)
  koi.profile.shrimpThreatRangeCm = 3
  for (let i = 0; i < 5; i++) s.step(dt, [s], [f, koi])
  assert(s.fleeing)
  const next = shrimpAt()
  next.attributes.boldness = 50
  next.step(dt, [next], [koi, approaching(fishById.angelfish), approaching(fishById.betta)])
  assert.equal(next.attributes.fear, cherry.startleGain * cherry.fishThreatScale)
})
test('同一次接近只触发一次，退离后重新靠近才能再次触发', () => {
  const s = shrimpAt(),
    f = approaching(fishById.betta)
  const near = f.x
  function sample(x) {
    f.x = x
    s.mode = 'rest'
    s.until = 50
    s.safeFor = 0
    s.fleeing = false
    s.position.set(0, sand(), 0)
    s.checkFish = 0
    s.step(dt, [s], [f])
    return s.fleeing
  }
  assert(sample(near))
  assert(!sample(near))
  assert(!sample(near - 0.065))
  assert(!sample(near))
  assert(!sample(near - 0.25))
  assert(sample(near))
})
test('个体胆量稳定且有差异，胆小鱼虾自然受惊增长更多，暂停和改造景不重抽', () => {
  const fish = [],
    shrimp = []
  for (let i = 0; i < 12; i++) {
    const f = approaching(fishById.neon, 1, i),
      s = shrimpAt(0, 0, tank, cherry, i)
    fish.push(f.attributes.boldness)
    shrimp.push(s.attributes.boldness)
    assert.equal(f.attributes.boldness, approaching(fishById.neon, 1, i).attributes.boldness)
    s.setHabitat(cover, [s])
    s.step(0, [s], [])
    assert.equal(s.attributes.boldness, new Shrimp(i).attributes.boldness)
  }
  assert(new Set(fish).size > 5 && new Set(shrimp).size > 5)
  for (const stimulus of ['knock', 'predator', 'fish']) {
    const values = [0, 50, 100].map((boldness) => {
      if (stimulus === 'fish') {
        const f = approaching(fishById.neon)
        f.attributes.boldness = boldness
        addFear(f, f.profile)
        return f.attributes.fear
      }
      const s = shrimpAt()
      s.attributes.boldness = boldness
      if (stimulus === 'knock') s.startle(0.03, 0)
      else s.step(dt, [s], [approaching(fishById.angelfish)])
      return s.attributes.fear
    })
    assert(values[0] > values[1] && values[1] > values[2] && values[2] > 0)
    assert(Math.abs(values[0] / values[1] - 1.4) < 1e-6)
    assert(Math.abs(values[2] / values[1] - 0.6) < 1e-6)
  }
})
test('高惊吓时暂时留在藏身处，平静后追食，无遮蔽时不会无限等待', () => {
  for (const map of [cover, tank]) {
    const s = shrimpAt(0, 0, map),
      feeding = createFeeding()
    const [food] = ration('sinking', 0, 0, () => 0.5, 1)
    Object.assign(food, { x: 0.2, y: 0.2, z: 0, state: 'resting' })
    feeding.add([food])
    s.pendingHide = true
    s.attributes.fear = 90
    feeding.graze([s], dt)
    assert.equal(!!s.target, map === tank)
    s.attributes.fear = 0
    for (let i = 0; i < 20; i++) feeding.graze([s], dt)
    assert.equal(s.target, food)
  }
})
