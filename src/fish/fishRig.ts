import { MathUtils, Vector3 } from 'three'
import type * as THREE from 'three'
import type { Fish } from './fish.ts'
import { koiOpening, mouth, sway } from './fishMouth.ts'

// 通用骨骼脊柱链驱动。任何模型只要按规范提供 Head + Spine_N 骨骼链
// （见 assets/fish/README.md），无需专属代码即可获得摆尾、弯身和进食张嘴。
// 动画片段（Swim/Bite）存在时优先走通用动画播放器（modelRuntime.ts）。

// 从场景中检测可用的脊柱链。骨架里 Head 可选、Spine_数字 按序排列，
// 数量不少于 2 即可驱动；MouthOpen 形态键可选，缺失时只省略张嘴动作。
export interface SpineRig {
  // 链所在的骨架。骨骼对象本身没有 skeleton 引用，必须从蒙皮网格取。
  skeleton: THREE.Skeleton
  head: THREE.Bone | null
  spine: THREE.Bone[]
  // MouthOpen 形态键在 morphTargetInfluences 中的下标；无形态键时为 null。
  mouthMorph: number | null
  // 使用同一副骨架的全部蒙皮网格，驱动时统一到第一副骨架上。
  skinned: THREE.SkinnedMesh[]
}

export function detectSpineRig(scene: THREE.Object3D): SpineRig | null {
  const skinned: THREE.SkinnedMesh[] = []
  scene.traverse((part) => {
    const candidate = part as THREE.SkinnedMesh
    if (candidate.isSkinnedMesh) skinned.push(candidate)
  })
  if (!skinned.length) return null
  let best: SpineRig | null = null
  const seen = new Set<THREE.Skeleton>()
  for (const part of skinned) {
    if (seen.has(part.skeleton)) continue
    seen.add(part.skeleton)
    const { bones } = part.skeleton
    const head = bones.find((bone) => bone.name === 'Head') ?? null
    const spine = bones
      .filter((bone) => /^Spine_\d+$/.test(bone.name))
      .sort((a, b) => Number(a.name.slice(6)) - Number(b.name.slice(6)))
    if (spine.length < 2) continue
    // 克隆后每个蒙皮网格持有各自的 Skeleton 包装实例，但骨骼节点是
    // 共享的。按“是否引用链上的骨骼”归组，才能把身体、鱼鳍、唇部
    // 收进同一个驱动组——与旧实现按骨架节点分层等效。
    const chainBones = new Set(part.skeleton.bones)
    const group = skinned.filter((s) => s.skeleton.bones.some((b) => chainBones.has(b)))
    let mouthMorph: number | null = null
    for (const s of group) {
      const dictionary = s.morphTargetDictionary
      if (dictionary && dictionary.MouthOpen !== undefined) mouthMorph = dictionary.MouthOpen
    }
    const rig: SpineRig = {
      skeleton: part.skeleton,
      head,
      spine,
      mouthMorph,
      skinned: group,
    }
    if (!best || rig.spine.length > best.spine.length) best = rig
  }
  return best
}

// GLB 的标准 PBR 材质在自定义水下着色下偏暗，这里做一次贴图补光：
// 去金属感、固定粗糙度、提亮固有色，并把漫反射贴图同时当作自发光。
// 只对项目自带的霓虹灯鱼启用（其贴图色偏暗），自制模型请自行调整材质。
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
  // 波长按链长归一化：骨骼数量不同的模型摆出同一族行波。
  let previous = 0
  for (let i = 0; i < spine.length; i++) {
    const t = (i + 1) / spine.length
    const wave = (0.035 + 0.6 * t * t) * Math.sin(fish.phase - 3.6 * t)
    const angle = wave + 0.14 * t * fish.turn
    spine[i].rotation.z = angle - previous
    previous = angle
  }
}

function gape(fish: Fish, current: number, dt: number, mouthMorph: number | null) {
  if (dt <= 0 || mouthMorph === null) return current
  if (fish.id === 'koi') return koiOpening(fish)
  // 在目标进入啄食距离后预张嘴。即使一帧跨过了接触点，吞咽时也能看到完全张开。
  if (fish.swallow > 0) return 1
  const target = fish.meal
    ? 1 - MathUtils.smoothstep(mouth(fish).distanceTo(fish.meal as unknown as Vector3), 0.11, 0.22)
    : 0
  return MathUtils.damp(current, target, target > current ? 32 : 15, dt)
}

// 口腔中心略低于闭合的唇缝。鱼头仍在前进，颗粒随之被吸到唇缘内侧。
// anchor 是嘴尖在鱼体局部的归一化坐标（乘 fish.size 后为世界距离），
// 由 Mouth 标记校准的模型从 modelRuntime 传入，缺省值对齐项目自带模型。
export function swallowedPosition(fish: Fish, remaining: number, anchor = { x: 0.44, y: -0.011 }) {
  return new Vector3(anchor.x, anchor.y, sway(fish))
    .multiplyScalar(fish.size)
    .applyQuaternion(fish.mesh.quaternion)
    .add(fish)
    .lerp(fish.swallowFrom as unknown as Vector3, remaining * remaining)
}

// 为脊柱链生成逐帧驱动函数：摆尾、弯身和开口。
// 颗粒与鱼粮共用同一套鱼嘴坐标（fishMouth.ts），所以开合幅度能对上判定。
export function createSpineDriver(rig: SpineRig) {
  const parts = rig.skinned
  for (const part of parts) part.frustumCulled = false
  // 导出的身体、鳍和唇部使用同一副骨架，每条鱼只需上传一份骨骼矩阵。
  const skeleton = rig.skeleton
  for (const part of parts) part.skeleton = skeleton
  const head = rig.head
  const withMouth = parts.filter((part) => part.morphTargetDictionary?.MouthOpen !== undefined)
  let opening = 0
  function update(fish: Fish, dt: number) {
    if (head) head.position.z = sway(fish)
    swim(fish, rig.spine)
    opening = gape(fish, opening, dt, rig.mouthMorph)
    for (const part of withMouth) {
      part.morphTargetInfluences[part.morphTargetDictionary.MouthOpen] = opening
    }
  }
  return update
}
