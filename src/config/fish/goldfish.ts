import type { FishDefinition } from './index.ts'
export default {
  id: 'goldfish',
  schoolAffinity: 0.53,
  territoriality: 0.08,
  coverAffinity: 0.28,
  startleGain: 24,
  preferredZone: '全水层',
  name: '金鱼',
  scientificName: 'Carassius auratus',
  group: '温带鱼',
  displayLengthCm: 10,
  small: false,
  patterns: [0, 1, 2, 3],
} satisfies FishDefinition
