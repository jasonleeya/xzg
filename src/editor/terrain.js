// 高度图的每个值就是水族箱局部坐标中的 Y。脱离 WebGL 也可以测试笔刷。
export const COLS = 156,
  ROWS = 72
export const HALF_WIDTH = 1.8,
  HALF_DEPTH = 0.78
export const MIN_HEIGHT = 0.088,
  MAX_HEIGHT = 0.6
export const CELL_X = (2 * HALF_WIDTH) / COLS,
  CELL_Z = (2 * HALF_DEPTH) / ROWS
export const cellIndex = (i, j) => j * (COLS + 1) + i
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
export function baseHeight(x, z) {
  const mound = (u, v, w) => Math.exp(-((x - u) ** 2 + (z - v) ** 2) * w)
  return (
    0.136 +
    (0.78 - z) * 0.048 +
    0.014 * Math.sin(x * 8 + z * 3) +
    0.008 * Math.sin(x * 21 + z * 6) +
    0.004 * Math.sin(z * 42 - x * 4) +
    0.17 * mound(-1.16, -0.43, 2.8) +
    0.15 * mound(1.2, -0.39, 3.2) +
    0.045 * mound(-1.32, 0.25, 4)
  )
}
export function makeHeights() {
  const data = new Float32Array((COLS + 1) * (ROWS + 1))
  for (let j = 0; j <= ROWS; j++)
    for (let i = 0; i <= COLS; i++) {
      data[cellIndex(i, j)] = baseHeight(i * CELL_X - HALF_WIDTH, j * CELL_Z - HALF_DEPTH)
    }
  return data
}
// 用四个网格顶点做双线性插值。植物根部、碎石和游鱼都读取同一份地形。
export function heightAt(data, x, z) {
  const u = clamp((x + HALF_WIDTH) / CELL_X, 0, COLS)
  const v = clamp((z + HALF_DEPTH) / CELL_Z, 0, ROWS)
  const i = Math.min(COLS - 1, Math.floor(u)),
    j = Math.min(ROWS - 1, Math.floor(v))
  const s = u - i,
    t = v - j
  const row = (k) => data[cellIndex(i, k)] * (1 - s) + data[cellIndex(i + 1, k)] * s
  return row(j) * (1 - t) + row(j + 1) * t
}
// 每次只修改圆形笔刷包围盒内的高度。边缘按距离衰减，平滑使用上一步的邻域快照。
export function stamp(data, x, z, brush, amount = 1) {
  const { radius, strength, tool } = brush
  const sample = tool === 'smooth' ? data.slice() : null
  const left = Math.max(0, Math.floor((x + HALF_WIDTH - radius) / CELL_X))
  const right = Math.min(COLS, Math.ceil((x + HALF_WIDTH + radius) / CELL_X))
  const top = Math.max(0, Math.floor((z + HALF_DEPTH - radius) / CELL_Z))
  const bottom = Math.min(ROWS, Math.ceil((z + HALF_DEPTH + radius) / CELL_Z))
  for (let j = top; j <= bottom; j++)
    for (let i = left; i <= right; i++) {
      const dx = i * CELL_X - HALF_WIDTH - x,
        dz = j * CELL_Z - HALF_DEPTH - z
      const ratio = (dx * dx + dz * dz) / (radius * radius)
      if (ratio >= 1) continue
      const falloff = (1 - ratio) ** 2
      const index = cellIndex(i, j)
      let delta = (tool === 'lower' ? -1 : 1) * 0.118 * strength
      if (tool === 'smooth') {
        let sum = 0,
          count = 0
        for (let v = Math.max(0, j - 4); v <= Math.min(ROWS, j + 4); v++) {
          for (let u = Math.max(0, i - 4); u <= Math.min(COLS, i + 4); u++) {
            sum += sample[cellIndex(u, v)]
            count++
          }
        }
        delta = (sum / count - data[index]) * Math.min(1, strength * 1.65)
      }
      if (tool === 'spread' || tool === 'strip') {
        // 定厚铺设和擦除不会因重复经过同一位置而不停堆高。
        const slope = clamp((1 - Math.sqrt(ratio)) / 0.36, 0, 1)
        const edge = slope * slope * (3 - 2 * slope)
        const target = tool === 'strip' ? 0 : brush.depth
        const start = brush.before?.[index] ?? data[index]
        const candidate = start + (target - start) * edge
        // 只保留这一笔覆盖最充分的一次，避免慢速涂抹时边缘变成陡壁。
        data[index] =
          target >= start ? Math.max(data[index], candidate) : Math.min(data[index], candidate)
      } else
        data[index] = clamp(
          data[index] + delta * falloff * amount,
          brush.min ?? MIN_HEIGHT,
          brush.max ?? MAX_HEIGHT,
        )
    }
}
// 以移动距离插值，避免快速拖动留下断点，或高刷新率设备堆砂过快。
export function paintLine(data, from, to, brush) {
  if (!from) {
    stamp(data, to.x, to.z, brush)
    return
  }
  const distance = Math.hypot(to.x - from.x, to.z - from.z)
  const step = brush.radius * 0.22
  const count = Math.max(1, Math.ceil(distance / step))
  for (let i = 1; i <= count; i++) {
    let t = i / count
    stamp(
      data,
      from.x + (to.x - from.x) * t,
      from.z + (to.z - from.z) * t,
      brush,
      (distance / (step * count)) * 0.38,
    )
  }
}
