import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { openingHit, release, fall } from '../src/feeder/drop.ts'
import { createFeeding, ration } from '../src/fish/feeding.ts'
import { W, D, H, RIM } from '../src/water/optics.ts'

const rect = { left: 103, top: 59, width: 960, height: 600 }
function view(x, y, z) {
  const camera = new PerspectiveCamera(48, rect.width / rect.height, 0.01, 100)
  camera.position.set(x, y, z)
  if (x === 0 && z === 0) camera.up.set(0, 0, -1)
  camera.lookAt(0, RIM, 0)
  camera.updateMatrixWorld()
  return camera
}

// 正向投影已知落点，再用指针拾取，检查两条路径是否一致。
function pointerAt(camera, point) {
  const { x, y } = point.clone().project(camera)
  return {
    clientX: rect.left + ((1 + x) * rect.width) / 2,
    clientY: rect.top + ((1 - y) * rect.height) / 2,
  }
}

test('画布有偏移时，俯视及绕缸旋转后仍能点中同一缸口位置', () => {
  const point = new Vector3(-1.16, RIM, 0.43)
  for (const camera of [view(0, 6, 0), view(3, 5, 4), view(-4, 3, -4)]) {
    const hit = openingHit(camera, rect, pointerAt(camera, point))
    assert(hit && hit.distanceTo(point) < 1e-7)
  }
})

test('侧面和缸沿齐平时无法投喂，俯视时排除缸外和画布外的指针', () => {
  const center = new Vector3(0, RIM, 0)
  for (const camera of [view(4, H, 0), view(0, RIM, 4)]) {
    assert.equal(openingHit(camera, rect, pointerAt(camera, center)), null)
  }
  const top = view(0, 6, 0)
  assert.equal(openingHit(top, rect, null), null)
  for (const [x, z] of [
    [W + 0.05, 0],
    [-W - 0.05, 0],
    [0, D + 0.05],
    [0, -D - 0.05],
  ]) {
    assert.equal(openingHit(top, rect, pointerAt(top, new Vector3(x, RIM, z))), null)
  }
  // 拉近后，缸口的一部分已在画布之外。
  const near = view(0, RIM + 1, 0)
  const pointer = pointerAt(near, new Vector3(1, RIM, 0))
  assert(pointer.clientX > rect.left + rect.width)
  assert.equal(openingHit(near, rect, pointer), null)
})

test('移动瓶口不改变已投出的轨迹，暂停冻结位置，重力下落止于水面', () => {
  const bottle = new Vector3(-0.5, H + 0.39, 0.22)
  const start = bottle.clone()
  const batch = ration('mixed', -0.5, 0.37, () => 0.25)
  const landing = new Vector3(batch[0].x, H, batch[0].z)
  const [drop] = release(batch, bottle)
  bottle.set(1.2, H + 0.39, -0.4)
  assert.deepEqual(drop.position, start)
  // 1 米等于 4 个场景单位。用独立计算的落水时间检查半程位移。
  const duration = Math.sqrt((2 * (start.y - H)) / (9.81 * 4))
  assert.equal(fall(drop, duration / 2), false)
  const midway = start.clone().lerp(landing, 0.5)
  midway.y = start.y - (start.y - H) / 4
  assert(drop.position.distanceTo(midway) < 1e-7)
  const paused = structuredClone(drop)
  assert.equal(fall(drop, 0), false)
  assert.deepEqual(structuredClone(drop), paused)
  assert.equal(fall(drop, duration), true)
  assert(drop.position.distanceTo(landing) < 1e-7)
})

test('五粒错峰入水，空中的颗粒不计龄，鱼在入水后才能发现并吃掉饲料', () => {
  const batch = ration('floating', 0, 0, () => 0.5, 5)
  const airborne = release(batch, new Vector3(0, H + 0.39, 0))
  const feeding = createFeeding()
  const tank = { floor: () => 0.2 }
  const first = batch[0]
  // 鱼嘴对准首粒的落点，排除游动距离对进食时间的影响。
  const fish = { x: first.x - 0.092, y: first.y, z: first.z, size: 0.2, yaw: 0, pitch: 0, seed: 0 }
  const arrivals = []
  for (let step = 1; step <= 60; step++) {
    for (const drop of [...airborne]) {
      if (!fall(drop, 0.01)) continue
      assert.equal(drop.pellet, batch[arrivals.length])
      assert.equal(drop.pellet.age, 0)
      assert.equal(drop.position.y, H)
      arrivals.push(step)
      airborne.splice(airborne.indexOf(drop), 1)
      assert(feeding.add([drop.pellet]))
    }
    feeding.update([fish], 0.01, tank)
    if (!arrivals.length) {
      assert.equal(feeding.report(), '')
      assert(!fish.meal)
      assert.equal(feeding.eaten, 0)
    } else if (step === arrivals[0]) {
      assert.equal(fish.meal, first)
    }
  }
  assert.equal(arrivals.length, 5)
  assert(arrivals[0] > 1 && arrivals[0] < arrivals[1] && arrivals[1] < arrivals[2])
  assert(first.eaten)
  assert.equal(feeding.eaten, 1)
})
