import { MathUtils, Vector3 } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { mouth, sway } from './fishMouth.js'
import { bend } from './optics.js'

// 在共享模板上一次性设置贴图补光和折射。鱼嘴和鱼粮必须通过同一块玻璃投影。
export function prepareNeonFish(template, { pane, planeOffset, optics, dry }) {
  const materials = new Set()
  template.traverse((part) => {
    if (part.isMesh) materials.add(part.material)
  })
  for (const material of materials) {
    material.metalness = 0
    material.roughness = 0.58
    material.color.multiplyScalar(1.35)
    if (material.map) {
      material.emissiveMap = material.map
      material.emissive.setRGB(0.44, 0.58, 0.72)
      material.emissiveIntensity = 1.05
    }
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
}

function swim(f, spine) {
  // 每节骨骼只转相邻切线的角度差，避免父子旋转叠加过度。转弯时尾部沿原来的弧线跟进。
  let previous = 0
  for (let i = 0; i < spine.length; i++) {
    const t = (i + 1) / spine.length
    const wave = (0.035 + 0.6 * t * t) * Math.sin(f.phase - 3.6 * t)
    const angle = wave + 0.14 * t * f.turn
    spine[i].rotation.z = angle - previous
    previous = angle
  }
}

function gape(f, current, dt) {
  if (dt <= 0) return current
  // 在目标进入啄食距离后预张嘴。即使一帧跨过了接触点，吞咽时也能看到完全张开。
  if (f.swallow > 0) return 1
  const target = f.meal ? 1 - MathUtils.smoothstep(mouth(f).distanceTo(f.meal), 0.11, 0.22) : 0
  return MathUtils.damp(current, target, target > current ? 32 : 15, dt)
}

// 口腔中心略低于闭合的唇缝。鱼头仍在前进，颗粒随之被吸到唇缘内侧。
export function swallowedPosition(f, remaining) {
  return new Vector3(0.44, -0.011, sway(f))
    .multiplyScalar(f.size)
    .applyQuaternion(f.mesh.quaternion)
    .add(f)
    .lerp(f.swallowFrom, remaining * remaining)
}

export function createNeonFish(template) {
  // 普通 Object3D.clone 会让新鱼仍引用模板的骨骼。只共享材质和几何数据。
  const mesh = clone(template)
  const parts = []
  mesh.traverse((part) => {
    if (!part.isSkinnedMesh) return
    part.frustumCulled = false
    parts.push(part)
  })
  // 导出的身体、鳍和唇部使用同一副骨架，每条鱼只需上传一份骨骼矩阵。
  const { skeleton } = parts[0]
  const head = skeleton.getBoneByName('Head')
  const spine = skeleton.bones.filter((bone) => bone.name.startsWith('Spine_'))
  for (const part of parts) part.skeleton = skeleton
  let opening = 0
  function update(f, dt) {
    head.position.z = sway(f)
    swim(f, spine)
    opening = gape(f, opening, dt)
    for (const part of parts) {
      part.morphTargetInfluences[part.morphTargetDictionary.MouthOpen] = opening
    }
  }
  return { mesh, update, dispose: () => skeleton.dispose() }
}
