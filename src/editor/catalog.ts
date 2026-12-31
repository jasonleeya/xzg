import { aquarium } from '../config/game.ts'
import { scenery } from '../config/scenery.ts'

// 名称和模型使用同一份顺序，存档只记录种类和 variant。
export const catalog = {
  botanical: scenery.botanical.map((v) => v.name),
  rock: scenery.rock.map((v) => v.name),
  wood: scenery.wood.map((v) => v.name),
  grass: scenery.grass.map((v) => v.name),
  fern: scenery.fern.map((v) => v.name),
  red: scenery.red.map((v) => v.name),
  pebble: scenery.pebble.map((v) => v.name),
}
export const plants = ['grass', 'fern', 'red', 'botanical']
export const stages = ['幼苗', '生长期', '成株']
export const MAX_PEBBLES = aquarium.maxPebbles

// 初始点缀也转换成普通颗粒，和玩家手撒的石子一样可单独移除。
export function initialPebbles() {
  let seed = 34153
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  return Array.from({ length: Math.min(aquarium.initialPebbles, MAX_PEBBLES) }, () => {
    const x = (random() - 0.5) * 3.5,
      z = (random() - 0.5) * 1.48
    const r = (0.008 + 0.029 * random() ** 2.2) * (Math.abs(x) < 0.42 ? 0.75 : 1)
    return { x, z, r, variant: 0, seed: Math.floor(random() * 1e7) }
  })
}

// 三种密度以厘米表示平均间隔。笔迹保存到下一粒的剩余路程，
// 短移动积累到足够长才落石。改变鼠标采样率不会改变撒放密度。
export const spacingCm = [6.5, 3.8, 2.2]
export function scatter(list, from, to, { size, variant, erase, density = 0, random = Math.random }) {
  const dx = from ? to.x - from.x : 0
  const dz = from ? to.z - from.z : 0
  const length = Math.hypot(dx, dz)
  const nextGap = () =>
    erase ? 0.035 : (spacingCm[density] / 25) * Math.sqrt(size) * (0.62 + 0.76 * random())

  function drop(x, z, dragging) {
    if (erase) {
      let best = 0.078,
        near = -1
      for (let j = 0; j < list.length; j++) {
        const d = Math.hypot(list[j].x - x, list[j].z - z)
        if (d < best) {
          best = d
          near = j
        }
      }
      if (near >= 0) list.splice(near, 1)
      return
    }
    if (list.length >= MAX_PEBBLES) return
    // 单击始终落在笔尖。拖动时向路径两侧散开，细粒多、大粒少。
    if (dragging) {
      const side = (random() + random() - 1) * 0.154
      x -= (dz / length) * side
      z += (dx / length) * side
    }
    const r = size * (0.012 + 0.033 * random() ** 1.6)
    const clamp = (v, max) => Math.min(max, Math.max(-max, v))
    x = clamp(x, 1.8 - 1.35 * r)
    z = clamp(z, 0.78 - 1.35 * r)
    if (dragging && list.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (p.r + r) ** 2)) return
    list.push({
      x,
      z,
      r,
      variant: variant || Math.floor(random() * catalog.pebble.length),
      seed: Math.floor(random() * 1e7),
    })
  }
  if (!from) drop(to.x, to.z, false)
  let gap = from?.gap ?? nextGap()
  while (length && gap <= length + 1e-10) {
    drop(from.x + (dx * gap) / length, from.z + (dz * gap) / length, true)
    gap += nextGap()
  }
  return { x: to.x, z: to.z, gap: Math.max(0, gap - length) }
}
