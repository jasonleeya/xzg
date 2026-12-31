// 旧目录入口保留原有导出。配置只依赖共用字段，不引用模拟、编辑器或调试面板。
import { fishSpecies } from '../config/fish/index.ts'
import { shrimpSpecies } from '../config/shrimp/index.ts'
export { fishSpecies, speciesById } from '../config/fish/index.ts'

export interface Species {
  id: string
  name: string
  scientificName?: string
  group?: string
  displayLengthCm?: number
  small?: boolean
  patterns?: number[]
}

export const livestockSpecies: (Species & { color: string })[] = [...fishSpecies, ...shrimpSpecies]
