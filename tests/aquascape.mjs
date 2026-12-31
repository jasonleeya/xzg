import { withSite } from './site.mjs'
import { tsImport } from 'tsx/esm/api'
const { feed } = await tsImport('../src/config.ts', import.meta.url)
import assert from 'node:assert/strict'

await withSite(async ({ url, newPage }) => {
  const p = await newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(16000)
  const click = (s) => p.locator(s).click()
  const choose = (id, value) => p.selectOption('#' + id, String(value))
  const set = (id, value) => p.locator('#' + id).fill(String(value))
  const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('aquarium.layout.v1')))
  const snap = async (name) => {
    await p.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
    if (process.env.CAPTURE_DIR)
      await p.screenshot({ path: process.env.CAPTURE_DIR + '/' + name + '.png' })
  }
  const drag = async (x, z, endX, endZ) => {
    await p.mouse.move(x, z)
    await p.mouse.down()
    await p.mouse.move(endX, endZ, { steps: 8 })
    await p.mouse.up()
  }
  await p.goto(url)
  await p.waitForSelector('#splash.done', { state: 'attached' })
  await p.keyboard.press('g')
  assert.equal(await p.getAttribute('#feed', 'aria-pressed'), 'true')
  assert.equal(await p.getAttribute('#pause', 'aria-label'), '继续播放')
  assert.equal(await p.textContent('#mealStatus'), '')
  await click('#edit')
  assert.equal(await p.getAttribute('#feed', 'aria-pressed'), 'false')
  await click('[data-page=decor]')
  await click('#preset')
  await click('[data-asset=pebble]')
  await click('#clearPebbles')
  assert.equal((await state()).pebbles.length, 0)
  await choose('variant', 2)
  await p.mouse.click(550, 410)
  assert.equal((await state()).pebbles.length, 1)
  await click('#pluck')
  await p.mouse.click(550, 410)
  assert.equal((await state()).pebbles.length, 0)
  await click('#scatter')
  await choose('variant', 0)
  assert.equal(await p.inputValue('#density'), '0')
  await drag(180, 404, 906, 410)
  const pebbles = (await state()).pebbles
  assert(pebbles.length >= 5 && pebbles.length < 21)
  assert(new Set(pebbles.map((g) => g.r)).size > 2)
  await snap('sparse')
  await click('#undo')
  assert.equal((await state()).pebbles.length, 0)
  for (const [x, z] of [
    [319, 444],
    [321, 468],
    [292, 462],
    [358, 477],
    [335, 494],
    [377, 474],
    [343, 454],
    [372, 495],
    [602, 343],
    [618, 350],
    [640, 346],
    [626, 332],
    [572, 329],
    [825, 538],
    [789, 503],
    [780, 530],
    [840, 551],
    [818, 560],
  ])
    await p.mouse.click(x, z)
  const count = (await state()).pebbles.length
  assert(count > 7)
  await click('#undo')
  assert.equal((await state()).pebbles.length, count - 1)
  await click('#redo')
  assert.equal((await state()).pebbles.length, count)
  await click('[data-page=sand]')
  await click('#layers')
  await choose('newMaterial', 5)
  await set('depth', 2)
  await click('#baseLayer')
  assert.deepEqual(
    (await state()).layers.map((l) => l.material),
    [5, 0],
  )
  await choose('newMaterial', 3)
  await set('depth', 1.5)
  await click('#localLayer')
  await set('radius', 21)
  await drag(155, 268, 438, 297)
  await drag(845, 344, 866, 575)
  const soil = (await state()).layers[2]
  assert.equal(soil.material, 3)
  assert(Math.max(...soil.depth) > 0.055 && Math.min(...soil.depth) === 0)
  await click('[data-brush=strip]')
  await p.mouse.click(856, 460)
  await click('#undo')
  await click('#layerDown')
  assert.deepEqual(
    (await state()).layers.map((l) => l.material),
    [5, 3, 0],
  )
  await click('#layerUp')
  await click('[data-brush=spread]')
  await click('[data-view="1"]')
  await snap('profile')
  await click('[data-view="0"]')
  await snap('layers')
  await click('[data-view="3"]')
  await snap('layer-top')
  await choose('newMaterial', 4)
  await click('#fullLayer')
  await snap('whole-gravel')
  await click('[data-view="0"]')
  await snap('gravel-angle')
  await click('#dropLayer')
  await choose('newMaterial', 5)
  await click('#fullLayer')
  await snap('lava-angle')
  await click('#dropLayer')
  await click('[data-view="3"]')
  await click('[data-page=decor]')
  await click('[data-asset=wood]')
  await choose('variant', 0)
  await set('size', 150)
  await set('angle', 20)
  await p.mouse.click(305, 362)
  await choose('variant', 1)
  await set('size', 120)
  await p.mouse.click(815, 411)
  await choose('variant', 3)
  await set('angle', 345)
  await p.mouse.click(627, 354)
  await click('[data-asset=rock]')
  await choose('variant', 3)
  await p.mouse.click(244, 405)
  await choose('variant', 2)
  await p.mouse.click(905, 480)
  await click('[data-category=plants]')
  await click('[data-asset=botanical]')
  assert.equal(await p.locator('#variant option').count(), 6)
  await choose('variant', 5)
  await click('[data-stage="1"]')
  await p.mouse.click(740, 344)
  const planted = (await state()).items.at(-1)
  assert.equal(planted.kind, 'botanical')
  assert.equal(planted.stage, 1)
  assert.equal(planted.variant, 5)
  await click('#undo')
  await click('[data-asset=red]')
  await choose('variant', 1)
  await set('size', 130)
  for (let i = 0; i < 3; i++) {
    await click('[data-stage="' + i + '"]')
    await p.mouse.click(397 - i * 98, 283)
  }
  await click('[data-asset=fern]')
  await choose('variant', 1)
  await p.mouse.click(870, 535)
  await p.mouse.click(337, 440)
  await click('[data-asset=grass]')
  await choose('variant', 2)
  await p.mouse.click(904, 327)
  await p.mouse.click(208, 338)
  await click('[data-view="0"]')
  await snap('objects-new')
  await click('[data-category=hard]')
  assert.equal(await p.getAttribute('[data-asset=rock]', 'aria-pressed'), 'true')
  await click('[data-asset=wood]')
  await p.mouse.move(1030, 221)
  await snap('wood')
  await click('[data-view="1"]')
  await snap('front-new')
  if (process.env.CAPTURE_DIR) {
    const [download] = await Promise.all([p.waitForEvent('download'), click('#export')])
    await download.saveAs(process.env.CAPTURE_DIR + '/Woodland.json')
  }
  const saved = await state()
  assert.equal(saved.items.filter((i) => i.kind === 'wood').length, 3)
  assert.deepEqual(
    saved.items.filter((i) => i.kind === 'red').map((i) => i.stage),
    [0, 1, 2],
  )
  await click('#finish')
  await p.reload()
  await p.waitForSelector('#splash.done', { state: 'attached' })
  await click('#edit')
  await click('[data-page=life]')
  await click('#plus-koi')
  assert.deepEqual((await state()).items, saved.items)
  assert.deepEqual((await state()).layers, saved.layers)
  await click('#finish')
  await click('#settings')
  await choose('feedType', 'mixed')
  await click('#close')
  await click('[data-view="3"]')
  await click('#feed')
  await p.mouse.move(720, 450)
  await p.waitForSelector('#scene.feed-aim')
  assert.equal(await p.getAttribute('#pause', 'aria-label'), '继续播放')
  assert.equal(await p.textContent('#mealStatus'), '')
  await p.mouse.click(720, 450)
  await p.waitForFunction((n) => {
    const summary = document.querySelector('#mealStatus').textContent.match(/\d+/g)?.map(Number)
    const sinking = Math.ceil(n / 5)
    return (
      summary?.[0] === n &&
      summary[1] === n - sinking &&
      summary[2] === sinking &&
      summary[3] === 0 &&
      summary[4] === 0
    )
  }, feed.portion)
  assert.equal(await p.getAttribute('#pause', 'aria-label'), '暂停动画')
  // 两次快速点击都应投粮，镜头仍停在俯视。
  await p.mouse.move(800, 450)
  await p.waitForSelector('#scene.feed-aim')
  await p.mouse.dblclick(800, 450)
  await p.waitForFunction(
    (n) =>
      Number(document.querySelector('#mealStatus').textContent.match(/^已投\s+(\d+)/)?.[1]) === n * 3,
    feed.portion,
  )
  assert.equal(await p.getAttribute('[data-view="3"]', 'aria-pressed'), 'true')
  await p.waitForSelector('#mealStatus')
  await snap('feeding-new')
  await click('#pause')
})
console.log(
  'PASS: scatter, pluck, remove, layers, soil brush, profiles, wood, growth, persistence and food',
)
