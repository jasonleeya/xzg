import { MathUtils, Vector3 } from 'three'
import type * as THREE from 'three'
import type { Fish } from './fish.ts'
import { mouth, sway } from './fishMouth.ts'

// 仅识别项目自带的八节骨架。用户导出的 Swim / Bite 优先使用通用动画播放器。
export function supportsNeonRig(scene: { getObjectByName(name: string): unknown }) {
  const rig = scene.getObjectByName('NeonRig') as THREE.Object3D | undefined
  if (!rig) return false
  let count = 0,
    compatible = true
  rig.traverse((part) => {
    const skinned = part as THREE.SkinnedMesh
    if (!skinned.isSkinnedMesh) return
    const { bones } = skinned.skeleton
    count++
    if (
      bones.length !== 8 ||
      !bones.every((bone, i) => bone.name === (i ? 'Spine_' + i : 'Head')) ||
      skinned.morphTargetDictionary?.MouthOpen === undefined
    )
      compatible = false
  })
  return count > 0 && compatible
}

// GLB 的标准 PBR 材质在自定义水下着色下偏暗，这里做一次贴图补光：
// 去金属感、固定粗糙度、提亮固有色，并把漫反射贴图同时当作自发光。
export function lightNeonMaterial(material: THREE.Material) {
  const standard = material as THREE.MeshStandardMaterial
  standard.metalness = 0
  standard.roughness = 0.58
  standard.color.multiplyScalar(1.35)
  if (standard.map && standard.emissive) {
    standard.emissiveMap = standard.map
    standard.emissive.setRGB(0.44, 0.58, 0.72)
    standard.emissiveIntensity = 1.05
  }
}

function swim(fish: Fish, spine: THREE.Bone[]) {
  // 每节骨骼只转相邻切线的角度差，避免父子旋转叠加过度。转弯时尾部沿原来的弧线跟进。
  let previous = 0
  for (let i = 0; i < spine.length; i++) {
    const t = (i + 1) / spine.length
    const wave = (0.035 + 0.6 * t * t) * Math.sin(fish.phase - 3.6 * t)
    const angle = wave + 0.14 * t * fish.turn
    spine[i].rotation.z = angle - previous
    previous = angle
  }
}

function gape(fish: Fish, current: number, dt: number) {
  if (dt <= 0) return current
  // 在目标进入啄食距离后预张嘴。即使一帧跨过了接触点，吞咽时也能看到完全张开。
  if (fish.swallow > 0) return 1
  const target = fish.meal
    ? 1 - MathUtils.smoothstep(mouth(fish).distanceTo(fish.meal as unknown as Vector3), 0.11, 0.22)
    : 0
  return MathUtils.damp(current, target, target > current ? 32 : 15, dt)
}

// 口腔中心略低于闭合的唇缝。鱼头仍在前进，颗粒随之被吸到唇缘内侧。
export function swallowedPosition(fish: Fish, remaining: number) {
  return new Vector3(0.44, -0.011, sway(fish))
    .multiplyScalar(fish.size)
    .applyQuaternion(fish.mesh.quaternion)
    .add(fish)
    .lerp(fish.swallowFrom as unknown as Vector3, remaining * remaining)
}

// 为霓虹灯鱼的自研八节骨架生成逐帧驱动函数：摆尾、弯身和开口。
// 颗粒与鱼粮共用同一套鱼嘴坐标（fishMouth.js），所以开合幅度能对上判定。
export function animateNeonFish(mesh: THREE.Object3D) {
  const parts: THREE.SkinnedMesh[] = []
  mesh.getObjectByName('NeonRig')!.traverse((part) => {
    const skinned = part as THREE.SkinnedMesh
    if (!skinned.isSkinnedMesh) return
    skinned.frustumCulled = false
    parts.push(skinned)
  })
  // 导出的身体、鳍和唇部使用同一副骨架，每条鱼只需上传一份骨骼矩阵。
  const { skeleton } = parts[0]
  const head = skeleton.getBoneByName('Head')
  const spine = skeleton.bones.filter((bone) => bone.name.startsWith('Spine_'))
  for (const part of parts) part.skeleton = skeleton
  let opening = 0
  function update(fish: Fish, dt: number) {
    head.position.z = sway(fish)
    swim(fish, spine)
    opening = gape(fish, opening, dt)
    for (const part of parts) {
      part.morphTargetInfluences[part.morphTargetDictionary.MouthOpen] = opening
    }
  }
  return update
}
