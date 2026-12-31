import { scenery } from '../config/scenery.ts'
import * as THREE from 'three'
import { buildHabitat } from './habitat.ts'
import { stone } from './stone.ts'
import { addPlant, plantedBanks, type PlantLibrary, type PlantRoot } from './plants.ts'
import { Batch, V, rand, rnd, mul, mix, resetSeed } from '../geometry.ts'
import { makeBed } from './bed.ts'
import { makePebbles } from './pebbles.ts'
import { driftwood } from './driftwood.ts'
import { baseHeight, heightAt } from '../editor/terrain.ts'
const { sin, cos, abs, max, min, exp, pow } = Math

// 预设石景表：[中心 x, z, 半长 w, 高 h, 半深 d, 倾斜 lean]，单位为场景单位。
const rocks = [
  [-1.14, -0.23, 0.43, 1.06, 0.4, 0.29],
  [-0.76, -0.19, 0.25, 0.67, 0.3, 0.14],
  [-1.48, -0.07, 0.26, 0.65, 0.27, 0.16],
  [-0.93, 0.09, 0.24, 0.48, 0.23, 0.23],
  [-0.52, -0.16, 0.2, 0.41, 0.21, 0.19],
  [-1.32, 0.25, 0.27, 0.34, 0.23, -0.06],
  [-0.64, 0.27, 0.18, 0.21, 0.17, 0.12],
  [-0.39, 0.07, 0.18, 0.17, 0.18, 0.12],
  [1.08, -0.19, 0.43, 0.75, 0.38, -0.24],
  [1.39, 0.012, 0.28, 0.47, 0.32, -0.12],
  [0.78, -0.2, 0.2, 0.5, 0.29, -0.18],
  [0.82, 0.19, 0.29, 0.34, 0.22, -0.14],
  [0.47, 0.075, 0.16, 0.22, 0.18, -0.12],
  [1.54, 0.34, 0.15, 0.21, 0.15, -0.05],
  [1.1, 0.38, 0.16, 0.17, 0.14, -0.04],
]
// 环境遮蔽：距每块预设石头越近越暗。遮蔽权重只作用于预设石景，
// 清空预设时将其关闭。
function ao(x: number, z: number) {
  let shade = 1
  for (const [px, pz, width, , depth] of rocks) {
    const distance = Math.hypot((x - px) / width, (z - pz) / depth)
    shade *= 1 - 0.56 * exp(-max(0, distance - 0.78) * 3.2)
  }
  return max(0.26, shade)
}
function rockGroup(batch: Batch) {
  for (const [x, z, width, height, depth, lean] of rocks) stone(batch, x, z, width, height, depth, lean)
}

