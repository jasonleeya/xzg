import { SRGBColorSpace, TextureLoader } from 'three'
import { speciesById } from './fishSpecies.js'
import { measureFish } from './modelRuntime.js'

// Vite 在开发和构建时扫描同一目录。文件名即存档里的物种 ID。
const files = import.meta.glob('../../assets/fish/*.glb', {
  eager: true,
  query: '?url',
  import: 'default',
})
const textureFiles = import.meta.glob('../../assets/fish/*/*/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
})

// 同名 PNG 组成一个花色。缺少某个部位的贴图时沿用 GLB 中的默认材质。
async function loadVariants(id, scene) {
  const materials = new Set()
  scene.traverse((part) => {
    if (!part.isMesh || !part.geometry.hasAttribute('uv')) return
    for (const material of [part.material].flat()) materials.add(material.name)
  })
  const loader = new TextureLoader()
  const variants = new Map()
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
  return [...variants.keys()].sort().map((name) => ({ name, textures: variants.get(name) }))
}

export async function loadFishModels(loader, shared) {
  const templates = new Map()
  await Promise.all(
    Object.entries(files).map(async ([path, url]) => {
      const id = path.split('/').pop().slice(0, -4)
      if (!speciesById.has(id)) {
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
