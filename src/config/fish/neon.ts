import type { FishDefinition } from './index.ts'
import { schoolColor } from '../speciesFields.ts'

export default {
  id: 'neon',
  name: '霓虹灯鱼',
  scientificName: 'Paracheirodon innesi',
  group: '小型群游鱼',
  displayLengthCm: 3.2,
  small: true,
  patterns: [1],
  color: schoolColor,
} satisfies FishDefinition
