import type { Object3D, Mesh, BufferGeometry } from 'three'
import { V, type Batch } from '../geometry.ts'
import { baseHeight } from '../editor/terrain.ts'
import { scenery } from '../config/scenery.ts'
import { plantModels } from '../config/sceneryTypes.ts'

interface Template {
  geometry: BufferGeometry
  height: number
  paths: number[][]
}
export type PlantLibrary = Map<string, Template>

export function plantLibrary(scene: Object3D): PlantLibrary {
  const lib: PlantLibrary = new Map()
  for (const key of plantModels) {
    const mesh = scene.getObjectByName(key) as Mesh
    const geo = mesh?.geometry
    if (!geo?.index || !geo.attributes.uv || !Array.isArray(mesh.userData.paths))
      throw Error('水草资源缺失 ' + key)
    geo.computeBoundingBox()
    lib.set(key, { geometry: geo, height: geo.boundingBox.max.y, paths: mesh.userData.paths })
  }
  return lib
}

export interface PlantRoot {
  x: number
  z: number
  paths: number[][]
}
type Placement = {
  x: number
  z: number
  size: number
  variant?: number
  stage?: number
  angle?: number
  seed: number
}

// 每丛使用同一份母株，按种子改变冠幅、朝向和叶片色调，根茎跟随砂面。
export function addPlant(batch: Batch, roots: PlantRoot[], lib: PlantLibrary, item: Placement) {
  const { x, z, variant = 0, stage = 2, angle = 0, seed, size } = item
  const cfg = scenery.botanical[variant]
  const { geometry, height, paths } = lib.get(cfg.model)
  const { position, uv } = geometry.attributes
  const base = baseHeight(x, z)
  const phase = seed * 2.39996
  const scale = size * [0.34, 0.67, 1][stage]
  const h = cfg.height * scale
  const spread = ((cfg.spread * h) / height) * (1 + 0.075 * Math.sin(phase)) * [1.18, 1.07, 1][stage]
  const yaw = (angle * Math.PI) / 180
  const a = Math.cos(yaw),
    b = Math.sin(yaw)
  const start = batch.positions.length / 3
  batch.anchor(x, z)
  roots.push({ x, z, paths: paths.map((line) => line.map((i) => start + i)) })
  const p = V(),
    tint = [0, 0, 0]
  for (let i = 0; i < position.count; i++) {
    const t = position.getY(i) / height
    const q = position.getX(i) * spread
    const r = position.getZ(i) * spread * (1 + 0.1 * Math.cos(phase))
    const dy = h * t - cfg.burial * scale
    p.set(
      Math.max(-1.78, Math.min(1.78, x + q * a - r * b)),
      base + dy,
      Math.max(-0.764, Math.min(0.764, z + q * b + r * a)),
    )
    const light = (0.68 + 0.42 * Math.sqrt(Math.max(0, t))) * (0.97 + 0.055 * Math.sin(phase))
    for (let k = 0; k < 3; k++) tint[k] = cfg.color[k] * light
    const flex = Math.min(
      (cfg.flex * Math.max(0, dy) ** 2) / h,
      (1.79 - Math.abs(p.x)) / 0.147,
      (0.77 - Math.abs(p.z)) / 0.036,
    )
    // 纹理横坐标加 2，保留原来 -1..1 的程序叶片着色。
    batch.vertex(p, tint, 3, flex, 2 + uv.getX(i), uv.getY(i))
  }
  for (const index of geometry.index.array) batch.indices.push(start + index)
}

// 保留中间游动区，两侧按前、中、后景放置。整组共用一个网格。
export function plantedBanks(batch: Batch, roots: PlantRoot[], lib: PlantLibrary) {
  const rows = [
    [5, -1.45, -0.53, 0.78, 25],
    [5, 1.42, -0.5, 0.86, 165],
    [4, -0.59, -0.51, 0.95, 40],
    [4, 1.45, 0.14, 0.87, 95],
    [3, -1.53, 0.22, 0.75, 35],
    [3, 0.53, -0.22, 0.82, 130],
    [2, -0.78, 0.41, 0.71, 20],
    [2, 1.37, 0.39, 0.74, 130],
    [1, -0.46, 0.35, 0.95, 25],
    [1, 0.79, 0.43, 0.87, 170],
    [0, -1.34, 0.56, 0.92, 26],
    [0, -1.16, 0.61, 0.85, 165],
    [0, 0.97, 0.57, 0.84, 65],
    [0, 1.13, 0.62, 0.91, 140],
  ]
  rows.forEach(([variant, x, z, size, angle], i) =>
    addPlant(batch, roots, lib, { variant, x, z, size, angle, seed: i + 11 }),
  )
}
