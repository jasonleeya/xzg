const fs = require('fs')
function patch(file, pairs) {
  let s = fs.readFileSync(file, 'utf8')
  for (const [from, to] of pairs) {
    if (!s.includes(from)) {
      console.error('MISS: ' + file + ' :: ' + JSON.stringify(from.slice(0, 70)))
      process.exitCode = 1
      continue
    }
    s = s.split(from).join(to)
  }
  fs.writeFileSync(file, s)
}

// index.html：dock 按钮移除，右上角导航加图标按钮
patch('index.html', [
  [
    '        <button id="life" title="生物列表（L）" aria-pressed="false">@fish@<span>生物</span></button>\n',
    '',
  ],
  [
    '        <button id="fullscreen" title="全屏（F）" aria-label="全屏">@corners-out@</button>\n      </nav>',
    '        <button id="fullscreen" title="全屏（F）" aria-label="全屏">@corners-out@</button>\n        <button id="life" title="生物列表（L）" aria-label="生物列表" aria-pressed="false">@fish@</button>\n      </nav>',
  ],
])

// main.ts：去掉 rows 依赖与 species 导入
patch('src/main.ts', [
  [
    `  const inspect = createInspect({
    canvas: canvas as HTMLCanvasElement,
    camera,
    fishes: () => fish.all(),
    shrimps: () => fish.shrimps(),
    rows: () => species.map(({ id, name }) => ({ id, name, count: history.state.life[id] ?? 0 })),
    blocked: () => editor.sculpt || feeder.active,
  })`,
    `  const inspect = createInspect({
    canvas: canvas as HTMLCanvasElement,
    camera,
    fishes: () => fish.all(),
    shrimps: () => fish.shrimps(),
    blocked: () => editor.sculpt || feeder.active,
  })`,
  ],
  ["import { species } from './editor/state.ts'\n", ''],
])

// style.css：玻璃更透 + pressed 文字修复 + 面板右上锚定
patch('src/styles/style.css', [
  ['  --panel: rgba(241, 249, 245, 0.52);', '  --panel: rgba(238, 248, 243, 0.4);'],
  ['    --panel: rgba(236, 246, 241, 0.4);', '    --panel: rgba(236, 246, 241, 0.32);'],
  ['  backdrop-filter: blur(18px) saturate(1.3);', '  backdrop-filter: blur(22px) saturate(1.4);'],
  [
    `.views button[aria-pressed='true'] {
  background: var(--ink);
  color: #19322e;
  font-weight: 600;
}`,
    `.views button[aria-pressed='true'] {
  background: var(--accent);
  color: #eafff2;
  font-weight: 600;
}`,
  ],
  [
    `nav button[aria-expanded='true'] {
  background: var(--ink);
  color: #f2fbf7;
}`,
    `nav button[aria-expanded='true'],
nav button[aria-pressed='true'] {
  background: var(--ink);
  color: #f2fbf7;
}`,
  ],
  [
    `#lifePanel {
  position: fixed;
  left: 50%;
  top: auto;
  bottom: calc(max(30px, env(safe-area-inset-bottom)) + 70px);
  transform: translateX(-50%);
  width: min(240px, 92vw);
  padding: 12px 14px;
  border-radius: 18px;
}`,
    `#lifePanel {
  position: fixed;
  right: var(--pad);
  top: calc(max(24px, env(safe-area-inset-top)) + 58px);
  width: min(250px, 92vw);
  max-height: calc(100dvh - 78px);
  overflow: auto;
  padding: 12px 14px;
  border-radius: 18px;
  scrollbar-width: thin;
  scrollbar-color: #9db3a9 transparent;
}`,
  ],
  [
    `  #infoCard {
    top: calc(max(15px, env(safe-area-inset-top)) + 48px);
    left: 12px;
  }
  #lifePanel {
    bottom: 64px;
  }`,
    `  #infoCard {
    top: calc(max(15px, env(safe-area-inset-top)) + 48px);
    left: 12px;
  }
  #lifePanel {
    top: calc(max(15px, env(safe-area-inset-top)) + 48px);
    right: 12px;
  }`,
  ],
])

// editor.css：工作台玻璃更透
patch('src/styles/editor.css', [
  [
    '  background: rgba(241, 249, 245, 0.55);\n  backdrop-filter: blur(20px) saturate(1.2);',
    '  background: rgba(238, 248, 243, 0.46);\n  backdrop-filter: blur(24px) saturate(1.3);',
  ],
])

// hints.css：提示栏玻璃更透
patch('src/styles/hints.css', [
  ['  background: rgba(241, 249, 245, 0.52);', '  background: rgba(238, 248, 243, 0.42);'],
])

// 测试：个体列表断言（第一行 = 锦鲤 #1，单标签）
patch('tests/browser.mjs', [
  [
    `  const tags = await p.locator('.fishTag').count()
  assert(tags >= 10, '霓虹灯鱼应全部出现高亮标签：' + tags)
  await p.waitForSelector('#infoCard.on')
  assert((await p.textContent('#infoCard')).includes('霓虹灯鱼'))`,
    `  const tags = await p.locator('.fishTag').count()
  assert.equal(tags, 1, '点击条目应只高亮那只生物')
  await p.waitForSelector('#infoCard.on')
  assert((await p.textContent('#infoCard')).includes('锦鲤'))`,
  ],
])
console.log('done')
