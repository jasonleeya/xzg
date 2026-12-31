import { W, D } from '../water/optics.ts'
import type { ShrimpHabitat } from '../aquascape/shrimpHabitat.ts'

type Site = { x: number; z: number }
const { abs, round, ceil, hypot } = Math
export const limitX = W - 0.058,
  limitZ = D - 0.058

// 在底砂上检查虾身所在的高度。允许走进叶片下面和悬空的岩洞。
export function openSand(h: ShrimpHabitat, x: number, z: number) {
  return abs(x) <= limitX && abs(z) <= limitZ && !h.blocked(x, h.ground(x, z) + 0.038, z, 0.021)
}
export function walkable(h: ShrimpHabitat, a: Site, b: Site) {
  const dx = b.x - a.x,
    dz = b.z - a.z
  const steps = Math.max(1, ceil(hypot(dx, dz) / 0.017))
  for (let i = 1; i <= steps; i++) {
    if (!openSand(h, a.x + (dx * i) / steps, a.z + (dz * i) / steps)) return false
  }
  return true
}

// 直线被挡才搜索砂面路径。网格只在首次寻路时建立，造景重建后旧缓存可回收。
const spacing = 0.04,
  cols = 87,
  rows = 37
const point = (i: number) => ({
  x: ((i % cols) - 43) * spacing,
  z: (Math.floor(i / cols) - 18) * spacing,
})
const grid = new WeakMap<ShrimpHabitat, Uint8Array>()
const previous = new Int32Array(cols * rows),
  queue = new Int32Array(cols * rows)
export function walkPath(h: ShrimpHabitat, from: Site, to: Site): Site[] | null {
  if (walkable(h, from, to)) return [to]
  let free = grid.get(h)
  if (!free) {
    free = Uint8Array.from({ length: rows * cols }, (_, i) => {
      const p = point(i)
      return +openSand(h, p.x, p.z)
    })
    grid.set(h, free)
  }
  const start = (round(from.z / spacing) + 18) * cols + round(from.x / spacing) + 43
  previous.fill(-1)
  let head = 0,
    tail = 0
  for (const d of [0, 1, -1, cols, -cols, cols - 1, cols + 1, -cols + 1, -cols - 1]) {
    const i = start + d
    if (!free[i] || Math.abs(point(i).x - from.x) > 0.07 || !walkable(h, from, point(i))) continue
    previous[i] = i
    queue[tail++] = i
  }
  while (head < tail) {
    let i = queue[head++]
    const p = point(i)
    if (hypot(p.x - to.x, p.z - to.z) < 0.075 && walkable(h, p, to)) {
      const path = [to]
      while (true) {
        path.push(point(i))
        if (previous[i] === i) break
        i = previous[i]
      }
      const compact: Site[] = []
      let a = from,
        k = path.length - 1
      while (k >= 0) {
        let j = 0
        while (j < k && !walkable(h, a, path[j])) j++
        compact.push((a = path[j]))
        k = j - 1
      }
      return compact
    }
    for (const d of [1, -1, cols, -cols]) {
      const next = i + d
      if (!free[next] || previous[next] !== -1 || abs((i % cols) - (next % cols)) > 1) continue
      if (!walkable(h, p, point(next))) continue
      previous[next] = i
      queue[tail++] = next
    }
  }
  return null
}
type XYZ = Site & { y: number }
// 规划和执行使用相同的腹部、背甲净空。水草不占用硬景体积。
export function swimClear(h: ShrimpHabitat, x: number, y: number, z: number) {
  return (
    abs(x) <= limitX &&
    abs(z) <= limitZ &&
    y >= h.ground(x, z) &&
    !h.blocked(x, y + 0.035, z, 0.021) &&
    !h.blocked(x, y + 0.007, z, 0.006)
  )
}

// 从脚下逐段验证真正要游的直线，不能先假设垂直升高，再执行一条斜线。
export function swimExit(h: ShrimpHabitat, p: XYZ, yaw: number, ceiling: number, retry = 0) {
  const { cos, sin, min, max } = Math
  let best: XYZ | undefined,
    bestScore = -Infinity
  const clearStart = swimClear(h, p.x, p.y, p.z)
  for (const lift of [0.028, 0.115, 0.235, -0.055, 0.39]) {
    const y = min(ceiling, p.y + lift)
    for (let k = 0; k < 20; k++) {
      const dir = yaw + 2.4 * k,
        dx = cos(dir),
        dz = sin(dir)
      for (const run of [0.15, 0.27, 0.46, 0.68]) {
        const x = p.x + run * dx,
          z = p.z + run * dz
        if (abs(x) > limitX || abs(z) > limitZ) break
        const length = hypot(y - p.y, run)
        const steps = ceil(length / 0.009)
        let clear = true
        for (let i = 1; i <= steps; i++) {
          const t = i / steps,
            tx = p.x + t * run * dx,
            ty = p.y + t * (y - p.y),
            tz = p.z + t * run * dz
          if (swimClear(h, tx, ty, tz)) continue
          // 贴壁起游时体积探针可能跨过表面，只允许在最初几毫米内沿外侧离开。
          if (!clearStart && t * length < 0.04 && !h.blocked(tx, ty + 0.028, tz, 0.005)) continue
          clear = false
          break
        }
        if (!clear) continue
        let open = openSand(h, x, z)
        const floor = h.ground(x, z)
        for (let v = y - 0.016; open && v > floor; v -= 0.016) open = swimClear(h, x, v, z)
        const score =
          (open ? 2 - abs(run - min(0.46, 0.15 + 0.12 * retry)) : run) +
          0.055 * cos(dir - yaw) -
          abs(lift) * 0.32
        if (score > bestScore) {
          bestScore = score
          best = { x, y, z }
        }
        if (open && run >= min(0.46, 0.15 + 0.12 * retry)) break
      }
    }
    if (bestScore > 1) break
  }
  return best
}
