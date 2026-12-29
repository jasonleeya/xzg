const BYTES_PER_MIB = 1024 * 1024

// Chromium 的非标准计数只估算 JS 堆。快速切换页签时复用最近的读数，
// 不遍历场景、不生成堆快照，也不主动触发垃圾回收。
export function createMemorySampler({ interval = 1000, clock, source } = {}) {
  const readClock = clock ?? (() => performance.now())
  const readSource = source ?? (() => globalThis.performance?.memory)
  let nextSample = -Infinity
  let snapshot = { available: false }

  function sample() {
    const now = readClock()
    if (now < nextSample) return snapshot
    nextSample = now + interval

    try {
      const { usedJSHeapSize, totalJSHeapSize, jsHeapSizeLimit } = readSource() ?? {}
      if (Number.isFinite(usedJSHeapSize) && Number.isFinite(jsHeapSizeLimit)) {
        snapshot = {
          available: true,
          used: usedJSHeapSize / BYTES_PER_MIB,
          allocated: Number.isFinite(totalJSHeapSize) ? totalJSHeapSize / BYTES_PER_MIB : null,
          limit: jsHeapSizeLimit / BYTES_PER_MIB,
        }
        return snapshot
      }
    } catch {
      // 某些浏览器会禁止访问性能数据。
    }
    snapshot = { available: false }
    return snapshot
  }

  return { sample }
}
