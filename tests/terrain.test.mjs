import test from 'node:test'
import assert from 'node:assert/strict'
import {
  makeHeights,
  heightAt,
  MIN_HEIGHT,
  MAX_HEIGHT,
  stamp,
  paintLine,
} from '../src/editor/terrain.ts'
import {
  createHistory,
  parseLayout,
  serialize,
  initialLayout,
  totalLife,
  MAX_LIFE,
} from '../src/editor/state.ts'
const brush = { radius: 0.2, strength: 0.72, tool: 'raise' }
test('堆砂只改变笔刷范围内的网格，平滑消除尖峰', () => {
  const heights = makeHeights().fill(0.22)
  stamp(heights, 0, 0, brush)
  const peak = heightAt(heights, 0, 0)
  assert(peak > 0.22)
  assert.equal(heightAt(heights, 1, 0), Math.fround(0.22))
  stamp(heights, 0, 0, { ...brush, tool: 'smooth' })
  assert(heightAt(heights, 0, 0) < peak)
})
test('跨越边界时砂厚保持合法，边角也能雕刻', () => {
  const h = makeHeights()
  stamp(h, -1.8, 0.78, brush, 100)
  assert.equal(heightAt(h, -2, 1), Math.fround(MAX_HEIGHT))
  stamp(h, -1.8, 0.78, { ...brush, tool: 'lower' }, 100)
  assert.equal(heightAt(h, -2, 1), Math.fround(MIN_HEIGHT))
})
test('快速拖动插值后没有断点，整笔可撤销和重做', () => {
  const history = createHistory()
  const original = history.state.heights
  const before = original.slice()
  history.begin()
  paintLine(original, { x: -1.65, z: 0 }, { x: 1.65, z: 0 }, brush)
  for (let i = -16; i <= 16; i++) assert(heightAt(original, i / 10, 0) > heightAt(before, i / 10, 0))
  history.commit()
  assert(history.undo())
  assert.deepEqual(history.state.heights, before)
  assert(!history.canUndo)
  assert(history.redo())
  assert.deepEqual(history.state.heights, original)
})
test('重新载入布局并拒绝越界、数量异常和缺损数据', () => {
  const s = initialLayout()
  s.life.shrimp = 5
  s.items.push({ x: 0, z: 0, size: 1, kind: 'rock', seed: 33 })
  const parsed = parseLayout(serialize(s))
  assert.equal(totalLife(parsed), 24)
  assert.deepEqual(parsed.items, s.items)
  s.life.neon = 256
  assert.throws(() => parseLayout(serialize(s)))
  s.life.neon = 4
  s.items[0].x = 2
  assert.throws(() => parseLayout(serialize(s)))
  s.items = []
  s.heights[7] = NaN
  assert.throws(() => parseLayout(serialize(s)))
})
test('旧锦鲤花色种群合并为同一物种，并在合并后检查数量上限', () => {
  const legacy = JSON.parse(serialize(initialLayout()))
  legacy.life = { gold: 3, tancho: 1, koi: 2, tricolor: 1, neon: 12 }

  const parsed = parseLayout(JSON.stringify(legacy))
  assert.equal(parsed.life.koi, 7)
  assert.equal(parsed.life.gold, undefined)
  assert.equal(parsed.life.tancho, undefined)
  assert.equal(parsed.life.tricolor, undefined)
  assert.equal(parsed.life.neon, 12)
  assert.equal(totalLife(parsed), 19)
  assert.deepEqual(parseLayout(serialize(parsed)).life, parsed.life)
  legacy.life = { koi: 1, unknown: 1 }
  assert.throws(() => parseLayout(JSON.stringify(legacy)), /生物数量有误/)

  // 四种旧花色相加刚好到达全缸上限时仍可导入。
  legacy.life = { koi: MAX_LIFE - 6, gold: 3, tancho: 1, tricolor: 2 }
  assert.equal(parseLayout(JSON.stringify(legacy)).life.koi, MAX_LIFE)

  // 单是锦鲤花色合并后超限就应拒绝，不能在存档导入时悄悄截断。
  legacy.life.tricolor = 3
  assert.throws(() => parseLayout(JSON.stringify(legacy)), /生物数量有误/)

  // 合并后的锦鲤合法，但加上其他鱼以后全缸超限也应拒绝。
  legacy.life = { koi: MAX_LIFE - 6, gold: 3, tancho: 1, neon: 3 }
  assert.throws(() => parseLayout(JSON.stringify(legacy)), /生物数量有误/)

  // 相同的迁移规则同时适用于更早的 v1 布局。
  legacy.version = 1
  delete legacy.layers
  delete legacy.pebbles
  legacy.life = { koi: 2, gold: 3, tancho: 1, tricolor: 1, neon: 12 }
  const v1 = parseLayout(JSON.stringify(legacy))
  assert.equal(v1.life.koi, 7)
  assert.equal(totalLife(v1), 19)
})
test('新操作会使已撤销的未来历史失效，写入失败时不丢掉内存数据', () => {
  const history = createHistory({
    getItem() {
      return null
    },
    setItem() {
      throw Error()
    },
  })
  history.change((s) => s.life.koi++)
  history.undo()
  history.change((s) => s.life.koi++)
  assert(!history.canRedo)
  assert.equal(history.save(), false)
  assert.equal(history.state.life.koi, initialLayout().life.koi + 1)
})
