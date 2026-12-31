import type { BufferGeometry, BufferAttribute, InterleavedBufferAttribute } from 'three'
import {
  CELL_X,
  CELL_Z,
  COLS,
  ROWS,
  HALF_WIDTH as W,
  HALF_DEPTH as D,
  heightAt,
  cellIndex,
} from '../editor/terrain.ts'
import { H } from '../water/optics.ts'
import { cherry } from '../config/shrimp/index.ts'

type XYZ = { x: number; y: number; z: number }
type Hard = 'wood' | 'rock'
export type ShrimpPoint = XYZ & {
  nx: number
  ny: number
  nz: number
  kind: Hard | 'base' | 'overhang' | 'plant'
  flex?: number
}
export interface ShrimpHabitat {
  ground(x: number, z: number): number
  blocked(x: number, y: number, z: number, radius?: number): boolean
  shelters: ShrimpPoint[]
  climbs: ShrimpPoint[][]
}

// 与 water/materials.ts 的水草顶点位移保持一致，沿茎叶攀爬时随水流摇摆。
export function swayShrimpPoint<T extends XYZ>(
  { x, y, z, flex = 0 }: ShrimpPoint,
  time: number,
  out: T,
): T {
  out.x = x
  out.y = y
  out.z = z
  if (flex) {
    out.x +=
      flex *
      (0.054 * Math.sin(1.75 * time + x * 3 + z * 5 + y * 1.32) +
        0.032 * Math.sin(0.92 * time + 4 * z) +
        0.06)
    out.z += flex * 0.035 * Math.cos(1.4 * time + y + 5 * out.x)
  }
  return out
}

type Attr = BufferAttribute | InterleavedBufferAttribute
const { abs, min, max, round, hypot } = Math
const inTank = (x: number, z: number) => abs(x) < W - 0.065 && abs(z) < D - 0.065
const distance = (a: XYZ, b: XYZ) => hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const point = (x: number, y: number, z: number, kind: ShrimpPoint['kind']): ShrimpPoint => ({
  x,
  y,
  z,
  kind,
  nx: 0,
  ny: 1,
  nz: 0,
})
function normal(p: ShrimpPoint, x: number, y: number, z: number) {
  const len = hypot(x, y, z)
  if (len > 1e-8) {
    p.nx = x / len
    p.ny = y / len
    p.nz = z / len
  }
}

