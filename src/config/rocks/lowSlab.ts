import type { Rock, Variant } from '../sceneryTypes.ts'

// 横卧石体较宽，石尖只略微偏斜。
export default {
  name: '青龙石 · 横卧',
  halfWidth: 0.31,
  height: 0.18,
  halfDepth: 0.175,
  lean: 0.04,
} satisfies Variant<Rock>
