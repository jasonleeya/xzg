import test from 'node:test'
import { cherry } from '../src/config/shrimp/index.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Group, MeshBasicMaterial } from 'three'
import { createGLTFLoader } from '../src/gltfLoader.ts'
import { makeGarden } from '../src/aquascape/garden.ts'
import { plantLibrary } from '../src/aquascape/plants.ts'
import { initialLayout, serialize, parseLayout } from '../src/editor/state.ts'
import { scenery } from '../src/config/scenery.ts'

const data = readFileSync(new URL('../assets/plants.glb', import.meta.url))
const lib = plantLibrary((await createGLTFLoader().parseAsync(Uint8Array.from(data).buffer, '')).scene)

test('六款模型各生长阶段可存取。矮草可穿可藏，高株中脉随砂面、旋转和水流更新', () => {
  const scene = new Group(),
    garden = makeGarden(scene, new MeshBasicMaterial(), lib),
    state = initialLayout()
  state.preset = false
  for (const [variant, style] of scenery.botanical.entries()) {
    const template = lib.get(style.model)
    assert(template.geometry.index.count / 3 <= 5000)
    const item = { x: 0, z: 0, seed: 1, kind: 'botanical', size: 1, variant, stage: 2, angle: 0 }
    state.items = [item]
    assert.deepEqual(parseLayout(serialize(state)).items, state.items)
    for (const angle of [0, 90, 180, 270])
      for (const stage of [0, 1, 2]) {
        Object.assign(item, { angle, stage })
        garden.update(state)
        const { shrimp, plants, floor } = garden.habitat(state.heights)
        assert(shrimp.shelters.some((p) => p.kind === 'plant'))
        for (const route of shrimp.climbs)
          for (const p of route.slice(1))
            assert(p.y - shrimp.ground(p.x, p.z) >= cherry.plantPassageCm / 25 - 1e-6, style.name)
        assert(!shrimp.blocked(0, shrimp.ground(0, 0) + 0.035, 0, 0.035))
        assert(plants(0, 0) > floor(0, 0))
        if (style.model === 'Hairgrass') assert.equal(shrimp.climbs.length, 0)
        else if (stage === 2)
          assert(
            shrimp.climbs.some(
              (r) => r.at(-1).flex > 0 && Math.abs(r[0].y - shrimp.ground(r[0].x, r[0].z)) < 1e-3,
            ),
            style.name,
          )
      }
  }
})

test('超高植株不穿水面，增删石块不重建已有水草，移除时释放网格', () => {
  const scene = new Group(),
    garden = makeGarden(scene, new MeshBasicMaterial(), lib),
    s = initialLayout()
  s.preset = false
  s.items = [{ kind: 'botanical', variant: 5, size: 1.6, x: 0, z: 0, seed: 4 }]
  garden.update(s)
  const mesh = scene.children.at(-1)
  let disposed = false
  mesh.geometry.addEventListener('dispose', () => (disposed = true))
  s.items.push({ kind: 'rock', x: 0.5, z: 0.1, size: 1, seed: 3 })
  s.heights.fill(0.31)
  garden.update(s)
  assert(!disposed && scene.children.includes(mesh))
  const p = mesh.geometry.attributes.position
  for (let i = 0; i < p.count; i++) assert(p.getY(i) <= 1.66701)
  s.items.shift()
  garden.update(s)
  assert(disposed)
})