// 预设水草丛。type 0 直叶（苦草）、1 披针叶（水榕）、2 小圆叶（前景）。
function garden(batch: Batch, placement: ItemPlacement | null = null) {
  const greens = [
    [0.24, 0.64, 0.183],
    [0.52, 0.78, 0.16],
    [0.105, 0.48, 0.215],
    [0.54, 0.7, 0.24],
    [0.16, 0.55, 0.15],
    [0.22, 0.74, 0.34],
  ]
  const kind = placement?.kind
  const selected =
    kind === 'grass' || kind === 'fern' || kind === 'red' ? scenery[kind][placement.variant ?? 0] : null
  const widthScale = selected?.widthScale ?? 1
  const nodesPerUnit = kind === 'red' ? scenery.red[placement.variant ?? 0].nodesPerUnit : 16
  function leaf(
    root: THREE.Vector3,
    angle: number,
    height: number,
    span: number,
    width: number,
    color: number[],
    type: number,
    drift = 0,
    flex = 0,
  ) {
    const dx = cos(angle),
      dz = sin(angle),
      phase = rnd(-3, 3),
      twist = rnd(-1.32, 1.32)
    // 背景密植区以粗网格保留轮廓，把面数留给近景模型。编辑器单株保留完整细分。
    const cols = type === 2 ? 1 : 2,
      rows = type === 0 ? (placement ? 12 : 9) : type === 2 ? (placement ? 3 : 2) : placement ? 6 : 4
    const curve = type === 0 ? 0.95 : rnd(0.8, 1.56)
    batch.grid(cols, rows, (u, t) => {
      const side = u * 2 - 1
      const reach = span * pow(t, 1.37)
      const amp = type === 0 ? 0.063 : 0.011
      const sway = amp * sin(t * 6.9 + phase) * t
      const variantWidth =
        widthScale *
        width *
        (type === 0 ? pow(1 - t, 0.56) : pow(max(0, sin(t * Math.PI)), 0.63)) *
        (1 + 0.074 * sin(t * 16))
      let up = height * (t + curve * t * (1 - t))
      if (type === 0) up = height * t
      if (type === 1) up -= abs(side) * variantWidth * 0.29
      const across = angle + twist * t
      let point = V(
        root.x + dx * reach + drift * t * t - dz * sway - sin(across) * variantWidth * side,
        root.y + up,
        root.z + dz * reach + dx * sway + cos(across) * variantWidth * side,
      )
      point.x = max(-1.775, min(1.775, point.x))
      point.z = max(-0.762, min(0.762, point.z))
      batch.vertex(
        point,
        mul(color, 0.65 + 0.35 * t + 0.13 * (1 - abs(side))),
        3,
        flex + t * t * (height * 0.7 + width),
        side,
        t,
      )
    })
  }
  // 一丛从根部散开的叶簇，n 片叶子绕根旋转、越靠后越矮。
  function tuft(x: number, z: number, height: number, count: number, kind: number, color: number[]) {
    batch.anchor(x, z)
    const root = V(x, baseHeight(x, z) - 0.021, z)
    const direction = -Math.sign(x) * rnd(0.055, 0.267)
    for (let i = 0; i < count; i++) {
      const angle = i * 2.399 + z * 10,
        t = i / count
      const leafHeight = height * (1 - 0.68 * t) * rnd(0.68, 1.14)
      const leafWidth =
        kind === 0 ? rnd(0.009, 0.026) : kind === 2 ? rnd(0.003, 0.009) : height * rnd(0.05, 0.125)
      leaf(
        root,
        angle,
        leafHeight,
        height * (0.14 + 0.56 * t) * rnd(0.58, 1),
        leafWidth,
        mul(color, rnd(0.58, 1.3)),
        kind,
        direction * leafHeight,
      )
    }
  }
  // 有茎草（红宫廷）：一根弯曲主茎，沿茎每节长三片轮生叶，茎本身也画成条带。
  function stem(x: number, z: number, height: number, color: number[]) {
    batch.anchor(x, z)
    const root = V(x, baseHeight(x, z) - 0.04, z)
    const angle = rnd(0, 6.28),
      dx = rnd(-0.16, 0.16),
      dz = rnd(-0.09, 0.09)
    const point = (t: number) =>
      V(x + dx * t * t + 0.042 * sin(angle + t * 5) * t, root.y + height * t, z + dz * t)
    const count = Math.ceil(height * nodesPerUnit)
    for (let k = 0; k < count; k++) {
      const u = k / count,
        base = point(u),
        leafAngle = k * 2.4 + angle
      const leafSize = rnd(0.065, 0.125) * (0.66 + 0.45 * sin(u * 2.7))
      for (let i = 0; i < 3; i++) {
        const leafColor = mul(color, (0.54 + 0.67 * u) * rnd(0.85, 1.05))
        leaf(
          base,
          leafAngle + 2.094 * i,
          leafSize * rnd(0.6, 1),
          leafSize * rnd(0.59, 1.1),
          leafSize * rnd(0.18, 0.34),
          leafColor,
          1,
          0,
          u * u * height * 0.52,
        )
      }
    }
    batch.grid(3, count, (a, t) => {
      const p = point(t)
      p.x += 0.004 * cos(a * 6.283)
      p.z += 0.004 * sin(a * 6.283)
      batch.vertex(p, mul(color, 0.82), 3, t * t * height * 0.52, 1, t)
    })
  }
  if (placement) {
    const { x, z, kind, size, variant = 0, stage = 2 } = placement
    // 生长阶段影响株高、叶片数量和分枝，保持独立于用户设置的整体尺寸。
    const scale = size * [0.32, 0.66, 1][stage]
    if (kind === 'red') {
      const { height, sideHeight, color } = scenery.red[variant]
      stem(x, z, height * scale, color)
      for (let i = 0; i < stage; i++)
        stem(x + (i === 0 ? -0.048 : 0.048) * size, z + 0.03 * size, sideHeight * scale, color)
    } else if (kind === 'grass' || kind === 'fern') {
      const { height, leaves, color } = scenery[kind][variant]
      tuft(x, z, height * scale, leaves[stage], kind === 'grass' ? 0 : 1, color)
    }
    return
  }
  // 预设布局：后景高草、中景有茎草、中前景丛生，前景铺地毯式小圆叶。
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 18; i++) {
      const x = sign * rnd(0.79, 1.694),
        z = rnd(-0.704, -0.47)
      tuft(x, z, rnd(0.68, 1.26), 12, 0, greens[i % 6])
    }
    for (let i = 0; i < 32; i++) {
      const x = sign * rnd(0.37, 1.63),
        z = rnd(-0.68, -0.32)
      const height = min(1.25, rnd(0.58, 0.97) * (0.35 + abs(x) * 0.6))
      const bronze = sign > 0 && x > 0.83 && x < 1.32
      stem(x, z, height, bronze ? [0.79, 0.285, 0.132] : greens[(i + 1) % 5])
    }
    for (let i = 0; i < 66; i++) {
      const x = sign * rnd(0.36, 1.7),
        z = rnd(-0.48, 0.56)
      let height = rnd(0.19, 0.52) * (0.92 - 0.76 * z) * min(1, abs(x) * 1.6)
      if (abs(x) > 1.49) height *= 1.36
      if (ao(x, z) < 0.57) continue
      tuft(x, z, height, 12, i % 4 === 1 ? 0 : 1, greens[i % 6])
    }
    for (let i = 0; i < 335; i++) {
      const x = sign * rnd(0.24, 1.735),
        z = rnd(-0.43, 0.733)
      if (abs(x) < 0.36 + z * 0.63 + 0.15 * sin(z * 9) || ao(x, z) < 0.49) continue
      const height = rnd(0.047, 0.178) * (0.84 + 0.24 * sin(15 * x + z * 8))
      tuft(x, z, height, 8, 2, greens[i % 5])
    }
  }
  // Plant a tight carpet of small round leaves around the stones and on their ledges.
  for (let i = 0; i < 410; i++) {
    const sign = i % 2 ? 1 : -1,
      x = sign * rnd(0.34, 1.675),
      z = rnd(0.04, 0.72)
    if (abs(x) < 0.49 + z * 0.67 + 0.12 * sin(11 * z) || ao(x, z) < 0.45) continue
    const color = mul([0.41, 0.78, 0.187], 0.79 + 0.36 * sin(x * 11 + 4 * z))
    tuft(x, z, rnd(0.08, 0.169), 6, 1, color)
  }
  for (let i = 0; i < 18; i++) {
    const sign = i % 2 ? -1 : 1
    const x = sign * rnd(1.48, 1.69)
    stem(x, rnd(-0.32, 0.1), rnd(0.65, 1.06), i % 4 === 0 ? [0.69, 0.26, 0.116] : greens[i % 5])
  }
  for (let i = 0; i < 42; i++) {
    const sign = i % 2 ? 1 : -1
    const x = sign * rnd(0.53, 1.65)
    const z = rnd(0.18, 0.39)
    tuft(x, z, rnd(0.24, 0.56), 10, 1, greens[i % 5])
  }
  for (let i = 0; i < 22; i++) {
    const sign = i % 2 ? 1 : -1
    const x = sign * rnd(0.22, 0.53),
      z = rnd(-0.72, -0.57)
    stem(x, z, rnd(0.16, 0.43), greens[i % 6])
  }
}
// 砂面和四个剖面共享一套高度。只更新位置和法线，不反复分配网格。
export function makeGarden(scene: THREE.Object3D, material: THREE.Material, library?: PlantLibrary) {
  resetSeed()
  const bedTerrain = makeBed(scene, material, ao)
  const updatePebbles = makePebbles(scene, material)
  // anchored：预设石景与水草的合批网格（带根部锚点，改砂时整组平移）。
  const anchored: BatchEntry[] = []
  function build(make: (batch: Batch, plants: PlantRoot[]) => void, isPreset = false): BatchEntry {
    const batch = new Batch()
    const plants: PlantRoot[] = []
    make(batch, plants)
    const mesh = batch.mesh(material, scene)
    if (plants.length) mesh.geometry.userData.shrimpPlants = plants
    const coords = mesh.geometry.attributes.position as THREE.BufferAttribute
    const initial = coords.array.slice() as Float32Array
    const roots = batch.roots.map(({ x, z, start }, i) => {
      const end = batch.roots[i + 1]?.start ?? initial.length
      const base = baseHeight(x, z)
      let height = 0
      if (plants.length) for (let k = start + 1; k < end; k += 3) height = max(height, initial[k] - base)
      return { x, z, start, end, base, height, dy: NaN }
    })
    return { mesh, roots, coords, initial, isPreset }
  }
  anchored.push(
    build(rockGroup, true),
    build((b) => garden(b), true),
  )
  if (library) anchored.push(build((batch, plants) => plantedBanks(batch, plants, library), true))
  anchored.push(build((b) => driftwood(b, { x: -1.03, z: 0.32, size: 1.04, variant: 3 }), true))
  let extras: BatchEntry[] = []
  let lastItems = ''
  function syncItems(items: ItemPlacement[]) {
    const key = JSON.stringify(items)
    if (key === lastItems) return
    lastItems = key
    // 按存档内容复用未变化的网格，增删一株不再重建整缸。
    const previous = new Map<string, BatchEntry[]>()
    for (const part of extras) {
      if (!previous.has(part.key)) previous.set(part.key, [])
      previous.get(part.key).push(part)
    }
    extras = items.map((item) => {
      const key = JSON.stringify(item)
      const existing = previous.get(key)?.pop()
      if (existing) return existing
      resetSeed(item.seed)
      const part = build((batch, plants) => {
        const { x, z, size, variant = 0, angle = 0 } = item
        if (item.kind === 'botanical') {
          if (!library) throw Error('水草资源尚未载入')
          addPlant(batch, plants, library, item)
          return
        }
        if (item.kind === 'rock') {
          const { halfWidth, height, halfDepth, lean, color, companion } = scenery.rock[variant]
          stone(batch, x, z, halfWidth * size, height * size, halfDepth * size, lean, 9, color)
          if (companion) {
            const { offset, halfWidth, height, halfDepth, lean } = companion
            stone(
              batch,
              x + offset * size,
              z,
              halfWidth * size,
              height * size,
              halfDepth * size,
              lean,
              8,
              color,
            )
          }
        } else if (item.kind === 'wood') driftwood(batch, item)
        else garden(batch, item)
        // 同一角度也作用于每条侧枝的根部，所有顶点限制在缸内。
        const rotation = (angle * Math.PI) / 180
        function rotate(x0: number, z0: number) {
          const dx = x0 - x,
            dz = z0 - z
          return [
            max(-1.793, min(1.793, x + cos(rotation) * dx - sin(rotation) * dz)),
            max(-0.773, min(0.773, z + sin(rotation) * dx + cos(rotation) * dz)),
          ]
        }
        for (let j = 0; j < batch.positions.length; j += 3) {
          const [px, pz] = rotate(batch.positions[j], batch.positions[j + 2])
          batch.positions[j] = px
          batch.positions[j + 2] = pz
        }
        for (const [index, root] of batch.roots.entries()) {
          const [px, pz] = rotate(root.x, root.z)
          const shift = baseHeight(px, pz) - baseHeight(root.x, root.z)
          const end = batch.roots[index + 1]?.start ?? batch.positions.length
          for (let k = root.start + 1; k < end; k += 3) batch.positions[k] += shift
          root.x = px
          root.z = pz
        }
      })
      part.key = key
      return part
    })
    for (const unused of previous.values())
      for (const { mesh } of unused) {
        scene.remove(mesh)
        mesh.geometry.dispose()
      }
  }
  function update(state: GardenState, sandOnly = false) {
    const { heights, preset, items } = state
    syncItems(items)
    bedTerrain.update(state, preset && !sandOnly)
    updatePebbles(state, sandOnly)
    for (const part of [...anchored, ...extras]) {
      const { coords, initial, roots, mesh, isPreset } = part
      mesh.visible = !sandOnly && (!isPreset || preset)
      if (!mesh.visible) continue
      let moved = false
      for (const root of roots) {
        const dy = heightAt(heights, root.x, root.z) - root.base
        if (root.dy === dy) continue
        root.dy = dy
        moved = true
        // 高株接近水面时压缩整株的高度，避免只把叶尖切平。
        const ratio = root.height > 0 ? min(1, (1.667 - root.base - dy) / root.height) : 1
        for (let k = root.start + 1; k < root.end; k += 3)
          coords.array[k] = min(1.667, root.base + dy + (initial[k] - root.base) * ratio)
      }
      if (moved) coords.needsUpdate = true
    }
  }
  function habitat(heights: Float32Array) {
    return buildHabitat(heights, [...anchored, ...extras])
  }
  return { update, pickSurface: bedTerrain.pickSurface, habitat }
}

// 造景批次：合批网格 + 每株的根部锚点区间 + 顶点数组快照，用于改砂后平移。
interface BatchEntry {
  key?: string
  mesh: THREE.Mesh
  roots: { x: number; z: number; start: number; end: number; base: number; dy: number; height: number }[]
  coords: THREE.BufferAttribute
  initial: Float32Array
  isPreset: boolean
}
interface ItemPlacement {
  kind: 'rock' | 'wood' | 'grass' | 'fern' | 'red' | 'botanical'
  x: number
  z: number
  size: number
  seed: number
  variant?: number
  stage?: number
  angle?: number
}
interface GardenState {
  heights: Float32Array
  preset: boolean
  items: ItemPlacement[]
  // 完整布局里还有分层与石子，bed/pebbles 的更新函数会用到。
  layers: unknown
  pebbles: unknown
}
