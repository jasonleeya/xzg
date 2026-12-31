import type { Wood, Variant } from '../sceneryTypes.ts'

// 较深的木色和粗主干，保留少量侧枝。
export default {
  name: '沉木 · 枯桩',
  trunk: [
    [0, 0, 0],
    [-0.08, 0.14, 0.03],
    [-0.12, 0.31, 0],
    [-0.04, 0.5, -0.06],
    [-0.07, 0.58, -0.08],
  ],
  color: [0.44, 0.249, 0.128],
  radius: 0.18,
  forks: 4,
  upright: true,
  clearance: 0.17,
} satisfies Variant<Wood>
