// 模型体积压缩：量化顶点 + meshopt 编码 + 贴图转 WebP。
// 量化为视觉无损（位置/UV/法线按默认位宽量化），骨骼、形态键、
// 节点命名全部保留，加载端用 three 自带的 MeshoptDecoder 解码。
// 原始模型可随时从 git 历史找回；改模型后重新运行本脚本。
// 用法：node scripts/compress_models.mjs
import { readdirSync, statSync, writeFileSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { meshopt, quantize, textureCompress, unpartition } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptEncoder })

// plants.glb 不参与量化：虾的攀爬路径沿精确顶点链提取并做逐段净空
// 探测（shrimpHabitat.plant/prepareRoute），量化后的顶点漂移会让
// 小水榕等短株丢失一半以上路线。鱼类只按骨骼名驱动，量化安全。
const targets = [
  ...readdirSync('assets/fish')
    .filter((f) => f.endsWith('.glb'))
    .map((f) => `assets/fish/${f}`),
  'assets/feeding-hand.glb',
]
const kb = (n) => (n / 1024).toFixed(0).padStart(5)

for (const path of targets) {
  const before = statSync(path).size
  const doc = await io.read(path)
  await MeshoptEncoder.ready
  await doc.transform(
    // 贴图统一 WebP（锦鲤原本就是 WebP，重编码质量 92 几乎无损）。
    textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 92 }),
    // 去 partition 让 meshopt 压缩率最高，加载端 three 自动还原缓冲。
    unpartition(),
    quantize(),
    meshopt({ encoder: MeshoptEncoder, level: 'high' }),
  )
  const bytes = await io.writeBinary(doc)
  writeFileSync(path, bytes)
  console.log(path, kb(before), '->', kb(bytes.length), 'KB')
}
