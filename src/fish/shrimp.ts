import * as THREE from 'three'
import { Batch, V, mul } from '../geometry.ts'
import { time, W, D } from '../water/optics.ts'
import { feed } from '../config.ts'
import { attachFishAttributes } from './fishAttributes.ts'
import type { Grazer, Pellet } from './feeding.ts'
import type { MaterialSystem } from '../water/materials.ts'

// 底栖虾使用独立的运动方式。分段腹部、尾扇、步足和触须都由几何体构成。
function buildShrimp() {
  const body = new Batch()
  const shell = [1.12, 0.152, 0.083],
    pale = [1.08, 0.52, 0.32]
  // 从 from 到 to 扫出一段圆锥管，r 是起点半径，颜色按节段渐变。
  function segment(from: THREE.Vector3, to: THREE.Vector3, radius: number, color: number[]) {
    const v = to.clone().sub(from)
    const axis = v.clone().normalize()
    const ortho = V(0, 1, 0).cross(axis).normalize()
    const up = axis.clone().cross(ortho)
    body.grid(5, 1, (u, t) => {
      const angle = 2 * Math.PI * u
      const p = from.clone().addScaledVector(v, t)
      p.addScaledVector(ortho, radius * Math.sin(angle)).addScaledVector(up, radius * Math.cos(angle))
      body.vertex(p, color, 7)
    })
  }
  for (let i = 0; i < 7; i++) {
    const x = 0.15 - i * 0.093
    body.ellipsoid(
      V(x, 0.104 + 0.066 * Math.sin(0.51 + i * 0.55), 0),
      i === 0 ? 0.19 : 0.104,
      0.119 - i * 0.009,
      0.108 - i * 0.008,
      mul(shell, 1 - 0.048 * i),
      7,
      10,
    )
  }
  for (const side of [-1, 1]) {
    body.ellipsoid(V(0.25, 0.206, side * 0.074), 0.043, 0.046, 0.036, [0.05, 0.038, 0.029], 7, 8)
    body.ellipsoid(V(0.27, 0.23, side * 0.092), 0.012, 0.012, 0.012, [1, 1, 0.87], 7, 6)
    body.ellipsoid(V(-0.456, 0.072, side * 0.069), 0.123, 0.023, 0.067, pale, 7, 7)
    for (let i = 0; i < 5; i++) {
      const origin = V(0.15 - 0.075 * i, 0.111, side * 0.05)
      const joint = V(origin.x + 0.04, 0.084, side * 0.126)
      segment(origin, joint, 0.011, shell)
      segment(joint, V(origin.x + 0.101, 0.006, side * 0.152), 0.007, pale)
    }
    let previous = V(0.3, 0.15, side * 0.042)
    for (let i = 1; i <= 7; i++) {
      const p = V(0.3 + 0.06 * i, 0.15 + 0.091 * Math.sin(i * 0.43), side * (0.042 + 0.019 * i))
      segment(previous, p, 0.005, pale)
      previous = p
    }
  }
  return body
}
// 虾的个体状态直接挂在网格对象上：数量增减时已有的虾保留原状态，
// 饱食度等属性走扩展属性包。运动层每帧刷新 forwardX/Z 供进食判定使用。
export type Shrimp = THREE.Mesh & Grazer & {
  seed: number
  heading: number
  homeX: number
  homeZ: number
  crawl: number
}

const TWO_PI = Math.PI * 2

