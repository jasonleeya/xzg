import { readFile } from 'node:fs/promises'

const id = 'virtual:aquarium-icons'
const dynamic = ['play', 'pause', 'corners-in', 'corners-out', 'shrimp', 'fish', 'plus', 'minus']

async function loadIcons(names) {
  const entries = await Promise.all(
    Array.from(names, async (name) => {
      const url = import.meta.resolve('@phosphor-icons/core/regular/' + name + '.svg')
      const svg = (await readFile(new URL(url), 'utf8'))
        .replaceAll('width="256"', 'width="24"')
        .replaceAll('height="256"', 'height="24"')
        .replace('<svg ', '<svg aria-hidden="true" fill="currentColor" ')
      return [name, svg]
    }),
  )
  return Object.fromEntries(entries)
}

// 保留 HTML 内的 @图标名@ 写法。动态按钮只需导入运行时会切换的图标。
export function aquariumIcons() {
  return {
    name: 'aquarium-icons',
    async transformIndexHtml(html) {
      const tokens = /@([a-z-]+)@/g
      const icons = await loadIcons(new Set(Array.from(html.matchAll(tokens), (match) => match[1])))
      return html.replace(tokens, (_, key) => icons[key])
    },
    resolveId(source) {
      if (source === id) return '\0' + id
    },
    async load(source) {
      if (source === '\0' + id) return 'export default ' + JSON.stringify(await loadIcons(dynamic))
    },
  }
}
