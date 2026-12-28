// 在同一场景中只替换岩石的颜色图。三张原图按 1K、2K、4K 的顺序从命令行传入。
import { readFile } from 'node:fs/promises'
import { files, withSite } from './site.mjs'
if (files.length !== 3) throw Error('用法 node tests/benchmark.mjs [开发页面 URL] 1k.jpg 2k.jpg 4k.jpg')
const images = await Promise.all(files.map((file) => readFile(file)))

await withSite(async ({ url, newPage }) => {
  const origin = new URL(url).origin
  const stats = files.map(() => [])
  for (const indices of [
    [0, 1, 2],
    [2, 0, 1],
    [1, 2, 0],
  ]) {
    for (const i of indices) {
      const page = await newPage({
        viewport: { width: 1360, height: 830 },
        reducedMotion: 'no-preference',
      })
      // 开发时石材 URL 模块与实际图片共用路径。只拦截图像，兼容构建后的指纹文件名。
      let stoneURL
      await page.route(
        (u) => u.origin === origin && /\/stone(?:-[\w-]+)?\.jpg$/i.test(u.pathname),
        (route) => {
          const request = route.request()
          if (request.resourceType() !== 'image') return route.continue()
          stoneURL = request.url()
          return route.fulfill({ contentType: 'image/jpeg', body: images[i] })
        },
      )
      // 各轮使用全新的浏览器上下文，从开始导航计时到场景准备完成。
      const start = performance.now()
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(
        () => document.querySelector('#splash')?.classList.contains('done'),
        undefined,
        { timeout: 20000 },
      )
      const ready = performance.now() - start
      if (!stoneURL) throw Error('页面未请求同源的岩石颜色贴图，请检查 stone*.jpg 资源路径')
      const result = await page.evaluate(async () => {
        const ctx = document.querySelector('canvas').getContext('webgl2')
        const ext = ctx.getExtension('WEBGL_debug_renderer_info')
        const gpu = ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown'
        const frame = () => new Promise(requestAnimationFrame)
        for (let j = 0; j < 40; j++) await frame()
        let start = await frame(),
          prev = start
        const intervals = []
        for (let j = 0; j < 120; j++) {
          const t = await frame()
          intervals.push(t - prev)
          prev = t
        }
        intervals.sort((a, b) => a - b)
        return { gpu, fps: 120000 / (prev - start), p95: intervals[113] }
      })
      const width = await page.evaluate(async (src) => {
        const img = new Image()
        img.src = src
        await img.decode()
        return img.naturalWidth
      }, stoneURL)
      if (!i && !stats[i].length) console.log(result.gpu)
      const record = {
        width,
        bytes: images[i].length,
        ready: Math.round(ready),
        fps: +result.fps.toFixed(1),
        p95: +result.p95.toFixed(2),
      }
      console.log(record)
      stats[i].push(record)
      await page.close()
    }
  }
  for (const runs of stats) {
    const median = (key) => runs.map((v) => v[key]).sort((a, b) => a - b)[1]
    console.log('median', runs[0].width, median('ready'), median('fps'), median('p95'))
  }
})
