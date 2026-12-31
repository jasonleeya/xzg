import test from 'node:test'
import assert from 'node:assert/strict'
import { createFeeding, mouth, ration, releaseFood } from '../src/fish/feeding.ts'
import { createSwimmer } from '../src/fish/swimming.ts'
import { feed } from '../src/config.ts'
import { H } from '../src/water/optics.ts'

const tank = { floor: () => 0.19 }

// 测试用的虾状态：字段与 src/fish/shrimp.ts 挂在网格上的状态一致。
function grazer(x, z, forwardX = 1, forwardZ = 0) {
  return {
    position: { x, z },
    forwardX,
    forwardZ,
    mouthOffset: 0.05,
    target: null,
    eatingFor: 0,
    eatFor: 0,
    digest: 0,
    bites: 0,
    full: false,
  }
}

test('虾锁定沉底残饵，在食物前停留啃食后吃完并计入统计', () => {
  const feeding = createFeeding()
  const [pellet] = ration('sinking', 0.3, 0, () => 0.5, 1)
  pellet.state = 'resting'
  pellet.y = 0.202
  feeding.add([pellet])
  const g = grazer(pellet.x - 0.3, pellet.z)
  feeding.graze([g], 0.1)
  assert.equal(g.target, pellet, '应锁定观察范围内的沉底颗粒')
  assert(g.eatFor > 0, '锁定时决定这一餐的啃食时长')
  // 爬到嘴边（嘴偏移 0.05，剩 0.05 恰好到口），缩短啃食时长后推进时间。
  g.position.x = pellet.x - 0.1
  g.eatFor = 0.3
  feeding.graze([g], 0.2)
  assert(g.eatingFor > 0, '到口后开始累计啃食时间')
  feeding.graze([g], 0.2)
  assert.equal(pellet.eaten, true, '啃食时长满足后整粒吃完')
  assert.equal(g.target, null)
  assert.equal(g.bites, 1)
  assert(g.satiety > 0, '吃后获得饱食度')
  assert.match(feeding.report(), /已吃 1/)
})

test('漂浮中的颗粒不会被虾锁定', () => {
  const feeding = createFeeding()
  const [pellet] = ration('sinking', 0.3, 0, () => 0.5, 1)
  pellet.state = 'resting'
  pellet.y = 0.202
  const floater = {
    x: pellet.x + 0.08,
    z: pellet.z,
    y: H - 0.012,
    rate: 0.1,
    phase: 0,
    floatFor: 60,
    age: 0,
    restingFor: 0,
    state: 'floating',
    eaten: false,
  }
  feeding.add([floater, pellet])
  const g = grazer(pellet.x - 0.3, pellet.z)
  feeding.graze([g], 0.1)
  assert.equal(g.target, pellet, '更近的漂浮粮应被无视，只锁定沉底粮')
})

test('虾有独立饱食度：吃满后停止觅食，消耗到阈值恢复', () => {
  const feeding = createFeeding()
  const [pellet] = ration('sinking', 0.3, 0, () => 0.5, 1)
  pellet.state = 'resting'
  pellet.y = 0.202
  feeding.add([pellet])
  const g = grazer(pellet.x - 0.3, pellet.z)
  g.satiety = 100
  feeding.graze([g], 0.016)
  assert.equal(g.full, true, '满食即标记饱食')
  assert.equal(g.target, null, '饱食的虾不锁定新目标')
  // 每分钟消耗 2%，推进 10 分钟消耗到 80% 以下，恢复觅食。
  feeding.graze([g], 600)
  assert.equal(g.full, false)
  assert.equal(g.target, pellet, '恢复饥饿后重新锁定')
})

