import { withSite } from '../tests/site.mjs'

// CPU 采样 + 渲染统计：找出 JS 热点函数与每帧绘制调用。仅打印，不做断言。
// 需要开发页（dev 模式）以读取 window.__renderer 的渲染统计。
await withSite(
  async ({ url, newPage }) => {
    const p = await newPage({ viewport: { width: 1280, height: 720 } })
    await p.goto(url)
    await p.waitForSelector('#splash.done', { state: 'attached', timeout: 30000 })
    await p.waitForTimeout(1000)

    const client = await p.context().newCDPSession(p)
    await client.send('Profiler.enable')
    await client.send('Profiler.setSamplingInterval', { interval: 200 })
    await client.send('Profiler.start')
    await p.waitForTimeout(6000)
    const { profile } = await client.send('Profiler.stop')

    // 汇总自耗时（按采样计数近似），输出前 25 个热点。
    const nodes = new Map(profile.nodes.map((n) => [n.id, n.callFrame]))
    const self = new Map()
    for (const id of profile.samples) {
      const frame = nodes.get(id)
      const key = frame
        ? `${frame.functionName || '(匿名)'} @ ${(frame.url || '').split('/').pop()}:${frame.lineNumber + 1}`
        : '?'
      self.set(key, (self.get(key) || 0) + 1)
    }
    const total = profile.samples.length
    console.log('--- CPU 热点（采样占比，6 秒）---')
    for (const [key, n] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25))
      console.log(((n / total) * 100).toFixed(1).padStart(5) + '%  ' + key)

    const stats = await p.evaluate(() => {
      const r = window.__renderer
      if (!r) return null
      return {
        render: r.info.render,
        memory: r.info.memory,
        heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      }
    })
    console.log('--- renderer.info ---')
    console.log(JSON.stringify(stats))

    const fps = await p.evaluate(
      () =>
        new Promise((resolve) => {
          let frames = 0
          const t0 = performance.now()
          function tick() {
            frames++
            if (performance.now() - t0 < 5000) requestAnimationFrame(tick)
            else resolve((frames / (performance.now() - t0)) * 1000)
          }
          requestAnimationFrame(tick)
        }),
    )
    console.log('稳态 FPS(dev, 软渲染):', fps.toFixed(1))
  },
  { dev: true },
)
