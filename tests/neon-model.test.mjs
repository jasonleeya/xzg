import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  Bone,
  BoxGeometry,
  Mesh,
  BufferAttribute,
  BufferGeometry,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from 'three'
import { createGLTFLoader } from '../src/gltfLoader.ts'
import { createBoundFish, measureFish } from '../src/fish/modelRuntime.ts'
import { detectSpineRig, swallowedPosition } from '../src/fish/fishRig.ts'
import { createSwimmer, stepSchool } from '../src/fish/swimming.ts'
import { createFeeding, ration, SWALLOW_TIME } from '../src/fish/feeding.ts'
import { mouth, faceRotation } from '../src/fish/fishMouth.ts'

// —— 资产契约：neon.glb 的体积、面数与运行时模式绑定 ——
const bytes = await readFile(new URL('../assets/fish/neon.glb', import.meta.url))
const jsonLength = bytes.readUInt32LE(12)
const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength))

test('霓虹灯鱼 GLB 保持轻量并符合导入规范', () => {
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
  assert.equal(bytes.readUInt32LE(4), 2)
  const mesh = gltf.meshes[0]
  const triangleCount = mesh.primitives.reduce(
    (total, primitive) => total + gltf.accessors[primitive.indices].count / 3,
    0,
  )
  assert(triangleCount < 20_000, `模型三角面数过多：${triangleCount}`)
  assert(bytes.length < 3 * 1024 * 1024, 'GLB 超过 3MB，贴图未按预算压缩')
})

// Node 中跳过图片解码（材质以基础材质替身）。模型、蒙皮和形态键都由
// 与游戏相同的加载器读取（含 meshopt 解码器，模型经压缩管线打包）。
const loader = createGLTFLoader().register((parser) => ({
  name: 'TestMaterials',
  loadMaterial: async (i) => new MeshBasicMaterial({ name: parser.json.materials[i].name }),
}))

test('无骨骼无动画的模型走顶点波动兜底，导入即可实例化', () => {
  const plain = new Mesh(new BoxGeometry(1, 0.2, 0.1), new MeshBasicMaterial())
  const model = createBoundFish(
    {
      scene: plain,
      animations: [],
      measurement: measureFish(plain),
      variants: [],
    },
    'neon',
    1,
  )
  assert.equal(model.hasSpineRig, false)
  const f = createSwimmer({ x: 0, y: 1, z: 0, yaw: 0, size: 0.2, pace: 0.35, small: true })
  f.mesh = model.mesh
  model.update(f, 1 / 60)
  model.mesh.updateMatrixWorld(true)
  model.dispose()
})

// —— 行为回归：合成脊柱模型，覆盖任意物种的驱动链路 ——

function buildRigFish({ mouthMarker = false, mouthMorph = false } = {}) {
  const head = new Bone()
  head.name = 'Head'
  head.position.set(0.8, 0, 0)
  const spine1 = new Bone()
  spine1.name = 'Spine_1'
  spine1.position.set(-0.3, 0, 0)
  head.add(spine1)
  const spine2 = new Bone()
  spine2.name = 'Spine_2'
  spine2.position.set(-0.3, 0, 0)
  spine1.add(spine2)
  const geometry = new BufferGeometry()
  // 三个顶点分别绑到尾骨、头骨和头骨，保证测量和驱动走真实蒙皮路径。
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-0.9, 0, 0, 0.9, 0, 0, 0, 0.1, 0]), 3),
  )
  geometry.setAttribute(
    'skinIndex',
    new BufferAttribute(new Uint16Array([2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 4),
  )
  geometry.setAttribute(
    'skinWeight',
    new BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4),
  )
  const mesh = new SkinnedMesh(geometry, new MeshStandardMaterial())
  if (mouthMorph) {
    const target = new BufferAttribute(new Float32Array([-0.9, -0.05, 0, 0.9, -0.05, 0, 0, -0.05, 0]), 3)
    target.name = 'MouthOpen'
    geometry.morphAttributes.position = [target]
    mesh.updateMorphTargets()
  }
  mesh.add(head)
  mesh.bind(new Skeleton([head, spine1, spine2]), new Matrix4())
  const scene = new Object3D()
  scene.add(mesh)
  if (mouthMarker) {
    const marker = new Object3D()
    marker.name = 'Mouth'
    marker.position.set(0.9, 0.05, 0)
    scene.add(marker)
  }
  return scene
}

