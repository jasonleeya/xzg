// 键帽和鼠标示意共用一条提示栏。只有内容改变时才更新 DOM，避免移动鼠标时重复排版。
const touch = matchMedia('(pointer: coarse)')
const guide = document.getElementById('guide')
const mouse = { 左键: 'left', 右键: 'right', 滚轮: 'wheel' }
let previous = ''

export function showHints(...items) {
  const key = items.join('|')
  if (key === previous) return
  previous = key
  guide.hidden = false
  guide.replaceChildren()
  for (const item of items) {
    const hint = document.createElement('span')
    if (Array.isArray(item)) {
      const [control, action] = item
      const cap = document.createElement('kbd')
      if (mouse[control]) cap.dataset.mouse = mouse[control]
      cap.textContent = control
      hint.append(cap, action)
    } else {
      hint.className = 'context'
      hint.textContent = item
    }
    guide.append(hint)
  }
}

export function observationHints() {
  if (document.body.classList.contains('editing')) return
  if (touch.matches) showHints(['拖动', '旋转'], ['双指', '缩放'], ['双击', '全景'])
  else showHints(['左键', '拖动旋转'], ['滚轮', '缩放'], ['E', '造景'], ['G', '投喂'])
}

export function feedingHints(food, lowView = false) {
  if (touch.matches) {
    showHints(lowView ? '切换俯视' : '轻点缸口撒粮，长按连续投喂', ['收起', '退出投喂'])
    return
  }
  const where = lowView ? ['4', '俯视缸口'] : food || '移至缸口'
  showHints(where, ['左键', '点按撒粮，长按连续投喂'], ['右键', '收起并回正'])
}
