import type { FishDefinition } from './index.ts'
export default {
  id: 'betta',
  name: '斗鱼',
  scientificName: 'Betta splendens',
  group: '慢游鱼',
  displayLengthCm: 6,
  small: true,
  patterns: [1, 2, 3, 4],
} satisfies FishDefinition
