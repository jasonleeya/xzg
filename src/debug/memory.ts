const BYTES_PER_MIB = 1024 * 1024

// 一次堆内存采样。allocated 仅 Chromium 提供，其他浏览器为 undefined。
export interface MemorySample {
  available: boolean
  used?: number
  allocated?: number | null
  limit?: number
}

// Chromium 的非标准计数只估算 JS 堆。快速切换页签时复用最近的读数，
// 不遍历场景、不生成堆快照，也不主动触发垃圾回收。
export function createMemorySampler({
  interval = 1000,
  clock,
  source,
}: {
  interval?: number
  clock?: () => number
  source?: () => PerformanceMemory | null | undefined
} = {}) {
  const readClock = clock ?? (() => performance.now())
  const readSource = source ?? (() => globalThis.performance?.memory)
  let nextSample = -Infinity
  let snapshot: MemorySample = { available: false }

  function sample(): MemorySample {
    const now = readClock()
    if (now < nextSample) return snapshot
    nextSample = now + interval

    try {
      const memory = readSource()
      if (
        memory &&
        Number.isFinite(memory.usedJSHeapSize) &&
        Number.isFinite(memory.jsHeapSizeLimit)
      ) {
        snapshot = {
          available: true,
          used: memory.usedJSHeapSize / BYTES_PER_MIB,
          allocated: Number.isFinite(memory.totalJSHeapSize)
            ? memory.totalJSHeapSize / BYTES_PER_MIB
            : null,
          limit: memory.jsHeapSizeLimit / BYTES_PER_MIB,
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
