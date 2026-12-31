import { IcosahedronGeometry } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { Batch, V, rnd, mul } from '../geometry.ts'
import { baseHeight } from '../editor/terrain.ts'

const { abs, cos, sin, min, max, floor, PI } = Math

// 只缓存共享的方向和三角形连接关系。网格不进场景，也不持有 GPU 资源。
const templates = new Map<number, { directions: ArrayLike<number>; indices: ArrayLike<number> }>()
function template(detail: number) {
  let data = templates.get(detail)
  if (!data) {
    const sphere = new IcosahedronGeometry(1, detail)
    sphere.deleteAttribute('normal')
    sphere.deleteAttribute('uv')
    const mesh = mergeVertices(sphere)
    data = { directions: mesh.attributes.position.array, indices: mesh.index!.array }
    templates.set(detail, data)
    sphere.dispose()
    mesh.dispose()
  }
  return data
}

// 共用一小块可循环的三维噪声。仅用于扰动断层与石面风化，不决定外形。
const field = Float32Array.from({ length: 32 ** 3 }, (_, i) => {
  const t = sin(i * 71.32 + 19.491) * 28914.75
  return t - floor(t) - 0.5
})
function noise(x: number, y: number, z: number) {
  const a = floor(x),
    b = floor(y),
    c = floor(z)
  const u = x - a,
    v = y - b,
    w = z - c
  const at = (j: number, k: number) => {
    const row = ((k & 31) << 10) + ((j & 31) << 5)
    return field[row + (a & 31)] * (1 - u) + field[row + ((a + 1) & 31)] * u
  }
  const slice = (k: number) => at(b, k) * (1 - v) + at(b + 1, k) * v
  return slice(c) * (1 - w) + slice(c + 1) * w
}

// 从石心向外投射，取最先遇到的天然断面。上部收窄，顶部由几个不同坡向的面相交。
function faults(seed: number, tilt: number, flat: boolean) {
  const faces = [0, -1, 0, -tilt * (flat ? 0.08 : 0.24), 1, 0.13 * sin(seed)]
  for (let i = 0; i < 8; i++) {
    const a = (i * PI) / 4 + 0.21 * sin(seed * 3 + 2.4 * i)
    const side = 1.04 + 0.12 * cos(seed + i * 5)
    faces.push(cos(a) * side, 0.14 + 0.18 * sin(seed + 4 * i), sin(a) * side)
    const bevel = (flat ? 0.28 : 0.55) + 0.18 * cos(seed * 5 + i * 4.3)
    faces.push(cos(a + 0.19) * bevel, 0.72 + 0.18 * sin(3 * seed + 2 * i), sin(a + 0.19) * bevel)
  }
  return faces
}

// 槽的两壁深浅不同，裂口沿层面逐渐消失。采样宽度不小于一圈顶点间距。
function groove(d: number, width: number) {
  return max(0, 1 - abs(d) / (d < 0 ? width : width * 1.55))
}

export function stone(
  batch: Batch,
  x: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  lean: number,
  detail = 16,
  color: number[] = [0.37, 0.368, 0.353],
) {
  batch.anchor(x, z)
  // 只取这两个随机数，保持后续水草、次峰和旧存档的种子顺序。
  const seed = rnd(0, 20),
    tint = mul(color, rnd(0.84, 1.15))
  const base = baseHeight(x, z) - 0.053
  const level = min(detail, Math.ceil(6 + 12 * max(width, height, depth)))
  const { directions, indices } = template(level)
  const offset = batch.positions.length / 3
  const tilt = lean < 0 ? -1 : 1
  const faces = faults(seed, tilt, height < width * 1.22)
  const slope = tilt * (0.3 + 0.12 * sin(seed * 4))
  const cutWidth = 0.05 + 0.42 / (level + 1)
  const phase = 0.19 * sin(seed * 8)
  const rot = cos(seed),
    turn = sin(seed)
  const point = V()
  let left = 0,
    right = 0,
    front = 0,
    back = 0,
    top = 0
  for (let i = 0; i < directions.length; i += 3) {
    const dx = directions[i] * rot + directions[i + 2] * turn
    const dy = directions[i + 1]
    const dz = directions[i + 2] * rot - directions[i] * turn
    let hit = 0
    for (let j = 0; j < faces.length; j += 3)
      hit = max(hit, dx * faces[j] + dy * faces[j + 1] + dz * faces[j + 2])
    const a = dx / hit,
      b = dy / hit,
      c = dz / hit
    const warp = noise(a * 2.4 + seed, b * 2.5, c * 2.8)
    const chip = noise(a * 7, b * 6 + seed, c * 7)
    const vein = noise(a * 3.3, b * 5.3, c * 4.8 + seed)
    const u = a - 0.21 * b + 0.38 * c + 0.16 * warp + 0.055 * chip - phase
    const v = b + a * slope + 0.11 * c + 0.12 * vein + 0.05 * chip + phase
    // 层理在纵向节理处错开，沿纹理横向侵蚀出深浅不一的凹槽。
    const seam = v + 0.08 * min(1, max(-1, u * 8))
    const layers = max(
      groove(seam - 0.61, cutWidth),
      groove(seam - 0.21, cutWidth * 1.3),
      groove(seam + 0.12, cutWidth) * 0.69,
      groove(seam + 0.56, cutWidth),
    )
    const joint = max(groove(u + 0.24, cutWidth * 1.25), groove(u - 0.53, cutWidth))
    const crack = layers * (0.45 + warp) + joint * (0.42 + vein) * max(0, 1 - abs(v - phase))
    // 始终沿同一条射线内凹，保持连续闭合表面，攀爬路径可以顺着相邻三角形跨过棱线。
    const r = 1 - min(0.18, 0.145 * crack) + 0.12 * warp + 0.066 * chip
    point.set(a * r, b * r, c * r)
    left = max(left, -point.x)
    right = max(right, point.x)
    front = max(front, point.z)
    back = max(back, -point.z)
    top = max(top, point.y)
    const shade = 0.95 + 0.12 * chip - min(0.38, crack * 0.33)
    batch.vertex(point, tint, 1, shade, u * 0.72 + seed, seam * 0.58 + seed * 0.47)
  }
  // 还原配置尺寸和局部倾角；砂面以下保留石脚，移动底床时整块随锚点平移。
  for (let i = offset; i < batch.positions.length / 3; i++) {
    const k = 3 * i,
      p = batch.positions
    const h = 0.37 + (0.63 * p[k + 1]) / top
    p[k] = x + (p[k] * width) / (p[k] > 0 ? right : left) + lean * height * h
    p[k + 1] = base + height * h
    p[k + 2] = z + (p[k + 2] * depth) / (p[k + 2] > 0 ? front : back)
    batch.attributes[2 * i + 1] *= 0.4 + 0.6 * min(1, max(0, h + 0.11) * 2.2)
  }
  for (let i = 0; i < indices.length; i++) batch.indices.push(offset + indices[i])
}
