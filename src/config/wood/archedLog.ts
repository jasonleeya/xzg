import type { Wood, Variant } from '../sceneryTypes.ts'

// 拱桥末端回落到底床下，保留一定粗细。
export default {
  name: '流木 · 拱桥',
  trunk: [
    [0, 0, 0],
    [0.09, 0.24, -0.06],
    [0.32, 0.37, -0.03],
    [0.59, 0.25, 0.04],
    [0.69, -0.04, 0.01],
  ],
  radius: 0.106,
  tipRadius: 0.027,
  forks: 5,
  clearance: 0.75,
} satisfies Variant<Wood>
