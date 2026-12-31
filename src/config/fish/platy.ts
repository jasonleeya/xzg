import type { FishDefinition } from './index.ts'
export default {
  id: 'platy',
  name: '月光鱼',
  scientificName: 'Xiphophorus maculatus',
  group: '活泼小型鱼',
  displayLengthCm: 4.5,
  small: true,
  patterns: [1, 2, 3, 4],
} satisfies FishDefinition
