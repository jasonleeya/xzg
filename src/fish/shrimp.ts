import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { Batch, V, mul } from '../geometry.ts'
import { releaseFood } from './feeding.ts'
import { cherry } from '../config/shrimp/index.ts'
import { Shrimp } from './shrimpBehavior.ts'
import { createShrimpMotion } from './shrimpMotion.ts'
import { applyFishRefraction, type FishTemplate } from './modelRuntime.ts'
import type { MaterialSystem } from '../water/materials.ts'
import type { HabitatMap } from '../aquascape/habitat.ts'
import type { Swimmer } from './swimming.ts'
export type { Shrimp } from './shrimpBehavior.ts'

// 仅在本地 GLB 加载失败时使用程序模型，仍可保留虾的行为和进食进度。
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

// 切换造景或数量时，网格、贴图与材质共享，每只虾只持有自己的骨架。
export function createShrimp(
  scene: THREE.Object3D,
  system: MaterialSystem,
  ground: (x: number, z: number) => number,
  template?: FishTemplate,
  profile = cherry,
) {
  const group: Shrimp[] = []
  const fallback = template ? null : buildShrimp().mesh(system.create())
  let habitat: HabitatMap = { floor: ground, plants: () => 0, surface: ground }
  if (template?.shared) {
    const seen = new Set<THREE.Material>()
    template.scene.traverse((node) => {
      const mesh = node as THREE.Mesh
      if (!mesh.isMesh) return
      for (const material of [mesh.material].flat()) {
        if (seen.has(material)) continue
        seen.add(material)
        applyFishRefraction(material, template.shared, undefined, true)
      }
    })
  }
  function setCount(count = 0) {
    while (group.length > count) {
      const s = group.pop()!
      releaseFood(s)
      scene.remove(s)
      const skeletons = new Set<THREE.Skeleton>()
      s.traverse((node) => {
        if ((node as THREE.SkinnedMesh).isSkinnedMesh)
          skeletons.add((node as THREE.SkinnedMesh).skeleton)
      })
      for (const skeleton of skeletons) skeleton.dispose()
    }
    while (group.length < count) {
      const s = new Shrimp(group.length, profile)
      if (template) {
        const body = cloneSkinned(template.scene)
        // 体长 32 mm，不把触角算进尺寸。脚底在局部 Y=0。
        body.scale.multiplyScalar(1 / 0.032)
        body.traverse((node) => {
          if ((node as THREE.Mesh).isMesh) node.frustumCulled = false
        })
        s.add(body)
        s.animatePose = createShrimpMotion(body)
      } else {
        const model = fallback!.clone()
        model.position.y = 0.05
        model.frustumCulled = false
        s.add(model)
      }
      s.setHabitat(habitat, group)
      group.push(s)
      scene.add(s)
    }
  }
  function setHabitat(next: HabitatMap) {
    habitat = next
    for (const s of group) s.setHabitat(next, group)
  }
  function update(dt: number, fish: Swimmer[]) {
    if (dt <= 0) return
    for (const s of group) s.step(dt, group, fish)
  }
  function animate() {
    for (const s of group) s.animatePose?.(s.pose)
  }
  function scare(x: number, z: number, radius: number) {
    for (const s of group) if (Math.hypot(s.position.x - x, s.position.z - z) <= radius) s.startle(x, z)
  }
  return { setCount, update, animate, scare, setHabitat, all: () => group }
}
