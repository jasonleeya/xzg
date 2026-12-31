import type { FishDefinition } from './index.ts'
export default {
  id: 'betta',
  shrimpThreatRangeCm: 3.5,
  schoolAffinity: 0.05,
  territoriality: 0.96,
  coverAffinity: 0.7,
  startleGain: 29,
  preferredZone: '上层',
  diet: '偏动物性',
  name: '斗鱼',
  scientificName: 'Betta splendens',
  group: '慢游鱼',
  displayLengthCm: 6,
  small: true,
  patterns: [1, 2, 3, 4],
} satisfies FishDefinition
