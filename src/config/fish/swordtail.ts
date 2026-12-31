import type { FishDefinition } from './index.ts'
export default {
  id: 'swordtail',
  schoolAffinity: 0.55,
  territoriality: 0.29,
  coverAffinity: 0.4,
  startleGain: 28,
  diet: '偏植物性',
  name: '剑尾鱼',
  scientificName: 'Xiphophorus hellerii',
  group: '活泼小型鱼',
  displayLengthCm: 7,
  small: true,
  patterns: [1, 2, 3, 4],
} satisfies FishDefinition
