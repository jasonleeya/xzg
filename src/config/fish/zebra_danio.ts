import type { FishDefinition } from './index.ts'
export default {
  id: 'zebra_danio',
  schoolAffinity: 0.85,
  territoriality: 0.12,
  coverAffinity: 0.24,
  startleGain: 30,
  preferredZone: '中上层',
  name: '斑马鱼',
  scientificName: 'Danio rerio',
  group: '活跃群游鱼',
  displayLengthCm: 5,
  small: true,
  patterns: [1],
} satisfies FishDefinition
