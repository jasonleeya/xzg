import type * as THREE from 'three'
import { Matrix4 } from 'three'
import { shrimpSurvey, type ShrimpHabitat } from './shrimpHabitat.ts'
import {
  CELL_X,
  CELL_Z,
  COLS,
  ROWS,
  HALF_WIDTH,
  HALF_DEPTH,
  heightAt,
  cellIndex,
} from '../editor/terrain.ts'
const identity = new Matrix4()

// 鱼感知世界用的两张高度图查表接口。floor/plants 是向外扩过余量的
// 网格取值（O(1) 查表），surface 是原始的连续双线性采样，供鱼粮落点用。
export interface HabitatMap {
  shrimp?: ShrimpHabitat
  // 预留给水质系统，返回当前落脚点可食藻膜丰度 0–1。缺省按正常供给。
  algaeAt?(x: number, y: number, z: number): number
  // y 是查询者的高度：只统计该高度之下的最高实心面，拱洞、石檐下方
  // 因此可通过。缺省（鱼粮落点等旧调用）返回整列最高的实心面。
  floor(x: number, z: number, y?: number): number
  plants(x: number, z: number): number
  surface(x: number, z: number): number
}

// 将当前造景从正上方投影到和底砂同分辨率的网格。
// 石面是硬边界，水草只增加穿行代价。静态造景更新后才需要重算。
export function buildHabitat(heights: Float32Array, parts: { mesh: THREE.Mesh }[]): HabitatMap {
  const solid = heights.slice()
  const leaves = new Float32Array(heights.length)
  const shrimp = shrimpSurvey(heights)
  // 游鱼的实心高度图按层级存储：每个格子保留至多 6 级实心面（含底砂），
  // 5 厘米内的采样归为同一级、取组内最高点作顶面。拱桥沉木、石檐等悬空
  // 造景因此不会把下方空隙当成实心柱——旧的单层最大值投影会让锦鲤在
  // 视觉上很宽敞的拱洞里反复触发脱困。查询 floor(x, z, y) 只统计鱼身
  // 高度之下的最高实心面；不传高度时返回最高面，保持鱼粮落点等旧语义。
  const LEVELS = 6
  const GAP = 0.05
  const cells = (COLS + 1) * (ROWS + 1)
  const raw = new Float32Array(cells * LEVELS)
  const rawCount = new Uint8Array(cells)
  const expanded = new Float32Array(cells * LEVELS)
  const expandedCount = new Uint8Array(cells)
  function insert(grid: Float32Array, count: Uint8Array, i: number, h: number) {
    const base = i * LEVELS
    for (let k = 0; k < count[i]; k++) {
      if (Math.abs(grid[base + k] - h) <= GAP) {
        if (h > grid[base + k]) grid[base + k] = h
        return
      }
    }
    if (count[i] < LEVELS) {
      grid[base + count[i]] = h
      count[i]++
      return
    }
    // 层级已满时并入数值最近的层（取更高），近似特别密集的竖直木壁。
    let nearest = 0
    for (let k = 1; k < LEVELS; k++)
      if (Math.abs(grid[base + k] - h) < Math.abs(grid[base + nearest] - h)) nearest = k
    if (h > grid[base + nearest]) grid[base + nearest] = h
  }
  for (let i = 0; i < cells; i++) insert(raw, rawCount, i, heights[i])
  for (const { mesh } of parts) {
    if (!mesh.visible) continue
    const { position: local, info } = mesh.geometry.attributes
    if (!local?.count) continue
    if (mesh.matrixAutoUpdate) mesh.updateMatrix()
    const position = mesh.matrix.equals(identity) ? local : local.clone().applyMatrix4(mesh.matrix)
    const kind = info?.getX(0) ?? 1
    if (kind === 3) {
      shrimp.plant(mesh.geometry, position)
      for (let i = 0; i < position.count; i++) {
        const x = Math.round((position.getX(i) + HALF_WIDTH) / CELL_X)
        const z = Math.round((position.getZ(i) + HALF_DEPTH) / CELL_Z)
        const at = cellIndex(x, z)
        leaves[at] = Math.max(leaves[at], position.getY(i))
      }
    }
    // 没有 info 的新网格默认为硬景，也可用 userData.solid 明确指定。
    if (!(mesh.userData.solid ?? (kind === 1 || kind === 8 || kind >= 9))) continue
    if (kind === 8) shrimp.trunk(mesh.geometry, position)
    // 用重心坐标插值每个三角形的高度，保留石块的倾斜和凹凸。
    const indices = mesh.geometry.index?.array
    for (let i = 0; i < (indices?.length ?? position.count); i += 3) {
      const a = indices?.[i] ?? i,
        b = indices?.[i + 1] ?? i + 1,
        c = indices?.[i + 2] ?? i + 2
      shrimp.slice(position, a, b, c, kind === 8 ? 'wood' : 'rock')
      const ax = (position.getX(a) + HALF_WIDTH) / CELL_X
      const az = (position.getZ(a) + HALF_DEPTH) / CELL_Z
      const bx = (position.getX(b) + HALF_WIDTH) / CELL_X
      const bz = (position.getZ(b) + HALF_DEPTH) / CELL_Z
      const cx = (position.getX(c) + HALF_WIDTH) / CELL_X
      const cz = (position.getZ(c) + HALF_DEPTH) / CELL_Z
      const det = (bx - ax) * (cz - az) - (bz - az) * (cx - ax)
      if (Math.abs(det) < 1e-8) continue
      const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx)))
      const right = Math.min(COLS, Math.floor(Math.max(ax, bx, cx)))
      const near = Math.max(0, Math.ceil(Math.min(az, bz, cz)))
      const far = Math.min(ROWS, Math.floor(Math.max(az, bz, cz)))
      for (let z = near; z <= far; z++)
        for (let x = left; x <= right; x++) {
          const u = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / det
          const v = ((z - az) * (bx - ax) - (x - ax) * (bz - az)) / det
          if (u < 0 || v < 0 || u + v > 1) continue
          const height = (1 - u - v) * position.getY(a) + u * position.getY(b) + v * position.getY(c)
          const at = cellIndex(x, z)
          shrimp.hit(at, height, det < 0)
          insert(raw, rawCount, at, height)
          solid[at] = Math.max(solid[at], height)
        }
    }
    shrimp.closeMesh()
  }
  // 向外扩约 1.6 cm，给水草遮蔽的宽度留余量。可直接查表，逐帧无需射线求交。
  function expand(data: Float32Array) {
    const out = data.slice()
    for (let z = 0; z <= ROWS; z++)
      for (let x = 0; x <= COLS; x++) {
        const i = cellIndex(x, z)
        for (let v = Math.max(0, z - 3); v <= Math.min(ROWS, z + 3); v++) {
          for (let u = Math.max(0, x - 3); u <= Math.min(COLS, x + 3); u++)
            out[i] = Math.max(out[i], data[cellIndex(u, v)])
        }
      }
    return (x: number, z: number) => {
      const i = Math.min(COLS, Math.max(0, Math.round((x + HALF_WIDTH) / CELL_X)))
      const j = Math.min(ROWS, Math.max(0, Math.round((z + HALF_DEPTH) / CELL_Z)))
      return out[cellIndex(i, j)]
    }
  }
  // 实心层的扩张同样是邻域并集：鱼身宽度内的任何实心面都会被算进 floor。
  for (let z = 0; z <= ROWS; z++)
    for (let x = 0; x <= COLS; x++) {
      const i = cellIndex(x, z)
      for (let v = Math.max(0, z - 3); v <= Math.min(ROWS, z + 3); v++)
        for (let u = Math.max(0, x - 3); u <= Math.min(COLS, x + 3); u++) {
          const j = cellIndex(u, v)
          for (let k = 0; k < rawCount[j]; k++) insert(expanded, expandedCount, i, raw[j * LEVELS + k])
        }
    }
  function floorAt(x: number, z: number, y = Infinity) {
    const i = cellIndex(
      Math.min(COLS, Math.max(0, Math.round((x + HALF_WIDTH) / CELL_X))),
      Math.min(ROWS, Math.max(0, Math.round((z + HALF_DEPTH) / CELL_Z))),
    )
    const base = i * LEVELS
    // 半格容差：贴着某个实心面顶部游过的鱼仍按接触处理，保留鱼身余量。
    const limit = y + GAP / 2
    let best = -Infinity
    let lowest = Infinity
    for (let k = 0; k < expandedCount[i]; k++) {
      const h = expanded[base + k]
      if (h <= limit && h > best) best = h
      if (h < lowest) lowest = h
    }
    // 查询高度低于全部实心面（钻进砂里）时返回最低面，让避障代价生效。
    return best === -Infinity ? lowest : best
  }
  // 饲料落点使用原始表面，游鱼使用分层 floor 预留鱼身宽度。
  return {
    floor: floorAt,
    plants: expand(leaves),
    surface: (x, z) => heightAt(solid, x, z),
    shrimp: shrimp.finish(),
  }
}
