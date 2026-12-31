import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, MeshBasicMaterial, Color, LinearSRGBColorSpace } from 'three'
import { resolveScenery, scenery, sceneryDefaults, sceneryOverrides } from '../src/config/scenery.ts'
import { catalog } from '../src/editor/catalog.ts'
import { initialLayout, parseLayout, serialize } from '../src/editor/state.ts'
import { makePebbles } from '../src/aquascape/pebbles.ts'
import { driftwood } from '../src/aquascape/driftwood.ts'
import { Batch, resetSeed } from '../src/geometry.ts'

test('已有款式沿用原来的 variant 序号，编辑器名称来自对应配置', () => {
  const original = {
    rock: ['青龙石 · 立峰', '青龙石 · 横卧', '青龙石 · 斜脊', '青龙石 · 双峰'],
    wood: ['流木 · 卧枝', '杜鹃根 · 鹿角', '沉木 · 枯桩', '流木 · 拱桥'],
    grass: ['苦草 · 细叶', '苦草 · 宽叶', '苦草 · 长叶'],
    fern: ['水榕 · 迷你', '水榕 · 圆叶', '水榕 · 狭叶'],
    red: ['红宫廷 · 朱红', '红宫廷 · 橙红', '红宫廷 · 酒红'],
    pebble: ['溪流混色 · 随机石种', '乳白石', '青灰石', '褐色卵石'],
  }
  for (const [kind, names] of Object.entries(original)) {
    assert.deepEqual(catalog[kind].slice(0, names.length), names)
    assert.deepEqual(
      catalog[kind],
      scenery[kind].map((v) => v.name),
    )
    for (const [variant, style] of scenery[kind].entries()) {
      assert.deepEqual(style, { ...sceneryDefaults[kind], ...sceneryOverrides[kind][variant] })
      const layout = initialLayout()
      layout.pebbles = []
      const point = { x: 0, z: 0, seed: 97, variant }
      if (kind === 'pebble') layout.pebbles.push({ ...point, r: 0.024 })
      else layout.items.push({ ...point, kind, size: 1 })
      const loaded = parseLayout(serialize(layout))
      assert.deepEqual(loaded.items, layout.items)
      assert.deepEqual(loaded.pebbles, layout.pebbles)
    }
  }
})

test('配置覆盖只替换指定字段，错误值在建模前被拒绝', () => {
  const override = { name: '测试', leaves: [2, 3, 7] }
  const resolved = resolveScenery('grass', override)
  assert.deepEqual(resolved.leaves, [2, 3, 7])
  assert.equal(resolved.height, sceneryDefaults.grass.height)
  assert.equal(Object.hasOwn(override, 'height'), false)
  for (const [kind, params] of [
    ['grass', { height: NaN }],
    ['fern', { leaves: [1, 1.5, 4] }],
    ['red', { color: [1, 1, 2] }],
    ['red', { nodesPerUnit: 0 }],
    ['rock', { halfDepth: 0 }],
    ['rock', { companion: { height: 1 } }],
    ['wood', { forks: -1 }],
    [
      'wood',
      {
        trunk: [
          [0, 0, 0],
          [0, 0, 0],
        ],
      },
    ],
    ['pebble', { colors: ['#xyz'] }],
    ['pebble', { heightVariation: 2 }],
    ['pebble', { colors: [] }],
    ['grass', { heigth: 0.35 }],
  ])
    assert.throws(() => resolveScenery(kind, { name: '测试', ...params }), /造景配置无效/)
})

test('每款沉木的实际主干、八条根系及侧枝沿用配置数量', () => {
  for (const [variant, style] of scenery.wood.entries()) {
    resetSeed(71)
    const batch = new Batch()
    driftwood(batch, { x: 0, z: 0, size: 1, variant })
    // 主干、八条根及各自一条细根，每根侧枝另分出一条小枝。每段的首圈 v 为 0。
    let paths = 0
    for (let k = 1; k < batch.uvs.length; k += 2)
      if (batch.uvs[k] === 0 && batch.uvs[k - 2] !== 0) paths++
    assert.equal(paths, 1 + 8 * 2 + 2 * style.forks)
    assert(batch.indices.length / 3 < 5700 + style.forks * 500)
    assert(batch.positions.every(Number.isFinite))
  }
})

test('卵石实例按种子取配置色，刷新及连续重绘保持一致', () => {
  const scene = new Scene()
  const mat = new MeshBasicMaterial()
  const update = makePebbles(scene, mat)
  const mesh = scene.children[0]
  const layout = initialLayout()
  const actual = new Color(),
    expected = new Color()
  for (const [variant, style] of scenery.pebble.entries()) {
    for (const seed of [0, 1, 9, 171]) {
      layout.pebbles = [{ x: 0, z: 0, r: 0.021, seed, variant }]
      update(layout, false)
      mesh.getColorAt(0, actual)
      const hex = style.colors[seed % style.colors.length]
      expected
        .setHex(Number.parseInt(hex.slice(1), 16), LinearSRGBColorSpace)
        .multiplyScalar(0.94 + 0.16 * Math.cos(seed * 2))
      assert(actual.toArray().every((c, k) => Math.abs(c - expected.toArray()[k]) < 1e-6))
    }
  }
  mesh.dispose()
  mesh.geometry.dispose()
  mat.dispose()
})
