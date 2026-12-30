import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { speciesById } from './fishSpecies.ts'
import { animateNeonFish, lightNeonMaterial, supportsNeonRig } from './neonFish.ts'
import { bend } from '../water/optics.ts'
import type { Fish } from './fish.ts'

// 水下折射需要的四个共享 uniform。鱼模型的标准 PBR 材质通过
// onBeforeCompile 注入同一段顶点位移，保证与程序鱼共用一条折射公式。
export interface RefractionUniforms {
  pane: { value: THREE.Vector3 }
  planeOffset: { value: number }
  optics: { value: number }
  dry: { value: boolean }
}

// 一个物种的模型模板：加载一次，之后每条鱼从这里克隆。
export interface FishTemplate {
  scene: THREE.Object3D
  animations: THREE.AnimationClip[]
  // 同名 PNG 组成的花色方案，鱼群按序号轮流使用。
  variants: { name: string; textures: Map<string, THREE.Texture> }[]
  // 包围盒测量：模型真实长度与几何中心，用于按体长缩放和居中。
  measurement: { length: number; center: THREE.Vector3 }
  shared?: RefractionUniforms
}

// 每条模型鱼持有的运行时对象。dispose 只释放本鱼的骨架纹理与克隆材质，
// 几何数据和模板由所有个体共享，永不释放。
export interface BoundFish {
  mesh: THREE.Group
  hasNeonRig: boolean
  update(fish: Fish, dt: number): void
  dispose(): void
}

// 骨骼和形态键先改变顶点，再让各个缸面对鱼和饲料做相同的折射校正。
export function applyFishRefraction(
  material: THREE.Material,
  { pane, planeOffset, optics, dry }: RefractionUniforms,
) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { pane, planeOffset, optics, dry })
    shader.vertexShader =
      bend +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `vec3 p = (modelMatrix * vec4(transformed, 1.)).xyz;
       vec4 mvPosition = viewMatrix * vec4(apparent(p), 1.);
       gl_Position = projectionMatrix * mvPosition;`,
      )
  }
}

// 只在读取 GLB 时计算一次尺寸。保留原始根节点的变换和动画轨道。
export function measureFish(scene: THREE.Object3D) {
  scene.updateMatrixWorld(true)
  const bounds = new THREE.Box3().setFromObject(scene, true)
  const length = bounds.max.x - bounds.min.x
  if (!Number.isFinite(length) || length <= 0) throw Error('鱼模型没有有效的 X 轴长度')
  return { length, center: bounds.getCenter(new THREE.Vector3()) }
}

export function createBoundFish(
  template: FishTemplate,
  speciesId: string,
  size: number,
  ordinal = 0,
): BoundFish {
  if (!speciesById.has(speciesId)) throw Error('未知鱼种：' + speciesId)
  const model = cloneSkinned(template.scene)
  const root = new THREE.Group()
  root.name = 'BoundFish_' + speciesId
  const { center, length } = template.measurement
  const { variants, animations, shared } = template
  const hasNeonRig = speciesId === 'neon' && !animations.length && supportsNeonRig(model)
  const updateRig = hasNeonRig ? animateNeonFish(model) : null
  const pivot = new THREE.Group()
  // 这副骨架的原点已按进食判定校准，嘴尖在 +0.468，居中会把嘴向前推。
  if (!hasNeonRig) pivot.position.copy(center).negate()
  pivot.add(model)
  root.add(pivot)
  root.scale.setScalar(size / length)

  const variant = variants.length ? variants[ordinal % variants.length] : null
  const skeletons = new Set<THREE.Skeleton>()
  const materials = new Map<THREE.Material, THREE.Material>()
  function copyMaterial(original: THREE.Material) {
    if (materials.has(original)) return materials.get(original)
    const material = original.clone()
    const map = variant?.textures.get(material.name)
    if (map) (material as THREE.MeshStandardMaterial).map = map
    if (hasNeonRig) lightNeonMaterial(material)
    if (shared) applyFishRefraction(material, shared)
    materials.set(original, material)
    return material
  }
  model.traverse((part) => {
    const mesh = part as THREE.Mesh
    if (!mesh.isMesh) return
    const skinned = part as THREE.SkinnedMesh
    if (skinned.isSkinnedMesh) skeletons.add(skinned.skeleton)
    mesh.frustumCulled = false
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(copyMaterial)
      : copyMaterial(mesh.material)
  })

  // 游动片段应原地循环，进食片段只驱动嘴部，播完后交还控制权。
  const bite = animations.find((clip) => /bite|eat|feed|咬|吃/i.test(clip.name))
  const swim =
    animations.find((clip) => /swim|游/i.test(clip.name)) ??
    animations.find((clip) => clip !== bite && /idle|loop/i.test(clip.name))
  const mixer = swim || bite ? new THREE.AnimationMixer(model) : null
  if (swim) {
    const action = mixer.clipAction(swim).play()
    action.time = ((ordinal * 0.618034) % 1) * swim.duration
  }
  const biteAction = bite ? mixer.clipAction(bite).setLoop(THREE.LoopOnce, 1) : null
  let swallowing = false
  return {
    mesh: root,
    hasNeonRig,
    update(fish, dt) {
      if (updateRig) return updateRig(fish, dt)
      if (!mixer || dt <= 0) return
      if (fish.swallow > 0 && !swallowing) biteAction?.reset().play()
      swallowing = fish.swallow > 0
      mixer.update(dt)
    },
    dispose() {
      mixer?.stopAllAction()
      mixer?.uncacheRoot(model)
      for (const skeleton of skeletons) skeleton.dispose()
      for (const material of materials.values()) material.dispose()
    },
  }
}
