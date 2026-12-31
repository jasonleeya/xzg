import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { speciesById } from './fishSpecies.ts'
import { createSpineDriver, detectSpineRig, lightNeonMaterial } from './fishRig.ts'
import { bend } from '../water/optics.ts'
import type { Fish } from './fish.ts'
import { createSwimMotion } from './swimMotion.ts'

// 水下折射需要的四个共享 uniform。鱼模型的标准 PBR 材质通过
// onBeforeCompile 注入同一段顶点位移，保证与程序鱼共用一条折射公式。
export interface RefractionUniforms {
  pane: { value: THREE.Vector3 }
  planeOffset: { value: number }
  optics: { value: number }
  dry: { value: boolean }
}

// 顶点波动兜底的 uniforms：无骨骼无动画的模型靠它在着色器里摆尾。
export interface WaveUniforms {
  uPhase: { value: number }
  uTurn: { value: number }
  uAmp: { value: number }
  uHeadX: { value: number }
  uInvLen: { value: number }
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
  // 骨骼驱动和带嘴部控制的游泳片段都沿 mouthAnchor 插值吞咽。
  hasSpineRig: boolean
  // 嘴尖在鱼体局部的归一化坐标（乘 fish.size 后为世界距离）。
  mouthAnchor: { x: number; y: number }
  update(fish: Fish, dt: number): void
  dispose(): void
}

// 骨骼和形态键先改变顶点，再让各个缸面对鱼和饲料做相同的折射校正。
// wave 传入时额外注入顶点波动（无骨骼模型的兜底运动），见 waveDeform。
export function applyFishRefraction(
  material: THREE.Material,
  { pane, planeOffset, optics, dry }: RefractionUniforms,
  wave?: WaveUniforms,
  correctKoiColor = false,
) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { pane, planeOffset, optics, dry }, wave ?? {})
    // 水面直接合成离屏纹理的 RGB。锦鲤在写入纹理前转为显示色，排水时由屏幕输出处理。
    if (correctKoiColor) {
      shader.fragmentShader =
        'uniform bool dry;\n' +
        shader.fragmentShader.replace(
          '#include <colorspace_fragment>',
          `if (!dry) gl_FragColor = sRGBTransferOETF(gl_FragColor);
           #include <colorspace_fragment>`,
        )
    }
    shader.vertexShader =
      (wave ? 'uniform float uPhase,uTurn,uAmp,uHeadX,uInvLen;\n' : '') +
      bend +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        (wave
          ? `{
  float waveAxis = clamp((uHeadX - transformed.x) * uInvLen, 0.0, 1.0);
  transformed.z += uAmp * waveAxis * waveAxis * (sin(uPhase - waveAxis * 6.0) + 0.6 * uTurn * waveAxis);
}
`
          : '') +
          `vec3 p = (modelMatrix * vec4(transformed, 1.)).xyz;
       vec4 mvPosition = viewMatrix * vec4(apparent(p), 1.);
       gl_Position = projectionMatrix * mvPosition;`,
      )
  }
  // 波动与非波动材质的注入源码相同，靠显式缓存键区分，避免程序共享错误。
  material.customProgramCacheKey = () =>
    'fish-refraction' + (wave ? '-wave' : '') + (correctKoiColor ? '-koi' : '')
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
  // 运动分层：Swim/Bite 动画优先；其次识别骨骼脊柱链（任意物种）；
  // 都没有时退到顶点波动，保证任何头朝 +X 的模型导入即可游动。
  const rig = detectSpineRig(model)
  const mode: 'mixer' | 'spine' | 'wave' = animations.length ? 'mixer' : rig ? 'spine' : 'wave'
  const updateRig = mode === 'spine' ? createSpineDriver(rig) : null
  const pivot = new THREE.Group()
  // Mouth 标记（可选空物体/骨骼）：把标记点对准进食判定的嘴尖
  // （0.467·size），让颗粒恰好消失在模型嘴上。X/Y 对齐，Z 仍按包围盒居中。
  const mouthMarker = model.getObjectByName('Mouth')
  if (mouthMarker) {
    model.updateMatrixWorld(true)
    const marker = mouthMarker.getWorldPosition(new THREE.Vector3())
    // pivot 在 root 缩放之内，这里全部用未缩放的模型单位：
    // (marker + pivot) × (size / length) = 0.467 · size
    pivot.position.set(0.467 * length - marker.x, -0.0025 * length - marker.y, -center.z)
  } else if (speciesId === 'neon') {
    // 项目自带的霓虹灯鱼骨架原点已按进食判定手工校准（嘴尖在 +0.468），
    // 居中反而会把嘴向前推，维持原状。
  } else {
    pivot.position.copy(center).negate()
  }
  pivot.add(model)
  root.add(pivot)
  root.scale.setScalar(size / length)

  const variant = variants.length ? variants[ordinal % variants.length] : null
  const skeletons = new Set<THREE.Skeleton>()
  const materials = new Map<THREE.Material, THREE.Material>()
  // 波动兜底共用同一组 uniform 对象：逐帧改一次即可驱动全部材质。
  const wave: WaveUniforms | undefined =
    mode === 'wave'
      ? {
          uPhase: { value: ordinal * 1.618 },
          uTurn: { value: 0 },
          uAmp: { value: length * 0.1 },
          uHeadX: { value: center.x + length / 2 },
          uInvLen: { value: 1 / length },
        }
      : undefined
  function copyMaterial(original: THREE.Material) {
    if (materials.has(original)) return materials.get(original)
    const material = original.clone()
    const map = variant?.textures.get(material.name)
    if (map) (material as THREE.MeshStandardMaterial).map = map
    if (speciesId === 'neon') lightNeonMaterial(material)
    if (shared) {
      const correctKoiColor =
        speciesId === 'koi' && (material.name === 'Body' || material.name === 'Fins')
      applyFishRefraction(material, shared, wave, correctKoiColor)
    }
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
  const action = swim ? mixer.clipAction(swim).play() : null
  if (action) action.time = ((ordinal * 0.618034) % 1) * swim.duration
  const motion = action && rig ? createSwimMotion(rig, action, speciesId) : null
  const biteAction = bite && !motion?.hasJaw ? mixer.clipAction(bite).setLoop(THREE.LoopOnce, 1) : null
  let swallowing = false
  return {
    mesh: root,
    hasSpineRig: mode === 'spine' || !!motion?.hasJaw,
    mouthAnchor: mouthMarker || speciesId !== 'neon' ? { x: 0.467, y: -0.0025 } : { x: 0.44, y: -0.011 },
    update(fish, dt) {
      if (mode === 'spine') return updateRig(fish, dt)
      if (mode === 'wave') {
        // 卷绕到 0..2π：sin 以 2π 为周期，长跑时 float32 精度不退化。
        wave.uPhase.value = fish.phase % (Math.PI * 2)
        wave.uTurn.value = fish.turn
        return
      }
      if (!mixer || dt <= 0) return
      if (fish.swallow > 0 && !swallowing) biteAction?.reset().play()
      swallowing = fish.swallow > 0
      motion?.before(fish, dt)
      mixer.update(dt)
      motion?.after(fish, dt)
    },
    dispose() {
      mixer?.stopAllAction()
      mixer?.uncacheRoot(model)
      for (const skeleton of skeletons) skeleton.dispose()
      for (const material of materials.values()) material.dispose()
    },
  }
}
