import test from 'node:test'
import assert from 'node:assert/strict'
import { initialLayout, parseLayout, serialize } from '../src/editor/state.ts'
import {
  addLayer,
  moveLayer,
  removeLayer,
  drawLayer,
  activeLayer,
  sectionAt,
} from '../src/editor/layers.ts'
import { scatter } from '../src/editor/catalog.ts'
import { createFeeding, MAX_PELLETS, ration } from '../src/fish/feeding.ts'
import { W, D, H, RIPPLE_CAPACITY, disturb, ripples, surfaceWake } from '../src/water/optics.ts'

test('火山石打底，水草泥局部铺设，擦除、调序和删除不损伤其他层', () => {
  const s = initialLayout()
  const original = s.heights.slice()
  addLayer(s, 5, 2, true)
  addLayer(s, 3, 0)
  const brush = { tool: 'spread', depth: 0.08, radius: 0.35 }
  drawLayer(s, null, { x: 0, z: 0 }, brush)
  const layers = sectionAt(s, 0, 0)
  assert.equal(layers[0].material, 3)
  assert.equal(layers[2].material, 5)
  assert(Math.abs(layers[0].cm - 2) < 0.0001)
  assert.equal(sectionAt(s, 1, 0)[0].cm, 0)
  moveLayer(s, -1)
  assert.equal(s.layers[1].material, 3)
  drawLayer(s, null, { x: 0, z: 0 }, { ...brush, tool: 'strip' })
  assert.equal(sectionAt(s, 0, 0)[1].cm, 0)
  removeLayer(s)
  assert(s.heights.every((n, i) => Math.abs(n - original[i] - 0.08) < 1e-6))
  assert.deepEqual(JSON.parse(serialize(parseLayout(serialize(s)))), JSON.parse(serialize(s)))
})
test('旧存档自动变成单层，拒绝伪造的分层高度和错误款式', () => {
  const old = JSON.parse(serialize(initialLayout()))
  old.version = 1
  delete old.layers
  delete old.pebbles
  const s = parseLayout(JSON.stringify(old))
  assert.equal(s.layers.length, 1)
  assert(s.pebbles.length > 0)
  activeLayer(s).depth[97] = 0.48
  assert.throws(() => parseLayout(serialize(s)))
  const other = initialLayout()
  other.pebbles[0].variant = 13
  assert.throws(() => parseLayout(serialize(other)))
})
test('单击精确撒一粒，稀疏随机拖动不依赖指针频率，捡起一粒', () => {
  const run = (steps, density = 0, variant = 0) => {
    let seed = 27
    const tool = {
      size: 1,
      variant,
      density,
      random: () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
    }
    const list = []
    let last = scatter(list, null, { x: -1.5, z: 0 }, tool)
    assert.equal(list.length, 1)
    for (let i = 1; i <= steps; i++)
      last = scatter(list, last, { x: -1.5 + (3 * i) / steps, z: 0 }, tool)
    return list
  }
  const list = run(1)
  const rounded = (arr) => arr.map((p) => ({ ...p, x: p.x.toFixed(7) }))
  assert.deepEqual(rounded(run(137)), rounded(list))
  assert(list.length >= 8 && list.length <= 18)
  assert(run(4, 2).length > list.length * 1.7)
  assert(new Set(list.map((p) => p.variant)).size > 1)
  assert(new Set(list.map((p) => p.r)).size > 5)
  assert(list.some((p) => p.z > 0.02) && list.some((p) => p.z < -0.02))
  assert(run(20, 1, 2).every((p) => p.variant === 2))
  const count = list.length
  scatter(list, null, { x: -1.5, z: 0 }, { size: 1, erase: true })
  assert.equal(list.length, count - 1)
  assert(list.every((p) => p.x > -1.5))
})
const tank = { floor: () => 0.22, surface: () => 0.19 }
test('按指定份量撒五粒，紧邻指定落点，缸角入水也不会穿墙', () => {
  const batch = ration('mixed', -1.24, 0.48, () => 0.7, 5)
  assert.equal(batch.length, 5)
  assert(new Set(batch.map((p) => `${p.x},${p.z}`)).size > 1)
  for (const p of batch) {
    assert(Math.hypot(p.x + 1.24, p.z - 0.48) <= 0.065)
    assert.equal(p.y, H - 0.012)
    assert.equal(p.age, 0)
  }
  for (const x of [-W, W]) {
    for (const z of [-D, D]) {
      for (const p of ration('floating', x, z, () => 0.9)) {
        assert(Math.abs(p.x) <= W - 0.03 && Math.abs(p.z) <= D - 0.03)
      }
    }
  }
})
test('逐粒入水可立即追加，按各自入水时间清理，统计结束后另起一轮', () => {
  const feeding = createFeeding()
  assert.equal(feeding.report(), '')
  // 固定种子让上浮时长确定：混合料 56 秒后开始下沉，95 秒全部落底。
  for (const p of ration('mixed', 0, 0, () => 0.4, 5)) assert(feeding.add([p]))
  assert.equal(feeding.report(), '已投 5　漂浮 4　下沉 1　落底 0　已吃 0')
  feeding.update([], 2, tank)
  assert(feeding.add(ration('sinking', 1, 0, Math.random, 5)))
  assert.equal(feeding.report(), '已投 10　漂浮 4　下沉 6　落底 0　已吃 0')
  feeding.update([], 140, tank)
  assert.equal(feeding.report(), '已投 10　漂浮 0　下沉 0　落底 10　已吃 0')
  feeding.update([], 301, tank)
  assert.equal(feeding.pellets.length, 0)
  assert.match(feeding.report(), /清理 10$/)
  feeding.update([], 3, tank)
  assert.equal(feeding.report(), '')
  assert(feeding.add(ration('floating', 0, 0, Math.random, 5)))
  assert.equal(feeding.report(), '已投 5　漂浮 5　下沉 0　落底 0　已吃 0')
})
test('颗粒容量不足时整份拒绝，旧饲料清理后释放容量', () => {
  const feeding = createFeeding()
  assert(feeding.canAdd(MAX_PELLETS))
  const batch = ration('mixed', 0, 0)
  assert(feeding.add(Array.from({ length: MAX_PELLETS - 1 }, () => ({ ...batch[0] }))))
  assert(!feeding.canAdd(batch.length))
  assert(!feeding.add(batch))
  assert.equal(feeding.pellets.length, MAX_PELLETS - 1)
  feeding.update([], 251, tank)
  feeding.update([], 301, tank)
  assert(feeding.canAdd(MAX_PELLETS))
})
test('饲料按类别漂浮或下沉，无鱼时停在表面，暂停时静止', () => {
  for (const kind of ['sinking', 'floating', 'mixed']) {
    const feeding = createFeeding()
    feeding.add(ration(kind, 0, 0, () => 0.4, 5))
    assert(!feeding.add([]))
    feeding.update([], 2, tank)
    const count = feeding.pellets.filter((p) => p.state === 'floating').length
    assert.equal(count, kind === 'mixed' ? 4 : kind === 'floating' ? 5 : 0)
    const before = structuredClone(feeding.pellets)
    feeding.update([], 0, tank)
    assert.deepEqual(feeding.pellets, before)
    // 浮水料先漂浮更长时间，随后才沉到底床。这里保留未过期的落底窗口。
    // 随机种子固定为 0.4：混合料漂 56 秒、漂浮料漂 84 秒后开始下沉。
    const steps = kind === 'sinking' ? 4800 : kind === 'mixed' ? 4800 : 6000
    for (let i = 0; i < steps; i++) feeding.update([], 1 / 40, tank)
    assert.equal(feeding.pellets.length, 5)
    assert(feeding.pellets.every((p) => p.state === 'resting' && Math.abs(p.y - 0.202) < 1e-6))
  }
})
test('浮在水面的鱼粮会沿不同方向明显散开，下沉颗粒仍只轻微漂移', () => {
  const floating = createFeeding()
  // 种子取 1：个体漂速倍率落在上限，散开幅度与全员同速时一致。
  floating.add(ration('floating', 0, 0, () => 1))
  floating.update([], 12, tank)
  const spread = Math.max(
    ...floating.pellets.flatMap((a, i) =>
      floating.pellets.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.z - b.z)),
    ),
  )
  assert(spread > 0.5, `漂浮鱼粮间距应明显增加，实际为 ${spread}`)

  const sinking = createFeeding()
  const [pellet] = ration('sinking', 0, 0, () => 0.5)
  const start = { x: pellet.x, z: pellet.z }
  sinking.add([pellet])
  sinking.update([], 1, tank)
  assert(Math.hypot(pellet.x - start.x, pellet.z - start.z) < 0.01)
})
test('沉速默认降至四成五，已入水的颗粒可实时调速，下沉途中不会被当作残饵清理', () => {
  const feeding = createFeeding()
  const [p] = ration('sinking', 0, 0, () => 0.5)
  const start = p.y
  feeding.add([p])
  feeding.update([], 1, tank)
  assert(Math.abs(start - p.y - 0.09 * 0.45) < 1e-6)
  feeding.settings.sinkSpeed = 0
  const held = p.y
  feeding.update([], 52, tank)
  assert.equal(p.y, held)
  assert.equal(feeding.pellets.length, 1)
  feeding.settings.sinkSpeed = 100
  feeding.update([], 1, tank)
  assert(Math.abs(held - p.y - 0.09) < 1e-6)
  feeding.update([], 40, tank)
  assert.equal(feeding.pellets.length, 1)
  feeding.update([], 301, tank)
  assert.equal(feeding.pellets.length, 0)
  assert.equal(feeding.eaten, 0)
})
test('单颗饲料只有一个追逐者，远处鱼游近后才会察觉', () => {
  const feeding = createFeeding()
  const batch = ration('floating', 0, 0, () => 0.5).slice(0, 1)
  const a = { x: -0.35, z: 0, y: 1.49, yaw: 0, seed: 1 },
    b = { ...a, x: -1.6, seed: 2 }
  feeding.add(batch)
  feeding.update([a, b], 0.02, tank)
  assert(a.meal)
  assert(!b.meal)
  b.x = -0.36
  feeding.update([a, b], 0.16, tank)
  assert(!b.meal)
  feeding.update([b], 0.16, tank)
  assert(b.meal)
})
test('深水和静止时不会反复发同心圆，靠近水面或移动后产生涟漪', () => {
  const f = { x: 0.4, z: 0.14, y: 1, size: 0.4, yaw: 0, pitch: 0, speed: 0.3 }
  const events = []
  const wake = (t) => surfaceWake(f, t, (...event) => events.push(event))
  wake(0)
  assert.equal(events.length, 0)
  f.y = 1.56
  wake(1)
  wake(3)
  assert.equal(events.length, 1)
  f.x += 0.3
  wake(4)
  assert.equal(events.length, 2)
  assert(events[1][0] > events[0][0])
})
test('新水波不会立即覆盖仍在扩散的水波', () => {
  assert.equal(ripples.value.length, RIPPLE_CAPACITY)
  const events = Array.from({ length: 8 }, (_, i) => ({
    x: 10 + i,
    z: -i,
    energy: 0.01,
    at: 100 + i * 0.1,
  }))
  for (const event of events) disturb(event.x, event.z, event.energy, event.at)
  for (const event of events) {
    assert(ripples.value.some((wave) => wave.x === event.x && wave.y === event.z))
  }
})
test('稍远的可见饲料会被发现，仍受距离和硬景遮挡限制', () => {
  const detect = (small, distance, blocked = false) => {
    const feed = createFeeding()
    const pellet = ration('floating', 0, 0, () => 0.5)[0]
    const fish = { x: pellet.x - distance, y: pellet.y, z: pellet.z, seed: 4, yaw: 0, small }
    feed.add([pellet])
    feed.update([fish], 0.01, blocked ? { surface: () => 1.8 } : tank)
    return !!fish.meal
  }
  assert(detect(true, 0.71))
  assert(detect(false, 0.97))
  assert(!detect(true, 0.85))
  assert(!detect(false, 1.13))
  assert(!detect(false, 0.92, true))
})
