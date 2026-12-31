// 造景数据独立于渲染器。长度沿用鱼缸场景单位，1 单位 = 25 cm。
// 小数组整项覆盖。颜色为线性 RGB，每通道在 0 到 1 之间。
export type RGB = [number, number, number]
export const plantModels = [
  'Hairgrass',
  'Anubias',
  'Cryptocoryne',
  'JavaFern',
  'Ludwigia',
  'Vallisneria',
] as const
export interface Botanical {
  model: (typeof plantModels)[number]
  height: number
  burial: number
  flex: number
  spread: number
  color: RGB
}

interface Plant {
  height: number // 成株高度
  widthScale: number // 单片叶宽倍率
  color: RGB
}

export interface Tuft extends Plant {
  leaves: [number, number, number] // 幼苗、生长期、成株的叶片数
}

export interface Stem extends Plant {
  sideHeight: number // 侧茎的成株高度
  nodesPerUnit: number // 每场景单位的轮生叶节数
}

interface Shape {
  halfWidth: number
  height: number
  halfDepth: number
  lean: number // 每上升 1 单位在 X 方向偏移的量，可为负数
}

export interface Rock extends Shape {
  color: RGB
  companion: (Shape & { offset: number }) | null // 双峰的次石
}

export interface Wood {
  color: RGB
  radius: number // 主干根部半径
  tipRadius: number
  forks: number // 侧枝数
  upright: boolean // 直立时向左右分叉
  branchRise: number // 侧枝上升量的最大值
  clearance: number // 放置时沿主干方向为缸壁预留的长度
  trunk: [number, number, number][] // 根部至末端的局部 [x, y, z] 控制点
}

export interface Pebble {
  colors: string[] // 线性 RGB 十六进制颜色，混色按石子种子取样
  heightRatio: number // 半高与半径之比
  heightVariation: number // 随种子改变的半高比例振幅
}

export type Variant<T> = { name: string } & Partial<T>
