import { test } from 'node:test'
import { cherry } from '../src/config/shrimp/index.ts'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import { makeHeights } from '../src/editor/terrain.ts'
import { initialLayout } from '../src/editor/state.ts'
import { makeGarden } from '../src/aquascape/garden.ts'
import { buildHabitat } from '../src/aquascape/habitat.ts'
import { swayShrimpPoint } from '../src/aquascape/shrimpHabitat.ts'
test('石檐上下分层，留出虾可躲藏的净空，实心石脚不可穿过', () => {
  const sand = makeHeights().fill(0.15)
  const roof = new Mesh(new BoxGeometry(0.65, 0.09, 0.42))
  roof.position.y = 0.33
  const foot = new Mesh(new BoxGeometry(0.15, 0.31, 0.36).toNonIndexed())
  foot.position.set(-0.24, 0.22, 0)
  const habitat = buildHabitat(sand, [{ mesh: roof }, { mesh: foot }])
  const s = habitat.shrimp
  assert(habitat.surface(0, 0) > 0.37)
  assert.equal(s.blocked(0, 0.19, 0, 0.03), false)
  assert(s.blocked(0, 0.3, 0))
  assert(s.blocked(-0.24, 0.19, 0))
  assert(s.blocked(-0.15, 0.19, 0, 0.04))
  assert(s.shelters.some((p) => p.kind === 'overhang'))
  assert(s.shelters.every((p) => !s.blocked(p.x, p.y + 0.035, p.z, 0.03)))
  assert(s.climbs.some((p) => p[0].kind === 'rock'))
  roof.visible = false
  const cleared = buildHabitat(sand, [{ mesh: roof }]).shrimp
  assert.equal(cleared.blocked(0, 0.3, 0), false)
  assert.equal(cleared.shelters.length + cleared.climbs.length, 0)
})
test('实景石木攀爬路径从砂面出发，水草随叶面晃动，低草可藏身可穿过', () => {
  const garden = makeGarden(new Group(), new MeshBasicMaterial())
  const layout = initialLayout()
  layout.preset = false
  function build(kind, stage = 2, variant = 0) {
    layout.items = [{ kind, stage, variant, x: kind === 'wood' ? -0.3 : 0, z: 0, seed: 1, size: 1 }]
    garden.update(layout)
    return garden.habitat(layout.heights).shrimp
  }
  for (const kind of ['rock', 'wood', 'red', 'grass', 'fern']) {
    const plant = !['rock', 'wood'].includes(kind)
    const s = build(kind, 2, kind === 'wood' ? 1 : 0)
    // 可翻越的岩脊在另一侧回到砂面，检验整段爬升而非仅比较终点。
    const path = s.climbs.find(
      (p) => p[0].kind === (plant ? 'plant' : kind) && p.some((q) => q.y - p[0].y > 0.2),
    )
    if (kind === 'rock')
      assert(s.climbs.some((p) => p.some((q) => q.y - p[0].y > 0.2) && p.at(-1).y - p[0].y < 0.075))
    assert(path, kind)
    for (const route of s.climbs) {
      assert.equal(route[0].y, s.ground(route[0].x, route[0].z))
      if (plant)
        for (const p of route.slice(1))
          assert(p.y - s.ground(p.x, p.z) >= cherry.plantPassageCm / 25 - 1e-6)
      for (const p of route) {
        assert(Math.abs(Math.hypot(p.nx, p.ny, p.nz) - 1) < 1e-5)
        assert(!s.blocked(p.x + 0.039 * p.nx, p.y + 0.039 * p.ny, p.z + 0.039 * p.nz, 0.012))
      }
    }
    const tip = path.at(-1)
    const a = swayShrimpPoint(tip, 0, {}),
      b = swayShrimpPoint(tip, 1, {})
    assert.equal(a.x !== b.x, plant)
  }
  const low = build('fern', 0)
  assert.equal(low.climbs.length, 0)
  assert(low.shelters.some((p) => p.kind === 'plant'))
  assert.equal(low.blocked(0, low.ground(0, 0) + 0.035, 0, 0.035), false)
})
