import type { FishDefinition } from './index.ts'
export default {
  id: 'koi',
  name: '锦鲤',
  scientificName: 'Cyprinus carpio',
  group: '大型池塘鱼',
  displayLengthCm: 12,
  small: false,
  patterns: [1, 0, 3, 2, 5, 4],
  // 连吃一组才进入消化等待。时间用秒，近嘴范围用缸内单位。
  burst: {
    bitesPerBurst: 3,
    biteSeconds: 0.24,
    resetSeconds: 2.5,
    closeRange: 0.18,
  },
} satisfies FishDefinition
