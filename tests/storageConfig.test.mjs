import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aquarium } from '../src/config/game.ts'
import { createHistory, initialLayout, parseLayout, serialize } from '../src/editor/state.ts'

const key = 'aquarium.layout.v1'
function local(saved = null) {
  return {
    saved,
    writes: 0,
    getItem(k) {
      assert.equal(k, key)
      return this.saved
    },
    setItem(k, text) {
      assert.equal(k, key)
      this.saved = text
      this.writes++
    },
  }
}
test('超限的本地存档保留原文，当前编辑可导出但不会自动覆盖', () => {
  const original = JSON.parse(serialize(initialLayout()))
  original.preset = false
  const { maxLife, maxItems, maxPebbles, maxLayers } = aquarium
  const cases = [
    [{ life: { koi: maxLife, shrimp: 1 } }, '生物', maxLife],
    [{ version: 1, life: { gold: maxLife, tancho: 1 } }, '生物', maxLife],
    [
      { items: Array(maxItems + 1).fill({ kind: 'rock', x: 0, z: 0, size: 1, seed: 1 }) },
      '景物',
      maxItems,
    ],
    [
      { pebbles: Array(maxPebbles + 1).fill({ x: 0, z: 0, r: 0.01, variant: 0, seed: 1 }) },
      '石子',
      maxPebbles,
    ],
    [
      {
        layers: [
          ...original.layers,
          ...Array(maxLayers).fill({ material: 0, depth: original.heights.map(() => 0) }),
        ],
      },
      '底床层',
      maxLayers,
    ],
  ]
  for (const [extra, name, limit] of cases) {
    const saved = JSON.stringify({ ...original, ...extra })
    const storage = local(saved)
    assert.throws(() => parseLayout(saved), /上限/)
    const history = createHistory(storage)
    assert(history.warning.includes(name) && history.warning.includes('上限 ' + limit))
    assert(history.warning.includes('导出'))
    assert.equal(history.save(), false)
    history.change((s) => (s.preset = false))
    assert.equal(parseLayout(serialize(history.state)).preset, false)
    assert.equal(history.save(), false)
    assert.equal(storage.writes, 0)
    assert.equal(storage.saved, saved)
  }
})
test('新缸、恰好达到上限的旧版及新版存档都能继续自动保存', () => {
  for (const version of [null, 1, 2]) {
    const data = JSON.parse(serialize(initialLayout()))
    data.version = version
    data.life = { gold: aquarium.maxLife }
    const storage = local(version && JSON.stringify(data))
    const history = createHistory(storage)
    assert.equal(history.warning, '')
    if (version) assert.equal(history.state.life.koi, aquarium.maxLife)
    history.change((s) => (s.preset = false))
    assert(history.save())
    assert.equal(storage.writes, 1)
    assert.equal(createHistory(storage).state.preset, false)
  }
})
test('读取失败时不尝试覆盖已有数据', () => {
  for (const storage of [
    local('{'),
    local(''),
    {
      ...local(),
      getItem() {
        throw Error('读取异常')
      },
    },
  ]) {
    const history = createHistory(storage)
    assert(history.warning)
    assert.equal(history.save(), false)
    assert.equal(storage.writes, 0)
  }
})
