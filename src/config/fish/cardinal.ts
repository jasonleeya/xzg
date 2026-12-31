import type { FishDefinition } from './index.ts'
import { schoolColor } from '../speciesFields.ts'

export default {
  id: 'cardinal',
  schoolAffinity: 0.95,
  territoriality: 0.05,
  coverAffinity: 0.72,
  startleGain: 40,
  preferredZone: '中下层',
  diet: '偏动物性',
  name: '宝莲灯鱼',
  scientificName: 'Paracheirodon axelrodi',
  group: '小型群游鱼',
  displayLengthCm: 3.2,
  small: true,
  patterns: [1],
  color: schoolColor,
} satisfies FishDefinition
