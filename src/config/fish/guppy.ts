import type { FishDefinition } from './index.ts'
export default {
  id: 'guppy',
  name: '孔雀鱼',
  scientificName: 'Poecilia reticulata',
  group: '活泼小型鱼',
  displayLengthCm: 4.2,
  small: true,
  patterns: [1, 2, 3, 4],
} satisfies FishDefinition
