import type { FishDefinition } from './index.ts'
export default {
  id: 'dwarf_gourami',
  schoolAffinity: 0.16,
  territoriality: 0.64,
  coverAffinity: 0.72,
  startleGain: 35,
  preferredZone: '中上层',
  name: '丽丽鱼',
  scientificName: 'Trichogaster lalius',
  group: '暖水鱼',
  displayLengthCm: 7,
  small: true,
  patterns: [1, 2],
} satisfies FishDefinition