test('鱼吃剩的被虾啃过的粮不会重复入口', () => {
  const feeding = createFeeding()
  const [pellet] = ration('sinking', 0.3, 0, () => 0.5, 1)
  pellet.state = 'resting'
  pellet.y = 0.202
  feeding.add([pellet])
  const g = grazer(pellet.x - 0.1, pellet.z)
  feeding.graze([g], 0.1)
  g.eatFor = 0.05
  feeding.graze([g], 0.1)
  assert.equal(pellet.eaten, true)
  const before = feeding.report()
  feeding.graze([g], 0.1)
  assert.equal(feeding.report(), before, '同粒粮不会二次计数')
})

function shrimp(x = 0, y = 0.3, z = 0) {
  return {
    ...grazer(x, z),
    position: { x, y, z },
    grip: { x: x + 0.05, y, z },
    reach: 0.012,
    landed: false,
  }
}

function grain(x = 0.05, y = 0.3, z = 0) {
  const [pellet] = ration('sinking', 0, 0, () => 0.5, 1)
  return Object.assign(pellet, { x, y, z })
}

test('按空间距离就近分配，空中和落地食物各锁定一只虾，过高的粮不锁定', () => {
  const f = createFeeding(undefined, () => 0)
  const near = shrimp(0.02)
  const far = shrimp(-0.15)
  const third = shrimp(-0.22)
  const falling = grain(0.05, 0.37)
  const bottom = Object.assign(grain(-0.5, 0.202), { state: 'resting' })
  const high = grain(-0.15, 0.3 + feed.shrimp.interceptRange + 0.01)
  f.add([high, bottom, falling])
  f.graze([far, near, third], 0.1)
  assert.equal(near.target, falling)
  assert.equal(third.target, bottom)
  assert.equal(far.target, null)
  f.graze([far, near, third], 0.4)
  assert.equal(far.target, null)
})

test('必须前螯三维接触才能夹住，随虾下落时不消耗，落地逐口缩小并只计数一次', () => {
  const f = createFeeding(undefined, () => 0)
  const g = shrimp()
  const p = grain(0.05, 0.34)
  f.add([p])
  f.graze([g], 0.1)
  assert.equal(g.target, p)
  f.graze([g], 0.1)
  assert.equal(p.heldBy, null, '同一平面位置但高度不同，不能隔空抱粮')
  g.grip.y = 0.335
  f.graze([g], 0.1)
  assert.equal(p.heldBy, g)
  assert.equal(p.y, g.grip.y)
  f.update([], 0.4, tank)
  assert.equal(p.y, g.grip.y, '抱住的粮不再自行漂落')
  g.grip = { x: -0.1, y: 0.235, z: 0.4 }
  f.graze([g], 1)
  assert.deepEqual({ x: p.x, y: p.y, z: p.z }, g.grip)
  assert.equal(g.eatingFor, 0)
  assert.equal(p.remaining, 1)
  assert.equal(f.eaten, 0)
  g.landed = true
  g.eatFor = 1
  f.graze([g], 0.25)
  assert.equal(p.remaining, 0.75)
  assert.equal(f.pellets.length, 1)
  f.graze([g], 0)
  assert.equal(p.remaining, 0.75)
  f.graze([g], 0.75)
  assert.equal(p.remaining, 0)
  assert.equal(p.heldBy, null)
  assert.equal(g.target, null)
  assert.equal(f.pellets.length, 0)
  f.update([], 0.1, tank)
  f.graze([g], 0.1)
  assert.equal(f.eaten, 1)
  assert.equal(g.bites, 1)
  assert.match(f.report(), /已吃 1/)
})

test('已追逐或新发现食物的鱼都不能抢走虾抱住的粮', () => {
  const f = createFeeding(undefined, () => 0)
  const g = shrimp()
  const p = grain()
  f.add([p])
  f.graze([g], 0.1)
  f.graze([g], 0.1)
  const fish = createSwimmer({ x: 0, y: 0.3, z: 0, yaw: 0, size: 0.2, pace: 0.3 })
  Object.assign(g.grip, mouth(fish))
  f.graze([g], 0.1)
  fish.meal = p
  fish.chase = fish.reaction = 0
  f.update([fish], 0.1, tank)
  assert.equal(fish.meal, null)
  assert.equal(f.eaten, 0)
  fish.wait = 0
  f.update([fish], 0.2, tank)
  assert.equal(fish.meal, null)
  assert.equal(p.heldBy, g)
})

