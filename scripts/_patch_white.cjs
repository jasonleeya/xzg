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

// —— style.css：白玻璃主题变量与全局控件 ——
patch('src/styles/style.css', [
  [
    ':root {\n  --ink: #f6fbf9;\n  --panel: rgba(16, 31, 30, 0.55);\n  --accent: #bff3d7;',
    ':root {\n  /* 白玻璃：浅底深字，强调色用深绿保证对比 */\n  --ink: #16352c;\n  --panel: rgba(241, 249, 245, 0.52);\n  --accent: #22684d;',
  ],
  ['    --panel: rgba(10, 22, 23, 0.62);', '    --panel: rgba(236, 246, 241, 0.4);'],
  ['button:hover {\n  background: #effff527;\n}', 'button:hover {\n  background: #16352c12;\n}'],
  [
    'nav button:hover,\n#show:hover {\n  background: #263736;\n}',
    'nav button:hover,\n#show:hover {\n  background: #ffffff66;\n}',
  ],
  [
    "nav button[aria-expanded='true'] {\n  background: var(--ink);\n  color: #16302b;\n}",
    "nav button[aria-expanded='true'] {\n  background: var(--ink);\n  color: #f2fbf7;\n}",
  ],
  [
    '#feed {\n  height: 54px;\n  background: var(--accent);\n  color: #143b2b;',
    '#feed {\n  height: 54px;\n  background: var(--accent);\n  color: #eafff2;',
  ],
  ['#feed:hover {\n  background: #e0ffec;\n}', '#feed:hover {\n  background: #3a8f6b;\n}'],
  [
    "#feed[aria-pressed='true'] {\n  background: #163b32;\n  color: var(--accent);\n  border-color: #a2e8c4;\n}",
    "#feed[aria-pressed='true'] {\n  background: #163b32;\n  color: #cfeee0;\n  border-color: #a2e8c4;\n}",
  ],
  ['aside p {\n  color: #bfd2cb;', 'aside p {\n  color: #52685e;'],
  [
    'aside button {\n  padding: 6px 10px;\n  font-size: 13px;\n  background: #ffffff12;\n}',
    'aside button {\n  padding: 6px 10px;\n  font-size: 13px;\n  background: #16352c12;\n}',
  ],
  [
    "input[role='switch'] {\n  appearance: none;\n  width: 38px;\n  height: 22px;\n  border-radius: 20px;\n  margin: 0;\n  background: #50625d;\n  padding: 3px;\n}",
    "input[role='switch'] {\n  appearance: none;\n  width: 38px;\n  height: 22px;\n  border-radius: 20px;\n  margin: 0;\n  background: #a9bfb6;\n  padding: 3px;\n}",
  ],
  [
    'input:checked:before {\n  transform: translateX(16px);\n  background: #18372f;\n}',
    'input:checked:before {\n  transform: translateX(16px);\n  background: #ffffff;\n}',
  ],
])

