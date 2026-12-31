import type { FishDefinition } from './index.ts'
export default {
  id: 'angelfish',
  shrimpThreatRangeCm: 5,
  schoolAffinity: 0.45,
  territoriality: 0.67,
  coverAffinity: 0.5,
  startleGain: 30,
  diet: '偏动物性',
  name: '神仙鱼',
  scientificName: 'Pterophyllum scalare',
  group: '深体型热带鱼',
  displayLengthCm: 12,
  small: false,
  patterns: [1, 2, 3],
} satisfies FishDefinition
