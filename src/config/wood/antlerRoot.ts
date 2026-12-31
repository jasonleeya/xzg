import type { Wood, Variant } from '../sceneryTypes.ts'

// 向上分叉的鹿角状根枝，较细的主干带更多侧枝。
export default {
  name: '杜鹃根 · 鹿角',
  trunk: [
    [0, 0, 0],
    [0.08, 0.18, 0.03],
    [-0.03, 0.41, 0.09],
    [0.07, 0.58, 0.05],
    [0.16, 0.81, -0.06],
  ],
  radius: 0.09,
  forks: 10,
  upright: true,
  branchRise: 0.32,
  clearance: 0.23,
} satisfies Variant<Wood>
