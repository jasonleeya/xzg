import { withSite } from './site.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { tsImport } from 'tsx/esm/api'
const { MAX_LIFE, initialLayout, totalLife } = await tsImport('../src/editor/state.ts', import.meta.url)
const threeLife = '3 / ' + MAX_LIFE

await withSite(async ({ url, newPage }) => {
  const page = await newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    hasTouch: true,
  })
  page.setDefaultTimeout(10000)
  // 记录水体着色器的提交。排水后不得继续绘制水面或任何折射缓冲。
  await page.addInitScript(() => {
    const api = WebGL2RenderingContext.prototype
    const shaderSource = api.shaderSource
    const attach = api.attachShader
    const use = api.useProgram
    const draw = api.drawElements
    window.wetDraws = 0
    api.shaderSource = function (shader, source) {
      shader.isWater = source.includes('float fresnel(')
      shaderSource.call(this, shader, source)
    }
    api.attachShader = function (program, shader) {
      if (shader.isWater) program.isWater = true
      attach.call(this, program, shader)
    }
    api.useProgram = function (program) {
      this.wet = !!program?.isWater
      use.call(this, program)
    }
    api.drawElements = function (...args) {
      if (this.wet) window.wetDraws++
      draw.apply(this, args)
    }
  })
  await page.goto(url)
  const ready = () => page.waitForSelector('#splash.done', { state: 'attached' })
  await ready()
  const click = (selector) => page.locator(selector).click()
  const snapshot = async (name) => {
    await page.evaluate(
      () =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    if (process.env.CAPTURE_DIR)
      await page.screenshot({ path: process.env.CAPTURE_DIR + '/' + name + '.png' })
  }
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('aquarium.layout.v1')))
  const wetDraws = () => page.evaluate(() => window.wetDraws)
  const wetStart = await wetDraws()
  assert(wetStart > 0)
  await click('#edit')
  await page.mouse.move(535, 465)
  await snapshot('studio')
  // 即使浏览器启用减少动态效果，刚切换标签也应有造景画面。
  const hasImage = await page.evaluate(async () => {
    const canvas = document.querySelector('#scene')
    const gl = canvas.getContext('webgl2')
    return gl.drawingBufferWidth > 0 && gl.drawingBufferHeight > 0
  })
  assert(hasImage)
  const view = async (i) => {
    await click('[data-view="' + i + '"]')
    await snapshot('dry-' + i)
    assert.equal(
      await page.locator('[data-view][aria-pressed=true]').getAttribute('data-view'),
      String(i),
    )
  }
  await view(0)
  await snapshot('drained')
  await click('#sandOnly')
  await click('#contours')
  await snapshot('contour')
  await view(1)
  await page.keyboard.press('3')
  await snapshot('side')
  assert.equal(await page.locator('[data-view][aria-pressed=true]').getAttribute('data-view'), '2')
  await click('[data-page="decor"]')
  assert.equal(await page.locator('[data-view][aria-pressed=true]').getAttribute('data-view'), '2')
  await click('[data-page="sand"]')
  await click('#flatten')
  await page.mouse.move(548, 608)
  await snapshot('side-brush')
  assert(await page.locator('#brushRing').isVisible(), '侧面笔刷对准砂层')
  await page.mouse.click(548, 608)
  assert(Math.max(...(await state()).heights) > 0.19, '侧面可塑形')
  await click('#undo')
  const flat = await state()
  for (const button of ['right', 'left']) {
    if (button === 'left') await click('#orbit')
    await page.mouse.move(525, 610)
    await page.mouse.down({ button })
    await page.mouse.move(650, 705, { steps: 4 })
    await page.mouse.up({ button })
    assert.equal(await page.locator('[data-view][aria-pressed=true]').count(), 0)
    assert.deepEqual(await state(), flat, '旋转不能修改布局')
    await view(0)
  }
  const crop = { x: 125, y: 140, width: 650, height: 480 }
  const beforeZoom = await page.screenshot({ clip: crop })
  await page.mouse.move(460, 360)
  await page.mouse.wheel(0, -270)
  await page.waitForTimeout(600)
  assert(!beforeZoom.equals(await page.screenshot({ clip: crop })), '编辑时可以滚轮缩放')
  await view(0)
  await click('#paint')
  await page.mouse.move(555, 560)
  await snapshot('sloped')
  assert(await page.locator('#brushRing').isVisible(), '斜视笔刷')
  await page.mouse.click(555, 560)
  assert(Math.max(...(await state()).heights) > 0.19, '斜视可塑形')
  await click('#undo')
  await click('#contours')
  await click('#sandOnly')
  await view(3)
  assert.equal(await wetDraws(), wetStart)
  await page.mouse.move(440, 450)
  await page.mouse.down()
  await page.mouse.move(640, 475, { steps: 12 })
  await page.mouse.up()
  const hill = await state()
  assert(Math.max(...hill.heights) > 0.19, 'drag raises sand')
  await click('#undo')
  assert.deepEqual((await state()).heights, flat.heights)
  await click('#redo')
  assert.deepEqual((await state()).heights, hill.heights)
  await click('[data-brush="lower"]')
  await page.mouse.click(570, 465)
  assert.notDeepEqual((await state()).heights, hill.heights)
  await click('[data-brush="smooth"]')
  await page.mouse.click(570, 465)
  await click('[data-sand="1"]')
  assert.equal((await state()).substrate, 1)
  await click('#restoreLayout')
  await click('[data-page="decor"]')
  await click('#preset')
  await page.mouse.click(553, 455)
  assert.equal((await state()).items.length, 1)
  await click('[data-asset="erase"]')
  await page.mouse.click(553, 455)
  assert.equal((await state()).items.length, 0)
  await click('#undo')
  await click('[data-category=plants]')
  for (const [name, x, y] of [
    ['fern', 486, 472],
    ['red', 578, 399],
    ['grass', 389, 509],
  ]) {
    await click('[data-asset="' + name + '"]')
    await page.mouse.click(x, y)
  }
  await snapshot('placed')
  assert.equal((await state()).items.length, 4)
  await click('[data-page="life"]')
  await snapshot('return-to-water')
  assert((await wetDraws()) > wetStart)
  await click('#emptyLife')
  await click('#plus-shrimp')
  await click('#plus-shrimp')
  await click('#plus-koi')
  await click('#plus-neon')
  await click('#minus-neon')
  assert.equal(await page.textContent('#lifeCount'), threeLife)
  await snapshot('creatures')
  const saved = await state()
  assert.equal(saved.life.shrimp, 2)
  const [download] = await Promise.all([page.waitForEvent('download'), click('#export')])
  const saveFile = await download.path()
  const data = JSON.parse(await readFile(saveFile, 'utf8'))
  assert.deepEqual(saved, data)
  await click('#finish')
  await page.reload()
  await ready()
  await click('#edit')
  await click('[data-page="life"]')
  assert.equal(await page.textContent('#lifeCount'), threeLife)
  await click('#restoreLayout')
  assert.equal(await page.textContent('#lifeCount'), totalLife(initialLayout()) + ' / ' + MAX_LIFE)
  await page.setInputFiles('#import', {
    name: 'scene.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  })
  await page.waitForFunction(
    (expected) => document.querySelector('#lifeCount').textContent === expected,
    threeLife,
  )
  assert.deepEqual(await state(), saved)
  await page.setInputFiles('#import', {
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  })
  await page.waitForFunction(() => document.querySelector('#note').textContent.includes('无效'))
  assert.deepEqual(await state(), saved)
  await click('#restoreLayout')
  await click('#plus-shrimp')
  await page.waitForTimeout(1850)
  await snapshot('fish-panel')
  await page.setViewportSize({ width: 390, height: 844 })
  await click('[data-page="sand"]')
  await page.mouse.click(190, 219)
  await snapshot('mobile-editor')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= 390))
  const mobileState = await state()
  await page.locator('#orbit').tap()
  const session = await page.context().newCDPSession(page)
  const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  await touch('touchStart', [{ x: 210, y: 165 }])
  await touch('touchMove', [{ x: 250, y: 85 }])
  await touch('touchEnd', [])
  await snapshot('mobile-rotate')
  assert.equal(await page.locator('[data-view][aria-pressed=true]').count(), 0)
  assert.deepEqual(await state(), mobileState)
  await click('#finish')
  assert(await page.locator('#edit').isVisible())
})
console.log(
  'PASS: dry scene, camera, zoom, side brush, touch, terrain, history, objects, animals, reload, file round trip, invalid data, mobile',
)
