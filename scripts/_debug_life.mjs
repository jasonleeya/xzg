import { withSite } from '../tests/site.mjs'

await withSite(async ({ url, newPage }) => {
  const p = await newPage({ viewport: { width: 1280, height: 720 } })
  await p.goto(url)
  await p.waitForSelector('#splash.done', { state: 'attached' })
  await p.click('#life')
  await p.waitForTimeout(600)
  console.log('panel hidden attr:', await p.getAttribute('#lifePanel', 'hidden'))
  console.log(
    'panelOpen style display:',
    await p.evaluate(() => getComputedStyle(document.getElementById('lifePanel')).display),
  )
  console.log(
    'rows children:',
    await p.evaluate(() => document.getElementById('lifeRows').children.length),
  )
  console.log('rows html head:', (await p.innerHTML('#lifeRows')).slice(0, 160))
  console.log('console errors suppressed — check page errors:')
  p.on('pageerror', (e) => console.log('PAGEERROR:', e.message))
  await p.waitForTimeout(500)
  console.log(
    'rows children after wait:',
    await p.evaluate(() => document.getElementById('lifeRows').children.length),
  )
})
