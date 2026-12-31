import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 压缩后模型的结构契约：脚本 scripts/compress_models.mjs 重打包时若丢失
// 骨骼命名、形态键或贴图格式，这里会在构建前就报错，而不是等浏览器黑屏。

function gltf(path) {
  const buf = readFileSync(path)
  return JSON.parse(buf.slice(20, 20 + buf.readUInt32LE(12)).toString())
}

test('模型已启用 meshopt 压缩并声明量化依赖', () => {
  for (const path of ['assets/fish/koi.glb', 'assets/fish/neon.glb', 'assets/fish/shrimp.glb']) {
    const j = gltf(path)
    assert(j.extensionsRequired.includes('EXT_meshopt_compression'), path + ' 缺少 meshopt 压缩声明')
    assert(j.extensionsRequired.includes('KHR_mesh_quantization'), path + ' 缺少量化声明')
  }
})

test('鱼类的脊柱命名、嘴部标记与形态键完整，虾的贴图为 WebP', () => {
  const j = gltf('assets/fish/koi.glb')
  const neon = gltf('assets/fish/neon.glb')
  for (const [fish, doc] of [
    ['koi', j],
    ['neon', neon],
  ]) {
    const names = doc.nodes.map((n) => n.name)
    for (const spine of ['Spine_1', 'Spine_5', 'Head', 'Mouth'])
      assert(names.includes(spine), fish + ' 缺少节点 ' + spine)
    const targets = doc.meshes.flatMap((m) => m.extras?.targetNames || [])
    assert(targets.includes('MouthOpen'), fish + ' 缺少 MouthOpen 形态键')
    assert(doc.skins.length >= 1, fish + ' 缺少蒙皮')
  }
  const shrimp = gltf('assets/fish/shrimp.glb')
  assert(
    shrimp.nodes.some((n) => (n.name || '').startsWith('SR_')),
    '虾缺少 SR_ 关节命名',
  )
  for (const image of shrimp.images) assert.equal(image.mimeType, 'image/webp', '虾贴图应为 WebP')
})