function exampleRigFish(template, options = {}) {
  const scene = buildRigFish(options)
  const source = template ?? scene
  const model = createBoundFish(
    { scene: source, animations: [], measurement: measureFish(source), variants: [] },
    options.species ?? 'guppy',
    1,
  )
  const f = createSwimmer({ x: 0, y: 1, z: 0, yaw: 0, size: 0.2, pace: 0.35, small: true })
  f.mesh = model.mesh
  const rig = detectSpineRig(model.mesh)
  const skin = rig.skinned[0]
  function update(dt) {
    model.update(f, dt)
    model.mesh.updateMatrixWorld(true)
  }
  return { f, model, rig, skin, update }
}

test('脊柱链模型转向后嘴尖朝运动方向，尾鳍落在后方', () => {
  const { f, model, rig, update } = exampleRigFish()
  const tank = { floor: () => 0.15, plants: () => 0 }
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    f.x = f.z = 0
    f.yaw = f.course = yaw
    const start = new Vector3().copy(f)
    stepSchool([f], 1 / 60, tank)
    faceRotation(f, model.mesh.rotation)
    update(1 / 60)
    const direction = new Vector3().copy(f).sub(start).normalize()
    const head = rig.head.getWorldPosition(new Vector3())
    const tail = rig.spine[rig.spine.length - 1].getWorldPosition(new Vector3())
    assert(head.sub(f).dot(direction) > 0, '鱼头应指向运动方向')
    assert(tail.sub(f).dot(direction) < 0, '尾鳍应落在运动方向后方')
  }
  model.dispose()
})

test('脊柱链模型左右摆尾、转弯弯身，独立骨架不影响同缸其他鱼', () => {
  // 两条鱼克隆同一个模板：几何共享、骨架独立。
  const template = buildRigFish()
  const a = exampleRigFish(template),
    b = exampleRigFish(template)
  const skinA = a.rig.skinned[0]
  const skinB = b.rig.skinned[0]
  // 几何共享、骨架独立——每条鱼只上传自己的骨骼矩阵。
  assert.equal(skinA.geometry, skinB.geometry)
  assert.equal(skinA.skeleton, a.rig.skeleton)
  assert.notEqual(a.rig.skeleton, b.rig.skeleton)
  b.f.phase = 0
  b.update(1 / 60)
  const still = b.rig.spine[1].rotation.z
  a.f.phase = Math.PI / 2
  a.update(1 / 60)
  const left = a.rig.spine[1].rotation.z
  a.f.phase += Math.PI
  a.update(1 / 60)
  const right = a.rig.spine[1].rotation.z
  assert.notEqual(left, right, '摆尾相位应改变骨骼转角')
  a.f.turn = 1.8
  a.update(1 / 60)
  assert(a.rig.spine[1].rotation.z !== right, '转弯应额外弯身')
  a.model.dispose()
  b.update(1 / 60)
  assert.equal(b.rig.spine[1].rotation.z, still)
  b.model.dispose()
})

