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
