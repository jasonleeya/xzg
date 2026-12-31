import type { Rock, Variant } from '../sceneryTypes.ts'

// 斜脊石沿局部 X 正向倾斜，随编辑器角度整体旋转。
export default {
  name: '青龙石 · 斜脊',
  halfWidth: 0.16,
  height: 0.49,
  halfDepth: 0.14,
  lean: 0.42,
} satisfies Variant<Rock>
