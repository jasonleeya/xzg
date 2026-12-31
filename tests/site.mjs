import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer, preview } from 'vite'

// 所有脚本都可把已启动的开发地址作为首个参数，其余参数留给图片工具。
export const files = process.argv.slice(2)
const target = /^https?:\/\//i.test(files[0]) ? files.shift() : null

function watchPage(page, origin, issues) {
  page.on('pageerror', (error) => issues.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') issues.push(message.text())
  })
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== origin)
      issues.push(`跨域请求 ${url.href}`)
  })
  page.on('response', (response) => {
    if (response.status() >= 400) issues.push(`HTTP ${response.status()} ${response.url()}`)
  })
  page.on('requestfailed', (request) => {
    if (/^https?:/.test(request.url())) issues.push(`${request.failure()?.errorText} ${request.url()}`)
  })
}

export async function withSite(run, { dev = false } = {}) {
  if (!target && !dev && !existsSync('dist/index.html'))
    throw Error('缺少 dist/index.html，请先运行 npm run build 或传入开发页面 URL')
  // 由系统分配临时端口，支持多组测试同时运行。
  const local = { host: '127.0.0.1', port: 0, open: false }
  const server = target
    ? null
    : dev
      ? await createServer({ server: local })
      : await preview({ preview: local })
  let browser
  const issues = []
  try {
    if (dev && server) await server.listen()
    const url = target ?? server.resolvedUrls.local[0]
    const origin = new URL(url).origin
    browser = await chromium.launch({ channel: 'chrome', headless: true })
    async function newPage(options) {
      const page = await browser.newPage(options)
      watchPage(page, origin, issues)
      return page
    }
    await run({ url, newPage })
    assert.deepEqual(issues, [])
  } catch (error) {
    // 页面启动失败时，保留导致超时的具体资源错误。
    if (issues.length) console.error(issues)
    throw error
  } finally {
    await Promise.all([browser?.close(), server?.close()])
  }
}
