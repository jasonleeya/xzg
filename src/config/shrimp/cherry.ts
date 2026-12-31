import type { ShrimpDefinition } from './index.ts'
// 保持存档和模型文件的旧 ID。标称体长不含触角。
export default {
  id: 'shrimp',
  name: '樱花虾',
  scientificName: 'Neocaridina davidi',
  group: '淡水观赏虾',
  displayLengthCm: 3.2,
  color: '#fc6c57',
  preferredZone: '底层',
  diet: '生物膜与碎屑',
  coverAffinity: 0.9,
  startleGain: 44,
  calmRate: 0.65,
} satisfies ShrimpDefinition
