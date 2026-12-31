import type { Rock, Variant } from '../sceneryTypes.ts'

// 两石分别贴合底床。次峰横向偏移与主峰一同缩放。
export default {
  name: '青龙石 · 双峰',
  halfWidth: 0.16,
  height: 0.35,
  lean: -0.16,
  companion: { offset: 0.14, halfWidth: 0.12, height: 0.23, halfDepth: 0.14, lean: 0.18 },
} satisfies Variant<Rock>
