import test from 'node:test'
import assert from 'node:assert/strict'
import { disturb, stepRipples, ripples } from '../src/water/optics.ts'

// 长期运行（壁纸场景）的精度保证。长时间模拟不在这里跑——运行时状态
// 审计见 HANDOFF.md：有界状态（颗粒/涟漪/光效池）+ float64 累加器
// （十年量级 ulp 仍远小于帧长），退化点只有 float32 上传，已全部卷绕。
// 真跑太久时的兜底是刷新页面：布局存 localStorage，模拟状态按设计重置。

test('卷绕相位与原始相位的三角值一致（float64 精度，覆盖 10 年）', () => {
  const TAU = Math.PI * 2
  for (const k of [1.8, 2.9, 0.13, 0.6804, -0.84]) {
    for (const t of [1e5, 1e6, 2.6e6, 9.5e7, 3.15e8]) {
      const raw = Math.sin(t * k + 0.3)
      const wrapped = Math.sin(((((t * k) % TAU) + TAU) % TAU) + 0.3)
      assert(Math.abs(raw - wrapped) < 1e-6, `wrap 不一致 k=${k} t=${t}`)
    }
  }
})

test('卷绕后的相位在 float32 下保持精度（对比原始 time 直接上传）', () => {
  const f32 = Math.fround
  const TAU = Math.PI * 2
  // 时间带小数部分（dt 累加），30 天 + 0.37 秒代表帧中间的任意时刻。
  for (const k of [1.8, 2.9]) {
    const t = 30 * 86400 + 0.37
    const rawError = Math.abs(f32(t * k) - t * k)
    const wrappedError = Math.abs(f32((((t * k) % TAU) + TAU) % TAU) - ((((t * k) % TAU) + TAU) % TAU))
    console.log(
      `k=${k} 30天: 原始方案相位误差 ${rawError.toFixed(3)} rad, 卷绕方案 ${wrappedError.toExponential(2)} rad`,
    )
    assert(rawError > 0.05, '原始方案的误差应当显著（否则测试无意义）')
    assert(wrappedError < 1e-5, '卷绕方案应保持精度')
  }
})

test('涟漪年龄由 CPU 回写，旧涟漪自动出圈', () => {
  disturb(0.3, 0.2, 0.02, 100)
  disturb(-0.5, 0.1, 0.02, 103)
  stepRipples(101.5)
  const ages = ripples.value.map((v) => v.z)
  assert(ages.some((a) => Math.abs(a - 1.5) < 1e-9), '第一颗涟漪年龄 1.5')
  assert(ages.some((a) => Math.abs(a + 1.5) < 1e-9), '未发生的涟漪年龄为负')
  stepRipples(104.9)
  assert(
    ripples.value.every(
      (v) =>
        v.z < 0 ||
        v.z > 3.8 ||
        Math.abs(v.z - (104.9 - 100)) < 1e-9 ||
        Math.abs(v.z - (104.9 - 103)) < 1e-9,
    ),
  )
})
