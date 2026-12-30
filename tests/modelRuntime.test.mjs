import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createBoundFish, measureFish } from '../src/fish/modelRuntime.ts'
import { makeFish } from '../src/fish/fish.ts'
import { materialSystem } from '../src/water/materials.ts'
import { fishSpecies } from '../src/fish/fishSpecies.ts'

function makeTemplate() {
  const scene = new THREE.Group()
  scene.position.set(3, 2, -1)
  const material = new THREE.MeshPhysicalMaterial({
    name: 'FinMaterial',
    roughness: 0.24,
    transparent: true,
    opacity: 0.62,
    sheen: 0.8,
  })
  const fin = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), material)
  fin.name = 'CaudalFin'
  scene.add(fin)
  return {
    scene,
    measurement: measureFish(scene),
    animations: [],
    variants: ['浅色', '深色'].map((name) => ({
      name,
      textures: new Map([['FinMaterial', new THREE.Texture()]]),
    })),
  }
}

test('按体长居中，保留 Blender 鳍材质，同一模型按个体循环使用花色', () => {
  const template = makeTemplate()
  const fish = [0, 1, 2].map((i) => createBoundFish(template, 'koi', 0.4, i))
  const fins = fish.map((f) => f.mesh.getObjectByName('CaudalFin'))
  const box = new THREE.Box3().setFromObject(fish[0].mesh)
  assert(Math.abs(box.max.x - box.min.x - 0.4) < 1e-6)
  assert(box.getCenter(new THREE.Vector3()).length() < 1e-6)
  const first = fins[0].material
  assert.equal(fins[0].geometry, fins[1].geometry)
  assert.notEqual(first, fins[1].material)
  assert.equal(first.opacity, 0.62)
  assert.equal(first.transparent, true)
  assert.equal(first.roughness, 0.24)
  assert.equal(first.sheen, 0.8)
  assert.equal(first.map, template.variants[0].textures.get('FinMaterial'))
  assert.equal(fins[1].material.map, template.variants[1].textures.get('FinMaterial'))
  assert.equal(fins[2].material.map, first.map)
  assert.equal(template.scene.children[0].material.map, null)
  fish.forEach((f) => f.dispose())
})

test('鱼种目录中的每个新物种都能从零添加，删除和恢复时不会重复创建已有鱼', () => {
  const scene = new THREE.Group()
  const templates = new Map(fishSpecies.map(({ id }) => [id, makeTemplate()]))
  const school = makeFish(scene, materialSystem({}), () => 0, templates)
  const counts = Object.fromEntries(fishSpecies.map(({ id }) => [id, 1]))
  school.setCounts({ ...counts, shrimp: 0 })
  for (const { id, displayLengthCm } of fishSpecies) {
    const mesh = scene.getObjectByName('BoundFish_' + id)
    assert(mesh, id)
    if (id === 'guppy') assert(Math.abs(mesh.scale.x * 2 - displayLengthCm / 25) < 1e-6)
  }
  const guppies = () => scene.children.filter((f) => f.name === 'BoundFish_guppy')
  const first = guppies()[0]
  school.setCounts({ ...counts, guppy: 2, shrimp: 0 })
  assert.equal(guppies().length, 2)
  assert.equal(first, guppies()[0])
  school.setCounts({ ...counts, guppy: 0, shrimp: 0 })
  assert.equal(guppies().length, 0)
  school.setCounts({ ...counts, shrimp: 0 })
  assert.equal(guppies().length, 1)
})

test('Swim 循环，暂停冻结动画，Bite 仅在吞食时播放一次并复位', () => {
  const template = makeTemplate()
  const clip = (name, axis) =>
    new THREE.AnimationClip(name, 1, [
      new THREE.NumberKeyframeTrack('CaudalFin.position[' + axis + ']', [0, 1], [0, 1]),
    ])
  template.animations = [clip('Swim', 'z'), clip('Bite', 'y')]
  const fish = createBoundFish(template, 'guppy', 0.2)
  const position = fish.mesh.getObjectByName('CaudalFin').position
  fish.update({ swallow: 0 }, 0.25)
  assert.equal(position.z, 0.25)
  assert.equal(position.y, 0)
  fish.update({ swallow: 1 }, 0)
  assert.equal(position.z, 0.25)
  fish.update({ swallow: 1 }, 0.25)
  assert.equal(position.y, 0.25)
  fish.update({ swallow: 1 }, 0.25)
  assert.equal(position.y, 0.5)
  fish.update({ swallow: 0 }, 0.75)
  assert.equal(position.z, 0.5)
  assert.equal(position.y, 0)
  fish.dispose()
})

test('拒绝未知鱼种和没有鱼体的空场景', () => {
  assert.throws(() => createBoundFish(makeTemplate(), 'unknown', 0.4), /未知鱼种/)
  assert.throws(() => measureFish(new THREE.Group()), /有效的 X 轴长度/)
})
