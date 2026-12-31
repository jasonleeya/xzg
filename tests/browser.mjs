import { withSite } from './site.mjs'
import { tsImport } from 'tsx/esm/api'
const { feed } = await tsImport('../src/config.ts', import.meta.url)
import { strict as assert } from 'node:assert'

await withSite(async ({ url, newPage }) => {
  const p = await newPage({
    viewport: { width: 1280, height: 720 },
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
  })
  // 直接统计 3D 绘制调用，避免把浏览器的界面合成误认成动画帧。
  await p.addInitScript(() => {
    window.drawCount = 0
    const api = WebGL2RenderingContext.prototype
    const original = api.drawElements
    api.drawElements = function (...args) {
      window.drawCount++
      return original.apply(this, args)
    }
  })
  await p.goto(url)
  await p.waitForSelector('#splash.done', { state: 'attached' })
  if (!process.argv[2]) {
    await p.keyboard.press('F2')
    assert.equal(await p.locator('#debug, #debugPanel').count(), 0, '发布版不应提供调试入口')
  }
  // 底部工具栏使用背景模糊，像素对比时排除其合成区域。
  await p.addStyleTag({ content: '.shade{display:none} *{backdrop-filter:none!important}' })
  const shot = async () => p.screenshot({ clip: { x: 276, y: 146, width: 740, height: 422 } })
  const settle = async (ms = 400) => {
    await p.waitForTimeout(ms)
    await p.evaluate(async () => {
      for (let f = 0; f < 5; f++) await new Promise(requestAnimationFrame)
    })
  }
  await settle(600)
  const live = await shot()
  await settle()
  assert(!live.equals(await shot()), 'animation')
  await p.click('#pause')
  await settle()
  const paused = await shot()
  const draws = await p.evaluate(() => window.drawCount)
  assert(draws > 0)
  await settle()
  assert.equal(await p.evaluate(() => window.drawCount), draws, '暂停时不应继续提交绘制')
  await compareToPause(await shot(), 'paused frame should be stable')
  await p.click('#settings')
  assert.equal(await p.inputValue('#tint'), '0')
  await p.fill('#tint', '85')
  assert.equal(await p.textContent('#tintValue'), '85%')
  await p.click('#close')
  await settle()
  assert(!paused.equals(await shot()), 'tint control should change the water')
  await p.click('#settings')
  await p.click('#reset')
  assert.equal(await p.inputValue('#tint'), '0')
  await p.click('#close')
  await settle()
  await compareToPause(await shot(), 'clear water reset')
  await p.click('#settings')
  await p.click('#optics')
  await p.click('#close')
  await settle()
  assert(!paused.equals(await shot()), 'optical comparison')
  await p.click('#settings')
  await p.click('#reset')
  await p.click('#close')
  await settle()
  await compareToPause(await shot(), 'optics reset')
  async function compareToPause(reset, description) {
    if (paused.equals(reset)) return
    let diff = await p.evaluate(
      async (data) => {
        const canvas = document.createElement('canvas')
        canvas.width = 740
        canvas.height = 422
        let ctx = canvas.getContext('2d'),
          arrays = []
        for (const s of data) {
          const img = new Image()
          img.src = 'data:image/png;base64,' + s
          await img.decode()
          ctx.drawImage(img, 0, 0)
          arrays.push(ctx.getImageData(0, 0, 740, 422).data)
        }
        let n = 0,
          total = 0,
          peak = 0,
          xMin = 740,
          yMin = 422,
          xMax = 0,
          yMax = 0
        for (let i = 0; i < arrays[0].length; i += 4) {
          let d = Math.max(...[0, 1, 2].map((k) => Math.abs(arrays[0][i + k] - arrays[1][i + k])))
          if (!d) continue
          n++
          total += d
          peak = Math.max(peak, d)
          let x = (i / 4) % 740,
            y = Math.floor(i / 4 / 740)
          xMin = Math.min(x, xMin)
          xMax = Math.max(x, xMax)
          yMin = Math.min(y, yMin)
          yMax = Math.max(y, yMax)
        }
        return { n, total, peak, xMin, yMin, xMax, yMax }
      },
      [paused.toString('base64'), reset.toString('base64')],
    )
    console.log(diff)
    // WebGL resolves and compositing may round individual 8-bit channels by one
    // or two on isolated pixels (multisample resolve order varies). Real
    // regressions light up thousands of pixels — keep n tiny.
    assert(diff.peak <= 2 && diff.n <= 8, description)
  }
  await p.mouse.move(640, 320)
  await p.mouse.down()
  await p.mouse.move(455, 360, { steps: 6 })
  await p.mouse.up()
  await settle(900)
  const orbit = await shot()
  assert(!paused.equals(orbit), 'drag')
  await p.mouse.wheel(0, -260)
  await settle(850)
  assert(!orbit.equals(await shot()), 'zoom')
  for (const i of [1, 2, 3, 0]) {
    await p.locator('[data-view="' + i + '"]').click()
    await settle(1050)
    assert.equal(await p.locator('[data-view][aria-pressed=true]').getAttribute('data-view'), String(i))
  }
  // 生物列表：悬停条目即高亮个体，点击可固定，再点取消。
  await p.click('#life')
  await p.waitForSelector('#lifePanel:not([hidden])')
  await p.hover('#lifeRows button:first-child')
  await p.waitForSelector('.fishTag')
  await p.hover('#lifeClose')
  await p.waitForFunction(() => document.querySelectorAll('.fishTag').length === 0)
  await p.click('#lifeRows button:first-child')
  await p.waitForSelector('.fishTag')
  const tags = await p.locator('.fishTag').count()
  assert.equal(tags, 1, '点击条目应只高亮那只生物')
  await p.waitForSelector('#infoCard.on')
  assert((await p.textContent('#infoCard')).includes('锦鲤'))
  await p.click('#lifeRows button:first-child')
  // 取消固定后指针仍停在该行上，预览标签会保留；移出列表后才消失。
  await p.hover('#lifeClose')
  await p.waitForFunction(() => document.querySelectorAll('.fishTag').length === 0)
  await p.click('#lifeClose')

  await p.keyboard.press('h')
  // 界面从屏幕边缘滑出约 0.45s，等头部完全移出视口后再继续。
  await p.waitForFunction(() => {
    const header = document.querySelector('header')
    return header && header.getBoundingClientRect().bottom < 0
  })
  await p.click('#show')

  // 等待射线实际命中缸口，避免在俯视镜头还在移动时误点。
  const aim = async () => {
    await p.mouse.move(640, 360)
    await p.waitForSelector('#scene.feed-aim')
  }
  const checkWaiting = async () => {
    assert.equal(await p.getAttribute('#feed', 'aria-pressed'), 'true')
    assert.equal(await p.getAttribute('#pause', 'aria-label'), '继续播放')
    assert.equal(await p.textContent('#mealStatus'), '')
  }
  await p.click('#feed')
  await checkWaiting()
  assert.match(await p.textContent('#guide'), /移至缸口.*左键.*撒粮.*右键.*回正/)
  await p.keyboard.press('4')
  await aim()
  assert.match(await p.textContent('#guide'), /混合颗粒/)
  await p.mouse.move(16, 360)
  await p.waitForSelector('#scene.feed-aim', { state: 'detached' })
  await p.mouse.click(16, 360)
  await checkWaiting()
  await aim()
  // 缸口上方的拖动是挪动投喂点。按住拖拽超过长按阈值后连续投喂启动，
  // 并和单击一样解除暂停——这是新交互规格下的确定性行为。
  await p.mouse.down()
  await p.mouse.move(700, 360, { steps: 3 })
  await p.waitForTimeout(700)
  await p.mouse.up()
  await p.waitForFunction(
    (n) => Number(document.querySelector('#mealStatus').textContent.match(/^已投\s+(\d+)/)?.[1]) >= n,
    feed.portion,
  )
  assert.equal(await p.getAttribute('#pause', 'aria-label'), '暂停动画')
  await p.keyboard.press('4')
  await aim()
  await p.mouse.click(640, 360)
  const portion = feed.portion
  await p.waitForFunction(
    (n) => Number(document.querySelector('#mealStatus').textContent.match(/^已投\s+(\d+)/)?.[1]) >= n * 2,
    portion,
  )
  assert.match(await p.textContent('#guide'), /长按连续投喂/)
  await p.mouse.down()
  await p.waitForTimeout(900)
  await p.mouse.up()
  await p.waitForFunction((portion) => {
    const match = document.querySelector('#mealStatus').textContent.match(/^已投\s+(\d+)/)
    return match && Number(match[1]) >= portion * 3
  }, portion)
  assert.equal(await p.getAttribute('#pause', 'aria-label'), '暂停动画')
  await p.keyboard.press('Escape')
  assert.equal(await p.getAttribute('#feed', 'aria-pressed'), 'false')
  await p.waitForSelector('#scene.feed-aim', { state: 'detached' })
  await p.keyboard.press('g')
  assert.equal(await p.getAttribute('#feed', 'aria-pressed'), 'true')
  await p.keyboard.press('g')
  assert.equal(await p.getAttribute('#feed', 'aria-pressed'), 'false')
  assert.equal(await p.getAttribute('#pause', 'aria-label'), '暂停动画')
  await p.keyboard.press('g')
  await aim()
  await p.evaluate(() => {
    window.addEventListener('contextmenu', (e) => (window.menuBlocked = e.defaultPrevented), {
      once: true,
    })
  })
  await p.mouse.click(640, 360, { button: 'right' })
  assert.equal(await p.evaluate(() => window.menuBlocked), true)
  assert.equal(await p.getAttribute('#feed', 'aria-pressed'), 'false')
  assert.equal(await p.getAttribute('[data-view="1"]', 'aria-pressed'), 'true')
  const finalMealStatus = await p.textContent('#mealStatus')
  assert(Number(finalMealStatus.match(/^已投\s+(\d+)/)?.[1]) >= portion * 3)
  assert.match(await p.textContent('#guide'), /拖动旋转/)
  await p.click('#fullscreen')
  await settle()
  assert(await p.evaluate(() => !!document.fullscreenElement))
  await p.click('#fullscreen')
  await settle()
  await p.setViewportSize({ width: 360, height: 760 })
  const fit = await p.evaluate(() =>
    Array.from(document.querySelectorAll('.dock button,nav button')).every((b) => {
      let r = b.getBoundingClientRect()
      return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
    }),
  )
  assert(fit, 'mobile fit')
  await p.locator('#settings').click()
  assert(await p.locator('#tint').isVisible())
  await p.locator('#close').click()
})
console.log(
  'PASS: same-origin loading, motion, pause, clear water, optical comparison, reset, drag, zoom, presets, hide, feed, fullscreen, mobile fit',
)