// —— editor.css：工作台白玻璃 + 深色文字，白色分隔线反转 ——
patch('src/styles/editor.css', [
  ['#edit:hover {\n  background: #284037;\n}', '#edit:hover {\n  background: #ffffff70;\n}'],
  [
    '  background: rgba(15, 27, 26, 0.72);\n  backdrop-filter: blur(20px) saturate(1.2);\n  color: #f3f8f4;',
    '  background: rgba(241, 249, 245, 0.55);\n  backdrop-filter: blur(20px) saturate(1.2);\n  color: var(--ink);',
  ],
  [
    '.sculpt .gestures button[aria-pressed=true] {\n    color: #153125;',
    '.sculpt .gestures button[aria-pressed=true] {\n    color: #eafff2;',
  ],
  [
    '  h2 {\n    font-size: 13px;\n    margin: 20px 0 12px;\n    color: #c9d9d2;\n  }',
    '  h2 {\n    font-size: 13px;\n    margin: 20px 0 12px;\n    color: #4e6359;\n  }',
  ],
  [
    '.history button,\n.counter button {\n  width: 32px;\n  height: 32px;\n  border-radius: 50%;\n  border: 1px solid #ffffff30;\n}',
    '.history button,\n.counter button {\n  width: 32px;\n  height: 32px;\n  border-radius: 50%;\n  border: 1px solid #16352c2b;\n}',
  ],
  ['  background: #0c1716;\n  border-radius: 26px;', '  background: #16352c14;\n  border-radius: 26px;'],
  [
    "#studio [aria-pressed='true'] {\n  background: #c1f4d8;\n  color: #153125;\n  font-weight: 600;\n}",
    "#studio [aria-pressed='true'] {\n  background: var(--accent);\n  color: #eafff2;\n  font-weight: 600;\n}",
  ],
  ['.choices button {\n  background: #23342f;', '.choices button {\n  background: #ffffff59;'],
  [
    '#studio .choices button:not([aria-pressed=true]):hover,\n#studio .row-action:not([aria-pressed=true]):hover {\n  background: #375448;\n}',
    '#studio .choices button:not([aria-pressed=true]):hover,\n#studio .row-action:not([aria-pressed=true]):hover {\n  background: #ffffff8c;\n}',
  ],
  ['  border: 1px solid #ffffff44;\n}', '  border: 1px solid #16352c2e;\n}'],
  [
    '#studio label {\n  margin: 19px 0 7px;\n  font-size: 13px;\n  color: #e0ede6;\n}',
    '#studio label {\n  margin: 19px 0 7px;\n  font-size: 13px;\n  color: var(--ink);\n}',
  ],
  [
    '  border: 1px solid #ffffff23;\n  margin-top: 18px;',
    '  border: 1px solid #16352c26;\n  margin-top: 18px;',
  ],
  [
    '.studio-bottom {\n  border-top: 1px solid #ffffff1e;',
    '.studio-bottom {\n  border-top: 1px solid #16352c1f;',
  ],
  [
    '.studio-bottom .line button {\n  font-size: 12px;\n  color: #d1e3d9;',
    '.studio-bottom .line button {\n  font-size: 12px;\n  color: #3c5349;',
  ],
  [
    '#finish {\n  width: 100%;\n  height: 43px;\n  margin-top: 11px;\n  background: var(--accent);\n  color: #133c2c;',
    '#finish {\n  width: 100%;\n  height: 43px;\n  margin-top: 11px;\n  background: var(--accent);\n  color: #eafff2;',
  ],
  ['#finish:hover {\n  background: #e3ffee;\n}', '#finish:hover {\n  background: #3a8f6b;\n}'],
  [
    '  border-bottom: 1px solid #ffffff12;\n  gap: 10px;\n}',
    '  border-bottom: 1px solid #16352c1a;\n  gap: 10px;\n}',
  ],
  [
    '.modes button,\n.layer-select button,\nselect {\n  background: #243832;\n  border-radius: 10px;\n  font: inherit;\n  font-size: 13px;\n  border: 1px solid #ffffff14;\n  color: #e6f4eb;',
    '.modes button,\n.layer-select button,\nselect {\n  background: #ffffff59;\n  border-radius: 10px;\n  font: inherit;\n  font-size: 13px;\n  border: 1px solid #16352c1f;\n  color: var(--ink);',
  ],
  [
    '.modes button:hover,\n.layer-select button:hover,\nselect:hover {\n  background: #365148;\n}',
    '.modes button:hover,\n.layer-select button:hover,\nselect:hover {\n  background: #ffffff8c;\n}',
  ],
  ['  border-left: 2px solid #62796e;', '  border-left: 2px solid #7d948a;'],
  ['  background: transparent;\n  color: #a8beb2;', '  background: transparent;\n  color: #52685e;'],
  [
    "#studio #profile button[aria-pressed='true'] {\n  color: var(--accent);\n  background: #bff3d70d;\n}",
    "#studio #profile button[aria-pressed='true'] {\n  color: var(--accent);\n  background: #22684d14;\n}",
  ],
  [
    '#studio #profile button:hover {\n  background: #ffffff10;\n}',
    '#studio #profile button:hover {\n  background: #ffffff70;\n}',
  ],
  ['.new-bed {\n  border-top: 1px solid #ffffff1c;', '.new-bed {\n  border-top: 1px solid #16352c1c;'],
  [
    '.new-bed p {\n  font-size: 12px;\n  color: #a9bfb4;',
    '.new-bed p {\n  font-size: 12px;\n  color: #52685e;',
  ],
  [
    '#studio .studio-body {\n  scrollbar-color: #536a60 transparent;\n}',
    '#studio .studio-body {\n  scrollbar-color: #9db3a9 transparent;\n}',
  ],
])