test('追食时张嘴，吞入后闭嘴，暂停时保持姿态', () => {
  const { f, model, skin, update } = exampleRigFish(null, { mouthMorph: true })
  const tank = { floor: () => 0.15, plants: () => 0 }
  const feeding = createFeeding()
  const [pellet] = ration('sinking', 0.4, 0, () => 0, 1)
  pellet.y = f.y + 0.02
  feeding.add([pellet])
  update(0)
  const dt = 1 / 60
  let openedBeforeBite = false
  for (let i = 0; i < 120 && !f.bites; i++) {
    feeding.update([f], dt, tank)
    stepSchool([f], dt, tank)
    update(dt)
    const influence = skin.morphTargetInfluences[skin.morphTargetDictionary.MouthOpen]
    if (f.meal && mouth(f).distanceTo(pellet) > 0.25) assert.equal(influence, 0)
    if (f.meal && influence > 0.05) openedBeforeBite = true
  }
  assert(openedBeforeBite)
  assert.equal(f.bites, 1)
  assert.equal(skin.morphTargetInfluences[skin.morphTargetDictionary.MouthOpen], 1)
  assert(swallowedPosition(f, f.swallow / SWALLOW_TIME, model.mouthAnchor).distanceTo(pellet) < 1e-6)
  assert(swallowedPosition(f, 0, model.mouthAnchor).distanceTo(mouth(f)) < 0.01)
  const open = skin.morphTargetInfluences[skin.morphTargetDictionary.MouthOpen]
  update(0)
  assert.equal(skin.morphTargetInfluences[skin.morphTargetDictionary.MouthOpen], open)
  for (let i = 0; i < 40; i++) {
    feeding.update([f], dt, tank)
    update(dt)
  }
  assert(Math.abs(skin.morphTargetInfluences[skin.morphTargetDictionary.MouthOpen]) < 0.001)
  model.dispose()
})

// —— Mouth 标记校准 ——

test('Mouth 标记把进食判定校准到模型嘴尖', () => {
  const scene = buildRigFish({ mouthMarker: true })
  const model = createBoundFish(
    { scene, animations: [], measurement: measureFish(scene), variants: [] },
    'guppy',
    1,
  )
  model.mesh.updateMatrixWorld(true)
  const marker = model.mesh.getObjectByName('Mouth')
  const world = marker.getWorldPosition(new Vector3())
  assert(Math.abs(world.x - 0.467) < 1e-6, '嘴尖 x 应落在 0.467：' + world.x)
  assert(Math.abs(world.y + 0.0025) < 1e-6, '嘴尖 y 应对齐判定线：' + world.y)
  assert.equal(model.mouthAnchor.x, 0.467)
  model.dispose()
})

