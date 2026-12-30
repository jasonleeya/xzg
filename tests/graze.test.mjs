import test from 'node:test'
import assert from 'node:assert/strict'
import { createFeeding, ration } from '../src/fish/feeding.ts'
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