test('逃跑、删除和主动松手都会放下余粮，重新捡起后保留进度', () => {
  for (const reason of ['flee', 'remove', 'release']) {
    const f = createFeeding(undefined, () => 0)
    const g = shrimp()
    g.landed = true
    const p = grain()
    f.add([p])
    f.graze([g], 0.1)
    g.eatFor = 1
    f.graze([g], 0.5)
    if (reason === 'flee') {
      g.fleeing = true
      f.graze([g], 0.25)
    } else if (reason === 'remove') f.graze([], 0.1)
    else releaseFood(g)
    assert.equal(g.target, null)
    assert.equal(p.heldBy, null)
    assert.equal(p.state, 'sinking')
    assert.equal(p.remaining, 0.5)
    f.update([], 0.4, tank)
    assert(p.y < 0.3)
    const next = shrimp(p.x - 0.05, p.y, p.z)
    next.landed = true
    f.graze([next], 0.3)
    next.eatFor = 1
    f.graze([next], 0.5)
    assert.equal(p.eaten, true)
    assert.equal(f.eaten, 1)
  }
})

test('清空鱼粮同步释放抱持者和仍在追逐的虾，后续不出现幽灵食物或重复统计', () => {
  const f = createFeeding(undefined, () => 0)
  const p = grain()
  const q = grain(0.4, 0.42)
  const a = shrimp()
  const b = shrimp(0.3)
  f.add([p, q])
  f.graze([a, b], 0.1)
  f.graze([a, b], 0.1)
  assert.equal(p.heldBy, a)
  assert.equal(b.target, q)
  f.clear([])
  assert.equal(a.target, null)
  assert.equal(b.target, null)
  assert.equal(p.heldBy, null)
  a.landed = b.landed = true
  f.graze([a, b], 10)
  assert.equal(f.eaten, 0)
  assert.equal(f.report(), '')
  assert.equal(f.pellets.length, 0)
})
test('同一勺逐粒入水只判定一次，落底仍可拾取，下一勺有独立机会', () => {
  let rolls = 0
  const f = createFeeding(undefined, () => (++rolls === 1 ? 0.75 : 0))
  const g = shrimp()
  const batch = ration('sinking', 0, 0, () => 0.5, 10)
  for (const pellet of batch) {
    Object.assign(pellet, { y: 0.65 })
    f.add([pellet])
    f.graze([g], 0.3)
  }
  for (let i = 0; i < 50; i++) f.graze([g], 0.25)
  assert.equal(rolls, 1)
  assert.equal(g.target, null)
  batch[0].state = 'resting'
  f.graze([g], 0.3)
  assert.equal(g.target, batch[0])
  f.clear([])
  const next = grain(0.22, 0.45)
  f.add([next])
  f.graze([g], 0.3)
  assert.equal(rolls, 2)
  assert.equal(g.target, next)
})
test('同批中各虾独立判定，未命中不会被多颗粮反复吸引，有沉底粮则优先拾底', () => {
  const f = createFeeding(undefined, () => 0)
  const bottom = Object.assign(grain(0.48, 0.2), { state: 'resting' })
  const g = shrimp()
  f.add([grain(0.04, 0.37), bottom])
  f.graze([g], 0.3)
  assert.equal(g.target, bottom)
  const h = Array.from({ length: 100 }, () => shrimp())
  let n = 0
  const sim = createFeeding(undefined, () => n++ / 100)
  sim.tuning.shrimp.interceptLimit = 100
  const many = ration('sinking', 0, 0, () => 0.5, 100)
  for (const p of many) p.y = 0.59
  sim.add(many)
  for (let i = 0; i < 20; i++) sim.graze(h, 0.3)
  assert.equal(n, 100)
  assert.equal(h.filter((s) => s.target).length, 55)
  assert.equal(new Set(h.map((s) => s.target).filter(Boolean)).size, 55)
})
test('混合粮逐粒入水只加速一粒，纯浮粮、无虾、饱食和关闭拦食保持原沉速', () => {
  for (const mode of ['active', 'floating', 'empty', 'full', 'disabled', 'single', 'zeroSpeed']) {
    const f = createFeeding()
    const g = shrimp()
    if (mode === 'full') g.full = true
    if (mode === 'disabled') f.tuning.shrimp.interceptChance = 0
    if (mode === 'zeroSpeed') f.settings.sinkSpeed = 0
    const batch = ration(
      mode === 'floating' ? 'floating' : 'mixed',
      0,
      0,
      () => 0.5,
      mode === 'single' ? 1 : 10,
    )
    for (const p of batch) {
      f.add([p])
      f.update([], 0.025, tank, mode === 'empty' ? [] : [g])
    }
    const quick = batch.filter((p) => p.fastRate)
    assert.equal(quick.length, mode === 'active' ? 1 : 0, mode)
    if (mode === 'active') assert(quick[0].y < batch[5].y && quick[0].state === 'sinking')
  }
})
test('一勺只允许两只虾离底拦截，其余仍能拾取同批落底粮', () => {
  const f = createFeeding(undefined, () => 0)
  const sh = Array.from({ length: 8 }, () => shrimp())
  const batch = ration('sinking', 0, 0, () => 0.5, 8)
  for (const p of batch) p.y = 1.3
  f.add(batch)
  for (let i = 0; i < 8; i++) f.graze(sh, 0.3)
  assert.equal(sh.filter((s) => s.target).length, 2)
  for (const p of batch) Object.assign(p, { state: 'resting', y: 0.2 })
  f.graze(sh, 0.3)
  assert(sh.every((s) => s.target))
})
test('快沉粮仍能在嘴边被鱼吃掉，远处的鱼在落底后恢复追食', () => {
  for (const close of [true, false]) {
    const f = createFeeding(),
      g = shrimp()
    const fish = createSwimmer({ x: close ? -0.1 : -0.5, y: 1.68, z: 0, yaw: 0, size: 0.21, pace: 0.26 })
    const [p] = ration('sinking', 0, 0, () => 0.5, 2)
    Object.assign(p, { x: 0, z: 0 })
    f.add([p])
    f.update([fish], 0.025, tank, [g])
    assert(p.fastRate)
    if (close) {
      assert.equal(fish.meal, p)
      f.update([fish], 0.025, tank, [g])
      assert(p.eaten)
    } else {
      assert(!fish.meal)
      p.y = 0.2
      fish.y = 0.4
      f.update([fish], 0.15, tank, [g])
      assert.equal(fish.meal, p)
    }
  }
})
test('饱食度靠刮藻维持，实际刮食才增加，停游、暂停和无藻时不凭空加餐', () => {
  const f = createFeeding()
  const g = shrimp()
  g.satiety = 72
  f.graze([g], 3600)
  assert.equal(g.satiety, 25)
  g.grazing = 1
  f.graze([g], 60)
  assert.equal(g.satiety, 25)
  g.landed = true
  f.graze([g], 0)
  assert.equal(g.satiety, 25)
  f.graze([g], 60)
  assert(g.satiety > 25 && g.satiety <= 34)
  f.graze([g], 3600)
  assert.equal(g.satiety, 45)
  assert.equal(g.bites, 0)
  assert.equal(f.eaten, 0)
  g.satiety = 85
  f.graze([g], 60)
  assert.equal(g.satiety, 83)
  g.satiety = 0
  f.graze([g], 1)
  assert(g.satiety > 0 && g.satiety < 1)
  g.satiety = 25
  f.graze([g], 60, { algaeAt: () => 0 })
  assert.equal(g.satiety, 23)
})
