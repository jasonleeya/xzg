import type { Pebble, Variant } from '../sceneryTypes.ts'

// 预设石子按原种子在这六种色调间取样，颜色顺序影响存档外观。
export default {
  name: '溪流混色 · 随机石种',
  colors: ['#827968', '#e4d4b9', '#566260', '#916447', '#49433d', '#b19981'],
} satisfies Variant<Pebble>
