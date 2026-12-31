import type { FishDefinition } from './index.ts'
export default {
  id: 'guppy',
  schoolAffinity: 0.58,
  territoriality: 0.12,
  coverAffinity: 0.44,
  preferredZone: '中上层',
  name: '孔雀鱼',
  scientificName: 'Poecilia reticulata',
  group: '活泼小型鱼',
  displayLengthCm: 4.2,
  small: true,
  patterns: [1, 2, 3, 4],
} satisfies FishDefinition