// 用正式 GLB 验证动作，避免只检查骨骼名或模拟模型。
for (const species of ['koi', 'neon']) {
  test(species + ' 加速摆尾、转身弯曲、鱼鳍划水及对应的摄食开合', async () => {
    const data =
      species === 'neon' ? bytes : await readFile(new URL('../assets/fish/koi.glb', import.meta.url))
    const { scene, animations } = await loader.parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.length),
      '',
    )
    const size = species === 'koi' ? 0.495 : 0.2
    const model = createBoundFish(
      { scene, animations, measurement: measureFish(scene), variants: [] },
      species,
      size,
    )
    const f = createSwimmer({
      x: -0.75,
      y: 1.35,
      z: 0,
      yaw: 0,
      size,
      pace: 0.28,
      small: species === 'neon',
    })
    f.id = species
    f.nextChoice = 10
    f.mesh = model.mesh
    const { spine, skinned } = detectSpineRig(model.mesh)
    const jaws = skinned.filter((m) => m.morphTargetDictionary?.MouthOpen !== undefined)
    const fin = skinned.find((m) => m.morphTargetDictionary?.Fin_3_A !== undefined)
    assert(jaws.length > 1 && fin)
    const dt = 1 / 60
    const stroke = () => {
      const { Fin_3_A: a, Fin_3_B: b } = fin.morphTargetDictionary
      return Math.hypot(fin.morphTargetInfluences[a], fin.morphTargetInfluences[b])
    }
    function sample(speed, turn) {
      const fish = { ...f, speed: speed * f.cruise, turn }
      let max = 0,
        sum = 0
      for (let i = 0; i < 180; i++) {
        model.update(fish, dt)
        if (i < 60) continue
        max = Math.max(max, Math.abs(spine[4].rotation.z))
        sum += spine.reduce((v, b) => v + b.rotation.z, 0)
      }
      return { max, mean: sum / 120, stroke: stroke() }
    }
    const { Fin_3_A: beat } = fin.morphTargetDictionary
    let beats = 0
    for (let i = 0; i < 360; i++) {
      const before = fin.morphTargetInfluences[beat]
      model.update(f, dt)
      if (before <= 0 && fin.morphTargetInfluences[beat] > 0) beats++
    }
    assert(beats >= (f.small ? 9 : 7), '六秒巡航的胸鳍划水次数')
    assert(stroke() > 1.35)
    const slow = sample(0.45, 0),
      fast = sample(2.5, 0)
    assert(fast.max > slow.max * 1.6)
    assert(fast.stroke > slow.stroke * 1.3)
    assert(sample(1, 3).mean > 0.65)
    assert(sample(1, -3).mean < -0.65)
    const feeding = createFeeding(),
      tank = { floor: () => 0.15, plants: () => 0 },
      group = [f]
    const [pellet] = ration('floating', 0, 0, () => 0.5)
    Object.assign(pellet, { x: 0, z: 0, y: 1.688 })
    feeding.add([pellet])
    let early = false
    const gape = () => jaws.map((m) => m.morphTargetInfluences[m.morphTargetDictionary.MouthOpen])
    if (species === 'koi') {
      // 鱼粮近在嘴边却未咬中时，长时间追食也不能张嘴。
      f.meal = pellet
      for (let i = 0; i < 120; i++) {
        Object.assign(pellet, mouth(f))
        pellet.x += 0.08
        model.update(f, dt)
        assert(gape().every((x) => x === 0))
      }
      f.meal = null
      Object.assign(pellet, { x: 0, z: 0, y: 1.688 })
    }
    for (let i = 0; i < 240 && !f.bites; i++) {
      feeding.update(group, dt, tank)
      stepSchool(group, dt, tank)
      model.update(f, dt)
      if (f.meal && gape().every((x) => x > 0.5)) early = true
    }
    assert.equal(f.bites, 1)
    assert.equal(early, species === 'neon')
    if (species === 'koi') {
      assert(gape().every((x) => x === 0))
      for (let i = 0; i < 4; i++) {
        feeding.update(group, dt, tank)
        model.update(f, dt)
        if (i === 0) assert(gape().every((x) => x > 0 && x < 1))
      }
    }
    assert(gape().every((x) => x === 1))
    const still = [...gape(), stroke(), spine[4].rotation.z]
    model.update(f, 0)
    assert.deepEqual([...gape(), stroke(), spine[4].rotation.z], still)
    for (let i = 0; i < 70; i++) {
      feeding.update(group, dt, tank)
      model.update(f, dt)
    }
    assert(gape().every((x) => x === 0))
    if (species === 'koi') {
      const [p, q] = ration('sinking', 0, 0, () => 0.5, 2)
      for (const grain of [p, q]) Object.assign(grain, mouth(f), { rate: 0, drift: 0 })
      feeding.add([p, q])
      let peaks = 0,
        closed = true
      for (let i = 0; i < 70; i++) {
        feeding.update(group, dt, tank)
        model.update(f, dt)
        const [value, ...rest] = gape()
        assert(rest.every((v) => v === value))
        if (closed && value === 1) {
          peaks++
          closed = false
        }
        if (value === 0) closed = true
      }
      assert.equal(f.bites, 3)
      assert.equal(peaks, 2)
      assert(closed)
    }
    model.dispose()
  })
}

test('俯仰先加速后减速，转动围绕眼后，暂停保留角速度', () => {
  const f = createSwimmer({ x: 0, y: 0.8, z: 0, yaw: 0, size: 0.46, pace: 0.28 })
  const tank = { floor: () => 0.15, plants: () => 0 },
    group = [f]
  f.level = 1.48
  f.nextChoice = 10
  const dt = 1 / 60,
    rates = []
  for (let i = 0; i < 65; i++) {
    const headY = f.y + 0.29 * f.size * Math.sin(f.pitch)
    stepSchool(group, dt, tank)
    const displacement = f.y + 0.29 * f.size * Math.sin(f.pitch) - headY
    assert(Math.abs(displacement - dt * f.speed * Math.sin(f.pitch)) < 1e-6)
    rates.push(f.pitchVelocity)
  }
  assert(rates[0] > 0 && rates[0] < rates[12] * 0.3)
  assert(rates[60] < rates[12] * 0.2 && f.pitch > 0.4)
  stepSchool(group, 0, tank)
  assert.equal(f.pitchVelocity, rates.at(-1))
})
