import { files, withSite } from './tests/site.mjs'
import { dirname } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
const output = files[0] || 'dist/Optics.jpg'
if (files.length > 1) throw Error('用法 node compare.mjs [开发页面 URL] [输出 JPG 路径]')

await withSite(async ({ url, newPage }) => {
  const page = await newPage({ viewport: { width: 1360, height: 830 }, reducedMotion: 'reduce' })
  await page.goto(url)
  await page.waitForSelector('#splash.done', { state: 'attached' })
  await page.waitForTimeout(400)
  const frames = []
  for (const active of [true, false]) {
    if (!active) {
      await page.click('#settings')
      await page.click('#optics')
      await page.click('#close')
    }
    for (const [num, x, y, width, height] of [
      [2, 120, 100, 1120, 584],
      [3, 394, 108, 572, 618],
      [4, 112, 89, 1136, 592],
    ]) {
      await page.keyboard.press(String(num))
      await page.waitForTimeout(180)
      const buf = await page.screenshot({ clip: { x, y, width, height } })
      frames.push(buf.toString('base64'))
    }
  }
  let result = await page.evaluate(async (frames) => {
    const sheet = document.createElement('canvas')
    sheet.width = 2052
    sheet.height = 1020
    const g = sheet.getContext('2d')
    g.fillStyle = '#101f1f'
    g.fillRect(0, 0, sheet.width, sheet.height)
    g.imageSmoothingQuality = 'high'
    const text = (x, y, label, size, color = '#ecfaf7', weight = 500) => {
      g.fillStyle = color
      g.font = weight + ' ' + size + 'px "Microsoft YaHei",sans-serif'
      g.fillText(label, x, y)
    }
    text(35, 57, '心之缸    /    水体光学对照', 32, '#e1f8ee', 600)
    text(1400, 54, '固定鱼群与水草姿态，仅切换折射与菲涅尔反射', 25, '#b3cfc5')
    const pos = [158, 910, 1280],
      widths = [736, 354, 736]
    for (let i = 0; i < 3; i++) text(pos[i], 116, ['正面玻璃', '侧面玻璃', '俯视水面'][i], 26)
    for (let i = 0; i < 6; i++) {
      const pic = new Image()
      pic.src = 'data:image/png;base64,' + frames[i]
      await pic.decode()
      const x = pos[i % 3],
        y = i > 2 ? 568 : 134,
        w = widths[i % 3]
      g.drawImage(pic, x, y, w, (w * pic.height) / pic.width)
    }
    text(36, 338, '开启', 31, '#bff3d7', 600)
    text(36, 772, '关闭', 31, '#c6d4ce', 600)
    text(158, 995, '留意缸角附近的鱼影、侧面的纵深，以及水面下方砂道的弯曲。', 23, '#b3cfc5')
    return sheet.toDataURL('image/jpeg', 0.945).split(',')[1]
  }, frames)
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, Buffer.from(result, 'base64'))
})