// 只在造景改变后采样。高度列记录每层实心区间，保留桥洞、石檐、斜木下的空间。
export function shrimpSurvey(heights: Float32Array, plantPassageCm = cherry.plantPassageCm) {
  const passage = plantPassageCm / 25
  const sand = heights.slice()
  const ground = (x: number, z: number) => heightAt(sand, x, z)
  const columns: number[][] = new Array(sand.length)
  const crossings: number[][] = new Array(sand.length)
  const touched: number[] = []
  const climbs: ShrimpPoint[][] = [],
    shelters: ShrimpPoint[] = []
  let hard = false
  function hit(at: number, y: number, up: boolean) {
    hard = true
    const column = crossings[at] ?? (crossings[at] = [])
    if (!column.length) touched.push(at)
    column.push((up ? 1 : -1) * max(0.001, y))
  }
  // 每个造景独立配对上下表面，同高的两件造景仍各自保留体积。
  function closeMesh() {
    for (const at of touched) {
      const column = crossings[at]
      const solid = columns[at] ?? (columns[at] = [])
      column.sort((a, b) => abs(b) - abs(a))
      let prev = Infinity,
        depth = 0
      // 按朝向累计覆盖层数，重叠的石块不会相互挖空。合并同一条边重复命中。
      for (const h of column) {
        if (abs(h - prev) < 1e-6) continue
        prev = h
        if (h > 0) {
          if (depth++ === 0) solid.push(h)
        } else if (depth > 0 && --depth === 0) solid.push(-h)
      }
      if (depth > 0) solid.push(0)
      column.length = 0
    }
    touched.length = 0
  }
  function blocked(x: number, y: number, z: number, radius = 0) {
    const u = (x + W) / CELL_X,
      v = (z + D) / CELL_Z
    const x0 = max(0, round(u - radius / CELL_X)),
      x1 = min(COLS, round(u + radius / CELL_X))
    const z0 = max(0, round(v - radius / CELL_Z)),
      z1 = min(ROWS, round(v + radius / CELL_Z))
    for (let j = z0; j <= z1; j++)
      for (let i = x0; i <= x1; i++) {
        const col = columns[cellIndex(i, j)]
        if (!col) continue
        const dx = max(0, abs(i - u) - 0.5) * CELL_X,
          dz = max(0, abs(j - v) - 0.5) * CELL_Z
        const room = radius * radius - dx * dx - dz * dz
        for (let k = 0; k < col.length; k += 2) {
          const dy = max(0, y - col[k], col[k + 1] - y)
          if (dy * dy <= room) return true
        }
      }
    return false
  }
  // 每隔约 2 cm 取一条纵切线。共享边上的两个交点相连，陡壁和悬挑处也沿真实表面走。
  type Edge = { a: ShrimpPoint; b: ShrimpPoint; next?: Edge; reverse?: Edge }
  const ends = new Map<number, Edge>(),
    entries: Edge[] = []
  function link(a: ShrimpPoint, b: ShrimpPoint, axis: number) {
    const key = ((round(a.x * 1e5) * 200000 + round(a.z * 1e5)) * 200000 + round(a.y * 1e5)) * 2 + axis
    const edge: Edge = { a, b },
      other = ends.get(key)
    if (other) {
      edge.next = other
      other.next = edge
      ends.delete(key)
    } else ends.set(key, edge)
    if (a.y <= ground(a.x, a.z) && b.y > ground(b.x, b.z)) entries.push(edge)
    return edge
  }
  // 将每个三角形与固定的 X / Z 平面求交；切面稍许错开整齐网格，避免正好经过顶点。
  function slice(p: Attr, a: number, b: number, c: number, kind: Hard) {
    const step = kind === 'wood' ? 0.025 : 0.085
    const ax = p.getX(a),
      ay = p.getY(a),
      az = p.getZ(a)
    const bx = p.getX(b),
      by = p.getY(b),
      bz = p.getZ(b)
    const cx = p.getX(c),
      cy = p.getY(c),
      cz = p.getZ(c)
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay)
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az)
    const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    for (let axis = 0; axis < 2; axis++) {
      const A = axis ? ax : az,
        B = axis ? bx : bz,
        C = axis ? cx : cz
      const last = max(A, B, C)
      for (let v = Math.ceil((min(A, B, C) - 0.01317) / step) * step + 0.01317; v < last; v += step) {
        let first: ShrimpPoint
        function intersect(u: number, w: number, i: number, j: number) {
          if (v < min(u, w) || v >= max(u, w)) return
          const f = (v - u) / (w - u)
          const at = (s: number, t: number) => s + (t - s) * f
          const q = point(
            at(p.getX(i), p.getX(j)),
            at(p.getY(i), p.getY(j)),
            at(p.getZ(i), p.getZ(j)),
            kind,
          )
          normal(q, nx, ny, nz)
          if (!first) first = q
          else if (distance(first, q) > 1e-6) {
            const one = link(first, q, axis),
              two = link(q, first, axis)
            one.reverse = two
            two.reverse = one
          }
        }
        intersect(A, B, a, b)
        intersect(B, C, b, c)
        intersect(C, A, c, a)
      }
    }
  }
  const plants: ShrimpPoint[][] = []
  const cover = new Map<number, ShrimpPoint>()
  const tile = (x: number, z: number) => round((x + W) * 12) * 32 + round((z + D) * 12)
  // garden 的条带自根向梢排列，uv.y 是沿叶身或茎的进度，叶片取中脉，圆茎取外壁。
  function plant(g: BufferGeometry, p: Attr) {
    const { uv, info, normal: n } = g.attributes
    const roots: import('./plants.ts').PlantRoot[] | undefined = g.userData.shrimpPlants
    if (roots) {
      for (const { x, z, paths } of roots) {
        if (inTank(x, z)) cover.set(tile(x, z), point(x, ground(x, z), z, 'plant'))
        // 只从实际出砂处向上。矮草保持可穿行，仅提供遮蔽。
        for (const line of paths) {
          const above = (j: number) => p.getY(j) - ground(p.getX(j), p.getZ(j))
          const first = line.findIndex((j) => above(j) > 0.002)
          if (first < 0 || (first === 0 && above(line[0]) > 0.06)) continue
          const path: ShrimpPoint[] = []
          for (let k = max(0, first - 1); k < line.length; k++) {
            const j = line[k]
            if (path.length && above(j) < 0) break
            const q = point(p.getX(j), p.getY(j), p.getZ(j), 'plant')
            q.flex = path.length ? info.getY(j) : 0
            if (n) normal(q, n.getX(j), n.getY(j), n.getZ(j))
            path.push(q)
          }
          if (path.length >= 3 && path.at(-1).y - ground(path[0].x, path[0].z) > 0.17) plants.push(path)
        }
      }
      return
    }
    if (!uv) return
    for (let i = 0; i < p.count; ) {
      const start = i
      while (i < p.count && uv.getY(i) === 0) i++
      const width = i - start
      while (i < p.count && uv.getY(i) > 0) i++
      if (!width) {
        i++
        continue
      }
      const mid = start + Math.floor(width / 2)
      const x = p.getX(mid),
        z = p.getZ(mid),
        y = ground(x, z)
      if (!inTank(x, z) || abs(p.getY(mid) - y) > 0.06) continue
      cover.set(tile(x, z), point(x, y, z, 'plant'))
      if (p.getY(i - width + mid - start) - y < 0.17) continue
      const path: ShrimpPoint[] = []
      for (let j = mid; j < i; j += width) {
        const q = point(p.getX(j), p.getY(j), p.getZ(j), 'plant')
        q.flex = info.getY(j)
        if (n) normal(q, n.getX(j), n.getY(j), n.getZ(j))
        path.push(q)
      }
      plants.push(path)
    }
  }
  const free = (x: number, z: number) => inTank(x, z) && !blocked(x, ground(x, z) + 0.035, z, 0.034)
  const clear = (p: ShrimpPoint) =>
    inTank(p.x, p.z) &&
    p.y < H - 0.065 &&
    !blocked(p.x + 0.039 * p.nx, p.y + 0.039 * p.ny, p.z + 0.039 * p.nz, 0.012)
  // 叶片有两面。选定一侧后沿叶片连续跟随，叶面接近垂直时也不突然翻身。
  // 在砂面与陡壁交界处略抬法线，使胸部留在底砂上方。
  function segmentClear(a: ShrimpPoint, b: ShrimpPoint) {
    const dot = a.nx * b.nx + a.ny * b.ny + a.nz * b.nz
    if (dot < -0.1) return false
    const n = max(2, Math.ceil(distance(a, b) / 0.008))
    for (let i = 1; i < n; i++) {
      const u = i / n,
        v = 1 - u
      const r = 0.039 / Math.sqrt(1 - 2 * u * v * (1 - dot))
      if (
        blocked(
          a.x * v + b.x * u + r * (a.nx * v + b.nx * u),
          a.y * v + b.y * u + r * (a.ny * v + b.ny * u),
          a.z * v + b.z * u + r * (a.nz * v + b.nz * u),
          0.013,
        )
      )
        return false
    }
    return true
  }
  function preparePoint(p: ShrimpPoint) {
    const floor = ground(p.x + 0.039 * p.nx, p.z + 0.039 * p.nz)
    const ny = min(0.85, (floor + 0.017 - p.y) / 0.039)
    if (p.ny < ny) {
      const r = hypot(p.nx, p.nz)
      if (r > 0.001) normal(p, p.nx, (ny * r) / Math.sqrt(1 - ny * ny), p.nz)
    }
  }
  function prepareRoute(path: ShrimpPoint[]) {
    let count = 1
    for (let j = 1; j < path.length; j++) {
      const p = path[j],
        prev = path[count - 1]
      if (distance(p, prev) < 0.0005) continue
      if (p.kind === 'plant' && prev.nx * p.nx + prev.ny * p.ny + prev.nz * p.nz < 0) {
        p.nx *= -1
        p.ny *= -1
        p.nz *= -1
      }
      preparePoint(p)
      if (!clear(p) || !segmentClear(prev, p)) break
      path[count++] = p
    }
    path.length = count
    return count > 2 && path.some((p) => p.y - path[0].y > 0.045)
  }
  const trunks: (() => void)[] = []
  // 沉木主干弯曲时，纵切线只能抵达一部分。顺着木纹逐圈走，前方有侧枝时换到相邻边。
  function trunk(g: BufferGeometry, p: Attr) {
    const { uv, normal: n } = g.attributes
    if (!uv || !n) return
    let w = 0
    while (w < p.count && uv.getY(w) === 0) w++
    if (w < 3 || w === p.count) return
    trunks.push(() => {
      let last: ShrimpPoint[][] = [],
        best: ShrimpPoint[] = []
      for (let i = 0; i + w <= p.count && (!i || uv.getY(i) > 0); i += w) {
        const next: ShrimpPoint[][] = []
        for (let j = 0; j < w; j++) {
          const k = i + j,
            x = p.getX(k),
            y = p.getY(k),
            z = p.getZ(k)
          const q = point(x, y, z, 'wood')
          normal(q, n.getX(k), n.getY(k), n.getZ(k))
          const dy = y - ground(x, z)
          preparePoint(q)
          if (dy < 0 || q.ny < -0.7 || !clear(q)) continue
          let route = [last[j], last[j + 1], last[j - 1]].find((r) => r && segmentClear(r.at(-1), q))
          if (!route && dy < 0.075) {
            for (const arc of [0, 0.4, -0.4, 0.8, -0.8]) {
              const angle = Math.atan2(q.nz, q.nx) + arc
              const sx = x + 0.085 * Math.cos(angle),
                sz = z + 0.085 * Math.sin(angle)
              const start = point(sx, ground(sx, sz), sz, 'wood')
              if (free(sx, sz) && segmentClear(start, q)) {
                route = [start]
                break
              }
            }
          }
          if (!route) continue
          next[j] = [...route, q]
          if (next[j].length > best.length) best = next[j]
        }
        last = next
      }
      if (best.length > 5 && best.at(-1).y - best[0].y > 0.08) climbs.push(best)
    })
  }
  function hardRoutes() {
    for (const entry of entries) {
      const { a, b } = entry
      const da = ground(a.x, a.z) - a.y,
        db = b.y - ground(b.x, b.z)
      const t = da / (da + db)
      const x = a.x + (b.x - a.x) * t,
        z = a.z + (b.z - a.z) * t
      const r = hypot(a.nx, a.nz)
      if (r < 0.1) continue
      const sx = x + (0.07 * a.nx) / r,
        sz = z + (0.07 * a.nz) / r
      if (!free(sx, sz)) continue
      const path = [point(sx, ground(sx, sz), sz, a.kind), { ...a, x, z, y: ground(x, z) }]
      if (!clear(path[1])) continue
      let peak = path[1].y
      const visited = new Set<Edge>()
      for (let edge = entry; edge && path.length < 300; edge = edge.reverse.next) {
        if (visited.has(edge)) break
        visited.add(edge)
        const p = edge.b
        if (!inTank(p.x, p.z) || p.y > H - 0.065 || p.y < ground(p.x, p.z) + 0.003) break
        if (!clear(p)) break
        peak = max(peak, p.y)
        path.push({ ...p })
      }
      if (peak - path[1].y > (a.kind === 'wood' ? 0.052 : 0.08)) {
        const end = path.at(-1)
        const r = hypot(end.nx, end.nz)
        // 翻过凸缘后继续沿背坡走到另一侧的砂面。
        if (r > 0.1 && end.y - ground(end.x, end.z) < 0.075 && end.y < peak - 0.04) {
          const x = end.x + (0.074 * end.nx) / r,
            z = end.z + (0.074 * end.nz) / r
          if (free(x, z)) path.push(point(x, ground(x, z), z, end.kind))
        }
        climbs.push(path)
      }
    }
  }
  function finish(): ShrimpHabitat {
    for (const build of trunks) build()
    hardRoutes()
    const perRoot = new Map<number, number>()
    for (const path of plants) {
      // 模型和程序水草共用同一条规则。仅保留露出穿行区的连续茎叶，
      // 在首个可抓点下方放砂面起点。最下段由虾主动短游接近，路过时不附着。
      const key = tile(path[0].x, path[0].z)
      if ((perRoot.get(key) ?? 0) >= 3) continue
      const route: ShrimpPoint[] = []
      for (const p of path.slice(1)) {
        const bed = ground(p.x, p.z)
        if (p.y - bed < passage) {
          if (route.length) break
          continue
        }
        if (!inTank(p.x, p.z) || p.y > H - 0.065 || blocked(p.x, p.y, p.z, 0.035)) break
        if (!route.length) {
          if (!free(p.x, p.z)) break
          route.push(point(p.x, bed, p.z, 'plant'))
        }
        route.push(p)
      }
      if (
        route.length >= 3 &&
        route.at(-1).y - route[0].y > 0.15 &&
        prepareRoute(route) &&
        route.at(-1).y - route[0].y > 0.15
      ) {
        climbs.push(route)
        perRoot.set(key, (perRoot.get(key) ?? 0) + 1)
      }
    }
    for (const p of cover.values()) if (free(p.x, p.z)) shelters.push(p)
    // 优先保留上方有硬景，且腹下到背甲有净空的藏身点，其次是石根。
    const hiding = new Map<number, ShrimpPoint>()
    for (let j = 3; hard && j < ROWS - 2; j++)
      for (let i = 3; i < COLS - 2; i++) {
        const at = cellIndex(i, j),
          x = i * CELL_X - W,
          z = j * CELL_Z - D,
          y = sand[at]
        const key = tile(x, z)
        if (hiding.get(key)?.kind === 'overhang') continue
        const roof = columns[at]?.some((v, k) => k % 2 === 1 && v > y + 0.07 && v < y + 0.32)
        if (!roof && (hiding.has(key) || !blocked(x, y + 0.045, z, 0.075))) continue
        if (free(x, z)) hiding.set(key, point(x, y, z, roof ? 'overhang' : 'base'))
      }
    shelters.push(...hiding.values())
    for (let i = climbs.length - 1; i >= 0; i--)
      if (climbs[i][0].kind !== 'plant' && !prepareRoute(climbs[i])) climbs.splice(i, 1)
    plants.length = entries.length = trunks.length = 0
    crossings.length = 0
    ends.clear()
    cover.clear()
    return { ground, blocked, shelters, climbs }
  }
  return { plant, trunk, hit, slice, finish, closeMesh }
}
