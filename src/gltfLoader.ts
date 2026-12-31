import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

// 所有 GLB 经 scripts/compress_models.mjs 压缩（meshopt + 量化），统一从
// 这里取带解码器的加载器；解码模块随 three 分发，无额外网络请求。
export const createGLTFLoader = () => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
