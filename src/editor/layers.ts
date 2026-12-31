import { MIN_HEIGHT, MAX_HEIGHT, paintLine, heightAt } from './terrain.ts'
import { aquarium } from '../config/game.ts'

export const BASE = 0.07
export const MAX_LAYERS = aquarium.maxLayers
export const materials = ['浅河砂', '赤玉土', '黑火山砂', '水草泥', '河卵石', '火山石']
export const maxDepth = MAX_HEIGHT - BASE
const minDepth = MIN_HEIGHT - BASE
export function baseLayer(heights, material = 0) {
  return { material, depth: heights.map((y) => Math.max(minDepth, y - BASE)) }
}
export function activeLayer(state) {
  return state.layers[state.active]
}
export function selectLayer(state, index) {
  state.active = index
  state.substrate = activeLayer(state).material
}
// 每层独立保存厚度，heights 是鱼、虾、景物和笔刷共享的表面缓存。
// 加厚当前层时先扣除其他层的厚度，避免挤掉下层。
export function compose(state) {
  const current = activeLayer(state)
  let clipped = false
  for (let i = 0; i < state.heights.length; i++) {
    let other = 0
    for (const layer of state.layers) if (layer !== current) other += layer.depth[i]
    const target = current.depth[i]
    const value = Math.max(0, minDepth - other, Math.min(target, maxDepth - other))
    current.depth[i] = value
    if (Math.abs(value - target) > 0.00001) clipped = true
    state.heights[i] = BASE + other + value
  }
  return clipped
}
export function addLayer(state, material, cm, below = false) {
  if (state.layers.length >= MAX_LAYERS) throw Error('最多 ' + MAX_LAYERS + ' 层')
  const index = below ? 0 : state.layers.length
  state.layers.splice(index, 0, {
    material,
    depth: new Float32Array(state.heights.length).fill(cm / 25),
  })
  selectLayer(state, index)
  return compose(state)
}
export function moveLayer(state, step) {
  const to = state.active + step
  if (to < 0 || to >= state.layers.length) return
  const [layer] = state.layers.splice(state.active, 1)
  state.layers.splice(to, 0, layer)
  selectLayer(state, to)
}
export function removeLayer(state) {
  if (state.layers.length === 1) return
  state.layers.splice(state.active, 1)
  selectLayer(state, Math.min(state.layers.length - 1, state.active))
  compose(state)
}
export function drawLayer(state, from, to, brush) {
  paintLine(activeLayer(state).depth, from, to, { ...brush, min: 0, max: maxDepth })
  return compose(state)
}
export function sectionAt(state, x, z) {
  return state.layers
    .map(({ material, depth }) => ({ material, cm: heightAt(depth, x, z) * 25 }))
    .reverse()
}
