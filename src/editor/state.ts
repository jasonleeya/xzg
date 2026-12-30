import { makeHeights, MIN_HEIGHT, MAX_HEIGHT } from './terrain.ts'

import { catalog, initialPebbles, MAX_PEBBLES } from './catalog.ts'
import { baseLayer, materials, BASE, MAX_LAYERS, maxDepth } from './layers.ts'
import { livestockSpecies } from '../fish/fishSpecies.ts'

// 一个生物物种只对应一个种群计数，锦鲤花色由模型贴图方案表达。
export const species = livestockSpecies
export const MAX_LIFE = 64,
  MAX_ITEMS = 100
export const decorations = ['rock', 'grass', 'fern', 'red', 'wood']
const STORAGE_KEY = 'aquarium.layout.v1'
export const totalLife = (state: { life: Record<string, number> }) =>
  Object.values(state.life).reduce((sum, n) => sum + n, 0)

export function initialLayout() {
  const heights = makeHeights()
  return {
    version: 2,
    heights,
    layers: [baseLayer(heights)],
    active: 0,
    pebbles: initialPebbles(),
    preset: true,
    substrate: 0,
    items: [],
    life: Object.fromEntries(species.map(({ id }) => [id, id === 'koi' ? 7 : id === 'neon' ? 12 : 0])),
  }
}
export function serialize(state: {
  heights: Float32Array
  layers: { material: number; depth: Float32Array }[]
}) {
  return JSON.stringify({
    ...state,
    heights: Array.from(state.heights, (h) => Math.round(h * 100000) / 100000),
    layers: state.layers.map(({ material, depth }) => ({
      material,
      depth: Array.from(depth, (d) => Math.round(d * 1e6) / 1e6),
    })),
  })
}
// 存档只含数据。载入前检查网格大小、位置和数量，避免错误文件改变当前鱼缸。
export function parseLayout(text: string) {
  const data = JSON.parse(text)
  const valid = (x, a, b) => Number.isFinite(x) && x >= a && x <= b
  const validMaterial = (id) => Number.isInteger(id) && id >= 0 && id < materials.length
  if (
    ![1, 2].includes(data?.version) ||
    typeof data.preset !== 'boolean' ||
    !validMaterial(data.substrate)
  )
    throw Error('无法识别造景文件')
  if (
    !Array.isArray(data.heights) ||
    data.heights.length !== makeHeights().length ||
    !data.heights.every((h) => valid(h, MIN_HEIGHT, MAX_HEIGHT))
  )
    throw Error('底砂数据有误')
  if (
    !Array.isArray(data.items) ||
    data.items.length > MAX_ITEMS ||
    !data.items.every(
      (item) =>
        decorations.includes(item?.kind) &&
        valid(item.x, -1.8, 1.8) &&
        valid(item.z, -0.78, 0.78) &&
        valid(item.size, 0.5, 1.6) &&
        Number.isSafeInteger(item.seed) &&
        (item.variant === undefined ||
          (Number.isInteger(item.variant) && valid(item.variant, 0, catalog[item.kind].length - 1))) &&
        (item.stage === undefined || (Number.isInteger(item.stage) && valid(item.stage, 0, 2))) &&
        (item.angle === undefined || valid(item.angle, 0, 360)),
    )
  )
    throw Error('景物数据有误')
  if (!data.life || typeof data.life !== 'object' || Array.isArray(data.life))
    throw Error('生物数量有误')
  const life: Record<string, number> = Object.fromEntries(species.map(({ id }) => [id, 0]))
  // 兼容早期把四种锦鲤花色拆成四个种群的布局，并保留所有其他已知物种数量。
  const legacyKoi = ['gold', 'tancho', 'tricolor']
  for (const [id, count] of Object.entries(data.life as Record<string, number>)) {
    const speciesId = legacyKoi.includes(id) ? 'koi' : id
    if (!Object.hasOwn(life, speciesId) || !Number.isSafeInteger(count) || count < 0)
      throw Error('生物数量有误')
    life[speciesId] += count
  }
  if (totalLife({ life }) > MAX_LIFE) throw Error('生物数量有误')
  const heights = Float32Array.from(data.heights)
  const { items, preset, substrate } = data
  const layout = { version: 2, life, items, preset, substrate, heights }
  if (data.version === 1) {
    return { ...layout, active: 0, layers: [baseLayer(heights, substrate)], pebbles: initialPebbles() }
  }
  const { active, layers, pebbles } = data
  if (
    !Array.isArray(pebbles) ||
    pebbles.length > MAX_PEBBLES ||
    !pebbles.every(
      (p) =>
        valid(p.x, -1.8, 1.8) &&
        valid(p.z, -0.78, 0.78) &&
        valid(p.r, 0.003, 0.08) &&
        Number.isSafeInteger(p.seed) &&
        Number.isInteger(p.variant) &&
        valid(p.variant, 0, catalog.pebble.length - 1),
    )
  )
    throw Error('石子数据有误')
  if (
    !Array.isArray(layers) ||
    layers.length > MAX_LAYERS ||
    !Number.isInteger(active) ||
    !valid(active, 0, layers.length - 1) ||
    layers[active]?.material !== substrate
  )
    throw Error('底床结构有误')
  for (const layer of layers) {
    if (
      !validMaterial(layer.material) ||
      !Array.isArray(layer.depth) ||
      layer.depth.length !== heights.length ||
      !layer.depth.every((d) => valid(d, 0, maxDepth))
    )
      throw Error('底层厚度有误')
    layer.depth = Float32Array.from(layer.depth)
  }
  for (let i = 0; i < heights.length; i++) {
    let top = BASE
    for (const layer of layers) top += layer.depth[i]
    if (Math.abs(top - heights[i]) > 0.000012) throw Error('总高度和分层不符')
  }
  return { ...layout, active, layers, pebbles }
}

export function createHistory(storage) {
  let current = initialLayout()
  let warning = ''
  try {
    const saved = storage?.getItem(STORAGE_KEY)
    if (saved) current = parseLayout(saved)
  } catch {
    warning = '读取本地存档失败，已显示预设造景'
  }
  const past = [],
    future = []
  let draft = null
  // 一次拖动只产生一条撤销记录。修改中的高度图直接用于渲染。
  const begin = () => {
    if (!draft) draft = structuredClone(current)
  }
  const commit = () => {
    if (!draft) return
    past.push(draft)
    if (past.length > 40) past.shift()
    draft = null
    future.length = 0
  }
  function change(fn) {
    begin()
    fn(current)
    commit()
  }
  function jump(from, to) {
    if (!from.length) return false
    to.push(current)
    current = from.pop()
    return true
  }
  function save() {
    try {
      if (!storage) return false
      storage.setItem(STORAGE_KEY, serialize(current))
      return true
    } catch {
      return false
    }
  }
  return {
    get state() {
      return current
    },
    get canUndo() {
      return !!past.length
    },
    get canRedo() {
      return !!future.length
    },
    warning,
    change,
    begin,
    commit,
    save,
    undo: () => jump(past, future),
    redo: () => jump(future, past),
  }
}
