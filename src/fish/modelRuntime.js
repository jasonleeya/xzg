import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { speciesById } from './fishSpecies.js'
import { animateNeonFish, lightNeonMaterial, supportsNeonRig } from './neonFish.js'
import { bend } from '../water/optics.js'

// 骨骼和形态键先改变顶点，再让各个缸面对鱼和饲料做相同的折射校正。
export function applyFishRefraction(material, { pane, planeOffset, optics, dry }) {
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
export function measureFish(scene) {
  scene.updateMatrixWorld(true)
  const bounds = new THREE.Box3().setFromObject(scene, true)
  const length = bounds.max.x - bounds.min.x
  if (!Number.isFinite(length) || length <= 0) throw Error('鱼模型没有有效的 X 轴长度')
  return { length, center: bounds.getCenter(new THREE.Vector3()) }
}

export function createBoundFish(template, speciesId, size, ordinal = 0) {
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
  const skeletons = new Set()
  const materials = new Map()
  function copyMaterial(original) {
    if (materials.has(original)) return materials.get(original)
    const material = original.clone()
    const map = variant?.textures.get(material.name)
    if (map) material.map = map
    if (hasNeonRig) lightNeonMaterial(material)
    if (shared) applyFishRefraction(material, shared)
    materials.set(original, material)
    return material
  }
  model.traverse((part) => {
    if (!part.isMesh) return
    if (part.isSkinnedMesh) skeletons.add(part.skeleton)
    part.frustumCulled = false
    part.material = Array.isArray(part.material)
      ? part.material.map(copyMaterial)
      : copyMaterial(part.material)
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
