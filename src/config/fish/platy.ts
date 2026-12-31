import type { FishDefinition } from './index.ts'
export default {
  id: 'platy',
  schoolAffinity: 0.55,
  territoriality: 0.14,
  coverAffinity: 0.47,
  startleGain: 30,
  diet: '偏植物性',
  name: '月光鱼',
  scientificName: 'Xiphophorus maculatus',
  group: '活泼小型鱼',
  displayLengthCm: 4.5,
  small: true,
  patterns: [1, 2, 3, 4],
} satisfies FishDefinition
