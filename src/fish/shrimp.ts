import * as THREE from 'three'
import { Batch, V, mul } from '../geometry.ts'
import { time } from '../water/optics.ts'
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
export function createShrimp(
  scene: THREE.Object3D,
  system: MaterialSystem,
  ground: (x: number, z: number) => number,
) {
  const group: THREE.Mesh[] = []
  const geometry = buildShrimp().mesh(null).geometry
  const material = system.create()
  function setCount(count: number) {
    while (group.length > count) scene.remove(group.pop())
    while (group.length < count) {
      const mesh = new THREE.Mesh(geometry, material)
      mesh.scale.setScalar(0.18 + 0.018 * (group.length % 4))
      mesh.frustumCulled = false
      scene.add(mesh)
      group.push(mesh)
    }
  }
  function update() {
    for (let i = 0; i < group.length; i++) {
      const mesh = group[i]
      const t = time.value * (0.13 + 0.022 * (i % 4)) + i * 2.4
      const x = 0.009 + Math.sin(t) * (0.44 + 0.21 * (i % 5))
      const z = 0.528 + 0.123 * Math.sin(t * 1.83 + i * 0.51)
      const dx = Math.cos(t) * (0.44 + 0.21 * (i % 5)),
        dz = 0.225 * Math.cos(t * 1.83 + i * 0.51)
      const heading = Math.atan2(-dz, dx)
      const forward = ground(x + 0.05 * Math.cos(heading), z - 0.05 * Math.sin(heading))
      const back = ground(x - 0.05 * Math.cos(heading), z + 0.05 * Math.sin(heading))
      mesh.rotation.set(0, heading, Math.atan2(forward - back, 0.1), 'YXZ')
      mesh.position.set(x, ground(x, z) + 0.011 + 0.002 * Math.sin(13 * t), z)
    }
  }
  return { setCount, update, all: () => group }
}
