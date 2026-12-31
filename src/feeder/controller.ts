import * as THREE from 'three'
import { W, D, H, RIM, disturb, ambient } from '../water/optics.ts'
import { ration, MAX_PELLETS, PELLET_RADIUS } from '../fish/feeding.ts'
import { openingHit, release, fall } from './drop.ts'
import { makeBottle } from './bottle.ts'
import { feedingHints, observationHints } from '../hints.ts'

const $ = (id) => document.getElementById(id) as FlexibleElement

// 缸口与准星都在同一个三维平面上，不用屏幕矩形近似透视后的投喂范围。
function makeGuide() {
  const corners = [
    [-W, -D],
    [W, -D],
    [W, D],
    [-W, D],
  ].map(([x, z]) => new THREE.Vector3(x, RIM + 0.009, z))
  const edge = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(corners),
    new THREE.LineBasicMaterial({ color: 0xc0ffe1, transparent: true, opacity: 0.8 }),
  )
  const target = new THREE.Group()
  for (const [inner, outer, color] of [
    [0.064, 0.079, 0x163831],
    [0.054, 0.068, 0xe0ffea],
    [0, 0.013, 0xffffff],
  ]) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(inner, outer, 48),
      new THREE.MeshBasicMaterial({ color }),
    )
    ring.rotation.x = -Math.PI / 2
    target.add(ring)
  }
  return { edge, target }
}

export async function createFeeder({ canvas, camera, room, fish, redraw, notify }) {
  const { root: bottle, setType } = await makeBottle()
  const { edge, target } = makeGuide()
  const tool = new THREE.Group()
  tool.add(bottle, target, edge)
  tool.visible = false
  // 只照亮房间内的投喂道具，水下材质仍走原来的着色器。
  const light = new THREE.DirectionalLight(0xfff7e9, 2.05)
  // 房间陈设灯跟随环境光：喂食手、瓶与背夹灯体在暗房间里不会悬空发亮。
  const hemi = new THREE.HemisphereLight(0xfff8eb, 0xeddbca, 1.5)
  light.position.set(-2, 5, 3)
  room.add(tool, hemi, light)
  const grains = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(PELLET_RADIUS, 1),
    new THREE.MeshStandardMaterial({ color: 0xae5d27, roughness: 0.83 }),
    MAX_PELLETS,
  )
  grains.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  grains.frustumCulled = false
  grains.visible = false
  room.add(grains)
  const matrix = new THREE.Matrix4()
  const airborne = []
  // 长按倾瓶：true 时倾瓶动画停在中段（瓶口朝下），松开后才走完后半段。
  let pourHold = false
  const button = $('feed')
  const kind = $('feedType')
  let pointer = null
  let shake = 0
  kind.addEventListener('change', () => {
    setType(kind.value)
    redraw()
  })
  setType(kind.value)

  function setActive(active) {
    if (tool.visible === active) return
    tool.visible = active
    button.setAttribute('aria-pressed', active)
    button.title = active ? '收起饲料瓶（Esc / G）' : '拿起饲料瓶（G）'
    button.querySelector('span').textContent = active ? '收起' : '投喂'
    if (active) feedingHints(null)
    if (!active) {
      observationHints()
      canvas.classList.remove('feed-aim')
      shake = 0
    }
    redraw()
  }
  function track(event) {
    pointer = event
    if (tool.visible) redraw()
  }
  const forget = () => track(null)
  canvas.addEventListener('pointerleave', forget)
  canvas.addEventListener('pointercancel', forget)
  window.addEventListener('blur', forget)

  function hit(event) {
    return openingHit(camera, canvas.getBoundingClientRect(), event)
  }
  function positionBottle(point) {
    target.position.copy(point)
    // 瓶口在水面上方，俯视时向后稍偏，让人能看清第一颗鱼粮离开瓶口。
    const { x, z } = camera.position
    const az = Math.atan2(x, z)
    const tilt = Math.asin(camera.matrixWorld.elements[9])
    const back = Math.max(0, Math.sin(tilt)) * 0.15
    bottle.position.set(
      THREE.MathUtils.clamp(point.x - Math.sin(az) * back, -W + 0.02, W - 0.02),
      H + 0.39,
      THREE.MathUtils.clamp(point.z - Math.cos(az) * back, -D + 0.02, D - 0.02),
    )
    const flick = Math.sin(Math.PI * shake) * 0.19
    bottle.rotation.set(-Math.min(0.55, tilt), az, flick, 'YXZ')
  }
  // 倾瓶姿态只由 hold 管理：按下时动画停在中段（瓶口朝下），
  // 松开后 shake 从中段继续衰减，走完后半段把瓶口抬起。
  function hold(on) {
    pourHold = on
    if (on) shake = 1
    redraw()
  }
  function pour(event) {
    const point = hit(event)
    if (!point) return false
    const batch = ration(kind.value, point.x, point.z, Math.random, fish.portion())
    if (!fish.canFeed(airborne.length + batch.length)) {
      notify('场景中的鱼粮已达上限')
      return false
    }
    positionBottle(point)
    airborne.push(...release(batch, bottle.position))
    redraw()
    return true
  }
  function update(dt, drained) {
    // 陈设照明与环境光同步（每帧两个赋值，代价可忽略）。
    light.intensity = 2.05 * ambient.value
    hemi.intensity = 1.5 * ambient.value
    // pourHold 把 shake 钳在中段 0.5：动画后半段（抬起瓶口）留到松开再播。
    shake = pourHold ? Math.max(0.5, shake - dt / 0.31) : Math.max(0, shake - dt / 0.31)
    if (tool.visible) {
      const point = pointer && hit(pointer)
      bottle.visible = target.visible = !!point
      canvas.classList.toggle('feed-aim', !!point)
      feedingHints(point ? kind.selectedOptions[0].textContent : null, camera.position.y <= RIM)
      if (point) positionBottle(point)
    }
    // 收瓶不撤回已投出的颗粒。排水编辑时连同鱼群一起冻结、隐藏。
    grains.count = 0
    for (let i = airborne.length - 1; i >= 0; i--) {
      const drop = airborne[i]
      if (fall(drop, dt)) {
        airborne.splice(i, 1)
        fish.feed([drop.pellet])
        disturb(drop.pellet.x, drop.pellet.z, 0.006)
      } else if (drop.elapsed >= 0) {
        grains.setMatrixAt(grains.count++, matrix.makeTranslation(drop.position))
      }
    }
    grains.visible = !drained && grains.count > 0
    if (grains.visible) grains.instanceMatrix.needsUpdate = true
  }
  return {
    get active() {
      return tool.visible
    },
    setActive,
    track,
    pour,
    ...(import.meta.env?.DEV && {
      clearDrops() {
        airborne.length = 0
        shake = 0
        pourHold = false
        redraw()
      },
    }),
    hit,
    hold,
    update,
  }
}
