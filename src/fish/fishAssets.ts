import { SRGBColorSpace, TextureLoader } from 'three'
import type * as THREE from 'three'
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { speciesById } from './fishSpecies.ts'
import { measureFish } from './modelRuntime.ts'
import type { FishTemplate, RefractionUniforms } from './modelRuntime.ts'

// Vite 在开发和构建时扫描同一目录。文件名即存档里的物种 ID。
const files = import.meta.glob('../../assets/fish/*.glb', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>
const textureFiles = import.meta.glob('../../assets/fish/*/*/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

// 同名 PNG 组成一个花色。缺少某个部位的贴图时沿用 GLB 中的默认材质。
async function loadVariants(id: string, scene: THREE.Object3D) {
  const materials = new Set<string>()
  scene.traverse((part) => {
    const mesh = part as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry.hasAttribute('uv')) return
    for (const material of [mesh.material].flat() as { name: string }[]) materials.add(material.name)
  })
  const loader = new TextureLoader()
  const variants = new Map<string, Map<string, THREE.Texture>>()
  for (const [path, url] of Object.entries(textureFiles)) {
    const [species, material, file] = path.split('/').slice(-3)
    if (species !== id) continue
    if (!materials.has(material)) {
      console.warn('跳过贴图，模型缺少对应的材质或 UV：' + path)
      continue
    }
    try {
      const texture = await loader.loadAsync(url)
      texture.colorSpace = SRGBColorSpace
      texture.flipY = false
      const name = file.slice(0, -4)
      if (!variants.has(name)) variants.set(name, new Map())
      variants.get(name).set(material, texture)
    } catch (error) {
      console.warn('无法读取鱼种贴图：' + path, error)
    }
  }
  return [...variants.keys()].sort().map((name) => ({ name, textures: variants.get(name)! }))
}

// 加载 assets/fish 下所有已知物种的 GLB。哪个物种缺失，游戏就回落到
// 程序生成的占位外形；模板对象交给 modelRuntime 为每条鱼克隆实例。
// GLTFLoader 用 ImageBitmap 解码贴图，three 会把解码结果一直挂在
// texture.source.data 上。显式触发一次 GPU 上传后关闭位图，可释放
// 数百 MB 的 CPU 侧解码副本；显存里的纹理不受影响。WebGL 上下文丢失
// 时页面会整体刷新（main.ts），不存在需要重新上传的场景。
export function releaseTemplateCpuCopies(
  renderer: THREE.WebGLRenderer,
  templates: Map<string, FishTemplate>,
) {
  const slots = [
    'map',
    'normalMap',
    'roughnessMap',
    'metalnessMap',
    'emissiveMap',
    'aoMap',
    'alphaMap',
  ] as const
  for (const template of templates.values()) {
    template.scene.traverse((part) => {
      const mesh = part as THREE.Mesh
      if (!mesh.isMesh) return
      for (const material of [mesh.material].flat() as THREE.Material[]) {
        for (const slot of slots) {
          const texture = (material as unknown as Record<string, THREE.Texture | undefined>)[slot]
          if (!texture) continue
          renderer.initTexture(texture)
          const bitmap = texture.source.data as ImageBitmap
          if (typeof bitmap.close === 'function') bitmap.close()
        }
      }
    })
  }
}

export async function loadFishModels(
  loader: GLTFLoader,
  shared: RefractionUniforms,
): Promise<Map<string, FishTemplate>> {
  const templates = new Map<string, FishTemplate>()
  await Promise.all(
    Object.entries(files).map(async ([path, url]) => {
      const id = path.split('/').pop()!.slice(0, -4)
      if (id !== 'shrimp' && !speciesById.has(id)) {
        console.warn('鱼种目录中没有这个文件名：' + path)
        return
      }
      try {
        const { scene, animations } = await loader.loadAsync(url)
        const measurement = measureFish(scene)
        const variants = await loadVariants(id, scene)
        templates.set(id, { scene, animations, measurement, variants, shared })
      } catch (error) {
        console.warn('无法载入鱼模型，暂用默认外形：' + path, error)
      }
    }),
  )
  return templates
}