// —— hints.css：提示栏白玻璃 + 深色描边 ——
patch('src/styles/hints.css', [
  [
    '  background: rgba(12, 28, 26, 0.6);\n  border: 1px solid #ffffff25;',
    '  background: rgba(241, 249, 245, 0.52);\n  border: 1px solid #16352c26;',
  ],
  [
    '  border: 1px solid #e1fff77a;\n  border-bottom-width: 2px;\n  border-radius: 5px;\n  padding: 0 5px;\n  background: #ffffff14;',
    '  border: 1px solid #16352c40;\n  border-bottom-width: 2px;\n  border-radius: 5px;\n  padding: 0 5px;\n  background: #16352c10;',
  ],
  [
    '#guide .context {\n  color: var(--accent);\n  padding-right: 16px;\n  border-right: 1px solid #ffffff40;',
    '#guide .context {\n  color: var(--accent);\n  padding-right: 16px;\n  border-right: 1px solid #16352c33;',
  ],
])

// —— panel.css：调试面板（dev-only）同主题 ——
patch('src/styles/panel.css', [
  [
    '#debugPanel .debug-tabs button {\n  border: 1px solid #ffffff22;\n  border-radius: 9px;\n  background: #ffffff0d;\n}',
    '#debugPanel .debug-tabs button {\n  border: 1px solid #16352c26;\n  border-radius: 9px;\n  background: #ffffff59;\n}',
  ],
  [
    "#debugPanel .debug-tabs button[aria-selected='true'] {\n  background: var(--accent);\n  color: #123729;\n  font-weight: 600;\n}",
    "#debugPanel .debug-tabs button[aria-selected='true'] {\n  background: var(--accent);\n  color: #eafff2;\n  font-weight: 600;\n}",
  ],
  ['  color: #c0d7cd;\n}', '  color: #52685e;\n}'],
  [
    '  border-bottom: 1px solid #ffffff14;\n  padding-bottom: 5px;\n}',
    '  border-bottom: 1px solid #16352c1a;\n  padding-bottom: 5px;\n}',
  ],
  ['  color: #9fb8ad;\n}', '  color: #52685e;\n}'],
  [
    '  background: #091a1999;\n  border-radius: 12px;\n  text-align: center;\n  color: #bed1ca;',
    '  background: #ffffff59;\n  border-radius: 12px;\n  text-align: center;\n  color: #3c5349;',
  ],
  ['  color: #c0d7cd;\n}\n#debugPanel input[type=', '  color: #52685e;\n}\n#debugPanel input[type='],
  [
    '  border: 1px solid #ffffff20;\n  border-radius: 8px;\n  height: 30px;\n  width: 76px;\n  cursor: text;\n  background: #243832;',
    '  border: 1px solid #16352c26;\n  border-radius: 8px;\n  height: 30px;\n  width: 76px;\n  cursor: text;\n  background: #ffffff7a;',
  ],
  [
    '#debugPanel #debugEmpty {\n  background-color: var(--accent);\n  color: #123729;',
    '#debugPanel #debugEmpty {\n  background-color: var(--accent);\n  color: #eafff2;',
  ],
  [
    '#debugPanel #debugEmpty:enabled:hover {\n  background-color: #deffed;\n}',
    '#debugPanel #debugEmpty:enabled:hover {\n  background-color: #3a8f6b;\n}',
  ],
  [
    '  border-top: 1px solid #ffffff20;\n  padding-top: 10px;\n}',
    '  border-top: 1px solid #16352c20;\n  padding-top: 10px;\n}',
  ],
  [
    '  color: #bed1ca;\n}\n#debugPanel #debugClearFood {\n  color: #ffd6ad;\n}',
    '  color: #3c5349;\n}\n#debugPanel #debugClearFood {\n  color: #b06a3a;\n}',
  ],
  [
    '#debugPanel button:enabled:hover {\n  background: #ffffff25;\n}',
    '#debugPanel button:enabled:hover {\n  background: #ffffff70;\n}',
  ],
  ['  scrollbar-color: #51675f transparent;', '  scrollbar-color: #9db3a9 transparent;'],
])
console.log('white glass done')
