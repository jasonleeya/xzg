import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { MeshBasicMaterial, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createBoundFish, measureFish } from '../src/fish/modelRuntime.ts'
import { swallowedPosition } from '../src/fish/neonFish.ts'
import { createSwimmer, stepSchool } from '../src/fish/swimming.ts'
import { createFeeding, ration, SWALLOW_TIME } from '../src/fish/feeding.ts'
import { mouth, faceRotation } from '../src/fish/fishMouth.ts'

const bytes = await readFile(new URL('../assets/fish/neon.glb', import.meta.url))
const jsonLength = bytes.readUInt32LE(12)
const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength))

test('霓虹灯鱼 GLB 保持轻量、包含张嘴形态键和独立半透明鳍材质', async () => {
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
  assert.equal(bytes.readUInt32LE(4), 2)
  const mesh = gltf.meshes[0]
  const triangleCount = mesh.primitives.reduce(
    (total, primitive) => total + gltf.accessors[primitive.indices].count / 3,
    0,
  )
  assert(triangleCount < 20_000, `模型三角面数过多：${triangleCount}`)
  assert(mesh.extras.targetNames.includes('MouthOpen'))
  assert.equal(mesh.weights[mesh.extras.targetNames.indexOf('MouthOpen')], 0)
  assert.equal(gltf.skins.length, 1)
  assert.deepEqual(
    gltf.skins[0].joints.map((i) => gltf.nodes[i].name),
    ['Head', 'Spine_1', 'Spine_2', 'Spine_3', 'Spine_4', 'Spine_5', 'Spine_6', 'Spine_7'],
  )
  assert(mesh.primitives.some((primitive) => gltf.materials[primitive.material].alphaMode === 'BLEND'))
  assert(mesh.primitives.some((primitive) => gltf.materials[primitive.material].alphaMode !== 'BLEND'))
})

// Node 中只跳过图片解码。模型、蒙皮和形态键都由与游戏相同的加载器读取。
const loader = new GLTFLoader().register(() => ({
  name: 'TestMaterials',
  loadMaterial: async (i) => new MeshBasicMaterial({ name: gltf.materials[i].name }),
}))
const { scene: template } = await loader.parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
  '',
)

function example() {
  const model = createBoundFish(
    {
      scene: template,
      animations: [],
      measurement: measureFish(template),
      variants: [],
    },
    'neon',
    1,
  )
  assert.equal(model.hasNeonRig, true)
  const f = createSwimmer({ x: 0, y: 1, z: 0, yaw: 0, size: 0.2, pace: 0.35, small: true })
  f.mesh = model.mesh
  const parts = {}
  model.mesh.traverse((part) => {
    if (part.isMesh) parts[part.material.name] = part
  })
  const fins = parts.NeonFish_Fins_Translucent
  const lips = parts.NeonMouth
  // 读取变形后的实际顶点，防止骨骼或形态键虽然存在却没有驱动对应部位。
  function extremeX(part, sign) {
    const pos = part.geometry.attributes.position
    let index = 0
    for (let i = 1; i < pos.count; i++) {
      if (sign * pos.getX(i) > sign * pos.getX(index)) index = i
    }
    return () => part.getVertexPosition(index, new Vector3())
  }
  const tail = extremeX(fins, -1)
  const jaw = extremeX(lips, 1)
  function update(dt) {
    model.update(f, dt)
    model.mesh.updateMatrixWorld(true)
  }
  return { f, model, update, tail, jaw, lips, fins }
}

test('霓虹灯鱼转向后嘴尖朝运动方向，尾鳍落在后方', () => {
  const { f, model, jaw, tail, lips, fins, update } = example()
  const tank = { floor: () => 0.15, plants: () => 0 }
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    f.x = f.z = 0
    f.yaw = f.course = yaw
    const start = new Vector3().copy(f)
    stepSchool([f], 1 / 60, tank)
    faceRotation(f, model.mesh.rotation)
    update(1 / 60)
    const direction = new Vector3().copy(f).sub(start).normalize()
    assert(lips.localToWorld(jaw()).dot(direction) > 0.4)
    assert(fins.localToWorld(tail()).dot(direction) < -0.4)
  }
  model.dispose()
})

test('霓虹灯鱼左右摆尾、转弯弯身，独立骨架不影响同缸其他鱼', () => {
  const a = example(),
    b = example()
  assert.equal(a.fins.geometry, b.fins.geometry)
  assert.equal(a.fins.skeleton, a.lips.skeleton)
  assert.notEqual(a.fins.skeleton, b.fins.skeleton)
  b.update(0)
  const still = b.tail()
  a.f.phase = Math.PI / 2
  a.update(1 / 60)
  const left = a.tail(),
    head = a.jaw()
  a.f.phase += Math.PI
  a.update(1 / 60)
  const right = a.tail()
  assert(left.x < -0.46 && head.x > 0.45, '鱼头应沿 +X 游动')
  assert(left.z < -0.08 && right.z > 0.08)
  assert(Math.abs(left.y - right.y) < 0.001)
  assert(head.distanceTo(a.jaw()) < 0.02)
  a.f.turn = 1.8
  a.update(1 / 60)
  assert(a.tail().z > right.z + 0.06)
  a.model.dispose()
  b.model.mesh.updateMatrixWorld(true)
  assert.deepEqual(b.tail(), still)
  b.model.dispose()
})

test('霓虹灯鱼追食时张嘴，吞入后闭嘴，暂停时保持姿态', () => {
  const { f, model, update, jaw, lips } = example()
  const tank = { floor: () => 0.15, plants: () => 0 }
  const feeding = createFeeding()
  const [pellet] = ration('sinking', 0.4, 0, () => 0, 1)
  pellet.y = f.y + 0.02
  feeding.add([pellet])
  update(0)
  const closed = jaw()
  const dt = 1 / 60
  let openedBeforeBite = false
  for (let i = 0; i < 120 && !f.bites; i++) {
    feeding.update([f], dt, tank)
    stepSchool([f], dt, tank)
    update(dt)
    if (f.meal && mouth(f).distanceTo(pellet) > 0.25) assert.equal(jaw().y, closed.y)
    if (f.meal && jaw().y < closed.y - 0.02) openedBeforeBite = true
  }
  assert(openedBeforeBite)
  assert.equal(f.bites, 1)
  assert(jaw().y < closed.y - 0.03)
  assert.equal(lips.morphTargetInfluences[lips.morphTargetDictionary.MouthOpen], 1)
  assert(swallowedPosition(f, f.swallow / SWALLOW_TIME).distanceTo(pellet) < 1e-6)
  assert(swallowedPosition(f, 0).distanceTo(mouth(f)) < 0.01)
  const open = jaw()
  update(0)
  assert.deepEqual(jaw(), open)
  for (let i = 0; i < 24; i++) {
    feeding.update([f], dt, tank)
    update(dt)
  }
  assert(Math.abs(jaw().y - closed.y) < 0.001)
  model.dispose()
})
