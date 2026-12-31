import test from 'node:test'
import assert from 'node:assert/strict'
import { MeshBasicMaterial, Vector3 } from 'three'
import { Batch, resetSeed } from '../src/geometry.ts'
import { driftwood } from '../src/aquascape/driftwood.ts'
import { buildHabitat } from '../src/aquascape/habitat.ts'
import { makeHeights, baseHeight } from '../src/editor/terrain.ts'
import { scenery } from '../src/config/scenery.ts'

function sample(variant, seed, size = 1) {
  resetSeed(seed)
  const batch = new Batch()
  driftwood(batch, { x: 0, z: 0, size, variant })
  return batch
}

test('沉木按种子重建，主干的 UV 顺序可供虾爬行，缩放绕同一根部', () => {
  for (const [variant] of scenery.wood.entries()) {
    const a = sample(variant, 75)
    assert.deepEqual(a, sample(variant, 75))
    assert.notDeepEqual(a.positions, sample(variant, 76).positions)
    const scale = 1.36
    const b = sample(variant, 75, scale)
    const base = baseHeight(0, 0) - 0.025
    for (let i = 0; i < a.positions.length; i++) {
      const pivot = i % 3 === 1 ? base : 0
      assert(Math.abs((a.positions[i] - pivot) * scale + pivot - b.positions[i]) < 1e-9)
    }
    const width = a.uvs.findIndex((v, i) => i % 2 === 1 && v > 0) >> 1
    assert(width >= 16)
    let t = -1
    for (let k = 0; a.uvs[k * 2 + 1] >= 0; k += width) {
      const next = a.uvs[k * 2 + 1]
      assert(next > t && next <= 1)
      t = next
      for (let i = 0; i < width; i++) {
        assert.equal(a.uvs[2 * (k + i)], i / (width - 1))
        assert.equal(a.uvs[2 * (k + i) + 1], t)
      }
    }
    assert.equal(t, 1)
    assert(a.attributes.every((v, i) => (i % 2 === 0 ? v === 8 : v > 0.3 && v < 1.6)))
  }
})

test('每段木材均有两端封面，沿 UV 缝和断面合点后边方向成对，法线无退化', () => {
  const p = new Vector3(),
    q = new Vector3(),
    r = new Vector3(),
    face = new Vector3()
  for (const [variant] of scenery.wood.entries()) {
    const data = sample(variant, 17)
    const { positions, indices, uvs } = data
    const weld = new Map(),
      ids = []
    let parts = 0
    for (let i = 0; i < positions.length / 3; i++) {
      const key = positions.slice(3 * i, 3 * i + 3).join(',')
      if (!weld.has(key)) weld.set(key, weld.size)
      ids.push(weld.get(key))
      if (uvs[2 * i + 1] < 0 && uvs[2 * i - 1] >= 0) parts++
    }
    assert(parts > 16)
    const edges = new Set()
    function visit(a, b) {
      const key = ids[a] * ids.length + ids[b],
        rev = ids[b] * ids.length + ids[a]
      assert.notEqual(key, rev)
      assert(!edges.has(key))
      if (!edges.delete(rev)) edges.add(key)
    }
    let volume = 0
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i],
        b = indices[i + 1],
        c = indices[i + 2]
      visit(a, b)
      visit(b, c)
      visit(c, a)
      p.fromArray(positions, a * 3)
      q.fromArray(positions, b * 3)
      r.fromArray(positions, c * 3)
      face.crossVectors(q.sub(p), r.sub(p))
      assert(face.lengthSq() > 1e-22)
      volume += p.dot(face) / 6
    }
    assert(volume > 0)
    assert.equal(edges.size, 0)
  }
})

test('造景高度图保留木下净空，每种造型均有可达的攀爬路径', () => {
  const heights = makeHeights()
  const material = new MeshBasicMaterial()
  for (const [variant] of scenery.wood.entries()) {
    for (const seed of [17, 75]) {
      const mesh = sample(variant, seed).mesh(material)
      const habitat = buildHabitat(heights, [{ mesh }])
      const climbs = habitat.shrimp.climbs.filter((path) => path[0].kind === 'wood')
      assert(
        climbs.some((path) => path.some((p) => p.y - path[0].y > 0.08)),
        '攀爬路径 ' + variant + ' / ' + seed,
      )
      if (variant === 3) {
        assert(!habitat.shrimp.blocked(0.32, baseHeight(0.32, 0) + 0.097, 0, 0.02))
        assert(habitat.shrimp.shelters.some((p) => p.kind === 'overhang'))
      }
      mesh.geometry.dispose()
    }
  }
  material.dispose()
})
