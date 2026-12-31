import type { FishDefinition } from './index.ts'
export default {
  id: 'goldfish',
  name: '金鱼',
  scientificName: 'Carassius auratus',
  group: '温带鱼',
  displayLengthCm: 10,
  small: false,
  patterns: [0, 1, 2, 3],
} satisfies FishDefinition