export function createShrimp(
  scene: THREE.Object3D,
  system: MaterialSystem,
  ground: (x: number, z: number) => number,
) {
  const group: Shrimp[] = []
  const geometry = buildShrimp().mesh(null).geometry
  const material = system.create()
  const limitX = W - 0.06,
    limitZ = D - 0.06
  function setCount(count: number) {
    while (group.length > count) scene.remove(group.pop())
    while (group.length < count) {
      // 字段在下方逐个补齐；Mesh 与 Shrimp 的结构差异用双重断言桥接。
      const mesh = new THREE.Mesh(geometry, material) as unknown as Shrimp
      const seed = group.length * 2.39996 + 0.83
      mesh.scale.setScalar(0.18 + 0.018 * (group.length % 4))
      mesh.frustumCulled = false
      mesh.seed = seed
      mesh.heading = seed
      // 锚点把虾分散在缸底前半区，寻食时可以离开锚点全缸爬。
      mesh.homeX = 0.009 + 0.5 * Math.sin(seed * 2.2)
      mesh.homeZ = 0.42 + 0.16 * Math.sin(seed * 4.7)
      mesh.crawl = feed.shrimp.crawlSpeed * (0.85 + 0.15 * (group.length % 4))
      mesh.forwardX = Math.cos(seed)
      mesh.forwardZ = -Math.sin(seed)
      mesh.mouthOffset = 0.3 * mesh.scale.x
      mesh.target = null
      mesh.eatingFor = 0
      mesh.eatFor = 0
      mesh.digest = 0
      mesh.bites = 0
      mesh.full = false
      attachFishAttributes(mesh)
      mesh.position.set(
        mesh.homeX + 0.08 * Math.sin(seed * 7.3),
        0.211,
        mesh.homeZ + 0.05 * Math.cos(seed * 3.1),
      )
      scene.add(mesh)
      group.push(mesh)
    }
  }
  // 把 heading 转向 desired，角差限幅避免瞬间掉头。
  function steer(s: Shrimp, desired: number, rate: number, dt: number) {
    let diff = (desired - s.heading) % TWO_PI
    if (diff > Math.PI) diff -= TWO_PI
    if (diff < -Math.PI) diff += TWO_PI
    s.heading += Math.max(-rate * dt, Math.min(rate * dt, diff))
  }
  function update(dt: number) {
    for (const s of group) {
      let speed = s.crawl
      if (s.target && !s.target.eaten) {
        // 朝食物转向，嘴到粮一近就停住，面对食物停留（啃食计时在 graze）。
        const p: Pellet = s.target
        steer(s, Math.atan2(-(p.z - s.position.z), p.x - s.position.x), 2.4, dt)
        const distance = Math.hypot(p.x - s.position.x, p.z - s.position.z)
        speed = distance > feed.shrimp.grabDistance + s.mouthOffset ? feed.shrimp.dartSpeed : 0
      } else {
        // 漫游：平滑噪声偏航，离锚点太远时缓缓回家。
        s.heading +=
          dt *
          (0.5 * Math.sin(time.value * 0.37 + s.seed * 2.13) +
            0.24 * Math.sin(time.value * 1.31 + s.seed * 5.9))
        const homeDistance = Math.hypot(s.homeX - s.position.x, s.homeZ - s.position.z)
        if (homeDistance > 0.4)
          steer(s, Math.atan2(-(s.homeZ - s.position.z), s.homeX - s.position.x), 0.9, dt)
        speed = s.crawl * (0.8 + 0.25 * Math.sin(time.value * 0.83 + s.seed))
      }
      const position = s.position
      position.x = Math.max(-limitX, Math.min(limitX, position.x + Math.cos(s.heading) * speed * dt))
      position.z = Math.max(-limitZ, Math.min(limitZ, position.z - Math.sin(s.heading) * speed * dt))
      s.forwardX = Math.cos(s.heading)
      s.forwardZ = -Math.sin(s.heading)
      // 贴地行走并随坡度俯仰，与旧版一致。
      const forward = ground(position.x + 0.05 * s.forwardX, position.z + 0.05 * s.forwardZ)
      const back = ground(position.x - 0.05 * s.forwardX, position.z - 0.05 * s.forwardZ)
      s.rotation.set(0, s.heading, Math.atan2(forward - back, 0.1), 'YXZ')
      position.y = ground(position.x, position.z) + 0.011 + 0.002 * Math.sin(13 * time.value)
    }
  }
  return { setCount, update, all: () => group }
}
