import type { FishDefinition } from './index.ts'
export default {
  id: 'angelfish',
  name: '神仙鱼',
  scientificName: 'Pterophyllum scalare',
  group: '深体型热带鱼',
  displayLengthCm: 12,
  small: false,
  patterns: [1, 2, 3],
} satisfies FishDefinition
