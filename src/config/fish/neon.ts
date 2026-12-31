import type { FishDefinition } from './index.ts'
import { schoolColor } from '../speciesFields.ts'

export default {
  id: 'neon',
  schoolAffinity: 0.95,
  territoriality: 0.05,
  coverAffinity: 0.66,
  startleGain: 38,
  diet: '偏动物性',
  name: '霓虹灯鱼',
  scientificName: 'Paracheirodon innesi',
  group: '小型群游鱼',
  displayLengthCm: 3.2,
  small: true,
  patterns: [1],
  color: schoolColor,
} satisfies FishDefinition
