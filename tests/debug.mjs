import assert from 'node:assert/strict'
import { withSite } from './site.mjs'

// 使用独立的浏览器上下文，不读写玩家的浏览器配置。
await withSite(async ({ url, newPage }) => {
  const page = await newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  const ready = () => page.waitForSelector('#splash.done', { state: 'attached' })
  const average = () => page.textContent('#debugAverage')
  const stored = () => page.evaluate(() => localStorage.getItem('aquarium.layout.v1'))
  await page.addInitScript(() => {
    window.heapReads = []
    const read = Object.getOwnPropertyDescriptor(Performance.prototype, 'memory')?.get
    Object.defineProperty(performance, 'memory', {
      configurable: true,
      get() {
        window.heapReads.push(performance.now())
        return read?.call(performance)
      },
    })
  })
  const reads = () => page.evaluate(() => window.heapReads.length)
  await page.goto(url)
  await ready()
  const original = await stored()
  assert.equal(await reads(), 0)
  await page.keyboard.press('F2')
  await page.waitForSelector('#debugPanel', { timeout: 3000 })
  assert(await page.isVisible('#debugOverview'))
  for (const selector of ['nav', '.dock', '#debugPanel']) {
    const filter = await page.locator(selector).evaluate((el) => getComputedStyle(el).backdropFilter)
    assert.match(filter, /^blur\(/)
    assert.doesNotMatch(filter, /url\(/)
  }
  assert.match(await page.textContent('#debugHeap'), /^\d+\.\d \/ \d+ MiB$/)
  assert.equal(await page.textContent('#debugFishCount'), '19')
  assert(Number(await page.textContent('#debugDrawCalls')) > 0)
  assert.match(await page.textContent('#debugResourceCounts'), /^[1-9]\d* \/ [1-9]\d*$/)
  await page.waitForFunction(() => window.heapReads.length >= 2)
  assert(await page.evaluate(() => window.heapReads[1] - window.heapReads[0] >= 1000))
  assert.equal(await page.textContent('#debugFps'), '0.0')
  await page.click('#debugTabFeeding')
  const beforeFeeding = await reads()
  assert.equal(await page.inputValue('input[name=portion]'), '5')
  await page.click('#debugFull')
  assert.equal(await average(), '100.0%')
  await page.selectOption('#debugSpecies', 'neon')
  await page.selectOption('#debugFish', 'neon-2')
  await page.fill('#debugSatiety', '52')
  await page.press('#debugSatiety', 'Enter')
  assert.equal(await average(), '52.0%')
  await page.selectOption('#debugFish', 'neon-3')
  assert.equal(await average(), '100.0%')
  await page.selectOption('#debugFish', 'neon-2')
  await page.click('#debugEmpty')
  assert.equal(await average(), '0.0%')
  await page.click('#debugCooldown')
  assert.equal(await page.textContent('#debugDigest'), '0.0 秒')
  await page.selectOption('#debugSpecies', '')
  await page.click('#debugFull')
  await page.fill('input[name=decay]', '0')
  await page.fill('input[name=sinkSpeed]', '40')
  await page.fill('input[name=digest]', '0')
  await page.press('input[name=digest]', 'Tab')
  assert.equal(await page.inputValue('input[name=digest]'), '1')
  await page.fill('input[name=portion]', '5')
  await page.press('input[name=portion]', 'Enter')
  await page.click('#feed')
  await page.mouse.move(570, 260)
  await page.waitForSelector('#scene.feed-aim')
  await page.mouse.click(570, 260)
  await page.waitForFunction(() => /^已投 5\s/.test(document.querySelector('#mealStatus').textContent))
  assert.equal(await average(), '100.0%')
  await page.click('#pause')
  await page.click('#debugClearFood')
  await page.waitForSelector('#mealStatus', { state: 'hidden' })
  await page.click('#debugReset')
  assert.equal(await reads(), beforeFeeding)
  assert.equal(await page.inputValue('input[name=portion]'), '5')
  assert.equal(await page.inputValue('input[name=decay]'), '5')
  assert.equal(await page.inputValue('input[name=sinkSpeed]'), '45')
  assert.equal(await page.inputValue('input[name=digest]'), '1')
  await page.keyboard.press('Escape')
  assert(!(await page.isVisible('#debugPanel')))
  assert.equal(await page.getAttribute('#feed', 'aria-pressed'), 'true')
  await page.mouse.click(500, 280, { button: 'right' })
  assert.equal(await page.getAttribute('#feed', 'aria-pressed'), 'false')
  assert.equal(await stored(), original)
  await page.keyboard.press('F2')
  await page.click('#debugTabOverview')
  if ((await page.getAttribute('#pause', 'aria-label')) === '继续播放') await page.click('#pause')
  await page.waitForFunction(() => Number(document.querySelector('#debugFps').textContent) > 0)
  await page.keyboard.press('F2')
  const afterClose = await reads()
  await page.waitForTimeout(1200)
  assert.equal(await reads(), afterClose)
  await page.reload()
  await ready()
  await page.evaluate(() => Object.defineProperty(performance, 'memory', { value: undefined }))
  await page.click('#debug')
  assert.equal(await page.textContent('#debugHeap'), '浏览器未提供')
  await page.setViewportSize({ width: 360, height: 760 })
  assert(
    await page.evaluate(() => {
      const p = document.querySelector('#debugPanel')
      return p.scrollWidth <= p.clientWidth
    }),
  )
  await page.click('#debugTabFeeding')
  assert.equal(await average(), '0.0%')
  assert(
    await page.evaluate(() => {
      const p = document.querySelector('#debugPanel')
      return p.scrollWidth <= p.clientWidth && p.getBoundingClientRect().right <= innerWidth
    }),
  )
})
console.log(
  'PASS: F2, FPS, heap sampling and fallback, all/species/individual satiety, reset, portion, clear food, layout isolation, mobile',
)
