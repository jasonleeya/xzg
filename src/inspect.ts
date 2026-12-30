import * as THREE from 'three'
import { speciesById } from './fish/fishSpecies.ts'
import type { Fish } from './fish/fish.ts'

// 悬停检视与生物列表。鼠标停在生物上时，左上角弹出个体信息卡；
// 右上角的「生物」按钮（L 键）打开当前缸内每只生物的列表，点击某只
// 后用投影标签高亮它，信息卡同步显示它的个体信息。再点一次取消。

type Target = { kind: 'fish'; fish: Fish } | { kind: 'shrimp'; mesh: THREE.Mesh; ordinal: number }

function targetKey(target: Target) {
  return target.kind === 'fish'
    ? 'fish:' + target.fish.id + ':' + target.fish.ordinal
    : 'shrimp:' + target.ordinal
}

function targetLabel(target: Target) {
  if (target.kind === 'fish') {
    const name = speciesById.get(target.fish.id)?.name ?? target.fish.id
    return { name, index: '#' + (target.fish.ordinal + 1) }
  }
  return { name: '樱花虾', index: '#' + (target.ordinal + 1) }
}

// 观察模式的个体状态文案。
function statusOf(fish: Fish) {
  if (fish.swallow > 0) return '吞咽'
  if (fish.meal) return '追食中'
  if (fish.full) return '饱食'
  return '巡航'
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
}

export function createInspect({
  canvas,
  camera,
  fishes,
  shrimps,
  blocked,
}: {
  canvas: HTMLCanvasElement
  camera: THREE.PerspectiveCamera
  fishes: () => Fish[]
  shrimps: () => THREE.Mesh[]
  blocked: () => boolean
}) {
  const $ = (id: string) => document.getElementById(id) as FlexibleElement
  const panel = $('lifePanel')
  const rowsBox = $('lifeRows')
  const card = $('infoCard')
  const navButton = $('life')

  const world = new THREE.Vector3()
  const view = new THREE.Vector3()
  const right = new THREE.Vector3()
  let pointer: { x: number; y: number } | null = null
  let cardKey = ''
  let panelOpen = false
  let selected: Target | null = null
  let tag: HTMLElement | null = null

  canvas.addEventListener('pointermove', (e) => {
    pointer = { x: e.clientX, y: e.clientY }
  })
  canvas.addEventListener('pointerleave', () => {
    pointer = null
  })

  // 世界坐标 → 画布像素。返回 null 表示点在相机背后。
  // 鱼对象与网格位置都是纯 x/y/z 结构，这里不要求 Vector3 实例。
  function toScreen(p: { x: number; y: number; z: number }) {
    view.set(p.x, p.y, p.z).applyMatrix4(camera.matrixWorldInverse)
    if (view.z > -0.01) return null
    world.set(p.x, p.y, p.z).project(camera)
    return {
      x: (world.x * 0.5 + 0.5) * canvas.clientWidth,
      y: (-world.y * 0.5 + 0.5) * canvas.clientHeight,
    }
  }

  function setCard(key: string, html: string) {
    if (cardKey !== key) {
      cardKey = key
      card.innerHTML = html
    }
    card.classList.add('on')
  }
  function hideCard() {
    cardKey = ''
    card.classList.remove('on')
  }

  function hoverPick(): Target | null {
    if (!pointer) return null
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    let best: Target | null = null
    let bestDistance = Infinity
    const consider = (
      target: Target,
      position: { x: number; y: number; z: number },
      halfLength: number,
    ) => {
      const center = toScreen(position)
      if (!center) return
      const edge = toScreen(world.copy(position).addScaledVector(right, halfLength))
      const radius = (edge ? Math.abs(edge.x - center.x) : 20) + 24
      const distance = Math.hypot(pointer!.x - center.x, pointer!.y - center.y)
      if (distance <= radius && distance < bestDistance) {
        best = target
        bestDistance = distance
      }
    }
    for (const fish of fishes()) {
      consider({ kind: 'fish', fish }, fish, fish.size / 2)
    }
    const shrimpList = shrimps()
    for (let i = 0; i < shrimpList.length; i++) {
      consider(
        { kind: 'shrimp', mesh: shrimpList[i], ordinal: i },
        shrimpList[i].position,
        shrimpList[i].scale.x / 2,
      )
    }
    return best
  }

  function individualHtml(target: Target) {
    const label = targetLabel(target)
    if (target.kind === 'fish') {
      const f = target.fish
      return {
        key: targetKey(target),
        head: `${escapeHtml(label.name)}<span>${label.index}</span>`,
        rows: [
          ['体长', (f.size * 25).toFixed(1) + ' cm'],
          ['饱食度', Math.round(f.satiety) + '%'],
          ['状态', statusOf(f)],
          ['已吃', f.bites + ' 粒'],
        ],
      }
    }
    return {
      key: targetKey(target),
      head: `${escapeHtml(label.name)}<span>${label.index}</span>`,
      rows: [
        ['体长', (target.mesh.scale.x * 25).toFixed(1) + ' cm'],
        ['状态', '底栖觅食'],
      ],
    }
  }

  function renderCard(target: Target | null) {
    if (!target) {
      hideCard()
      return
    }
    const content = individualHtml(target)
    setCard(
      content.key,
      `<div class="line"><strong>${content.head}</strong></div>${content.rows
        .map(([k, v]) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`)
        .join('')}`,
    )
  }

  // 个体的稳定标识，同时用于列表 key 与选中比对。
  function findTarget(key: string): Target | null {
    for (const fish of fishes()) {
      if (targetKey({ kind: 'fish', fish }) === key) return { kind: 'fish', fish }
    }
    const shrimpList = shrimps()
    for (let i = 0; i < shrimpList.length; i++) {
      if (targetKey({ kind: 'shrimp', mesh: shrimpList[i], ordinal: i }) === key)
        return { kind: 'shrimp', mesh: shrimpList[i], ordinal: i }
    }
    return null
  }

  function updateRows() {
    if (!panelOpen) return
    const individuals: { key: string; name: string; index: string }[] = []
    for (const fish of fishes()) {
      const label = targetLabel({ kind: 'fish', fish })
      individuals.push({ key: targetKey({ kind: 'fish', fish }), ...label })
    }
    const shrimpList = shrimps()
    for (let i = 0; i < shrimpList.length; i++) {
      const label = targetLabel({ kind: 'shrimp', mesh: shrimpList[i], ordinal: i })
      individuals.push({ key: targetKey({ kind: 'shrimp', mesh: shrimpList[i], ordinal: i }), ...label })
    }
    const signature =
      individuals.length +
      ':' +
      individuals.map((row) => row.key).join(',') +
      ':' +
      (selected ? targetKey(selected) : '')
    if (rowsBox.dataset.signature === signature) return
    rowsBox.dataset.signature = signature
    rowsBox.innerHTML = individuals
      .map(
        (row) =>
          `<button data-key="${row.key}" aria-pressed="${selected && targetKey(selected) === row.key}"><span class="nm">${escapeHtml(
            row.name,
          )}</span><span class="idx">${row.index}</span></button>`,
      )
      .join('')
  }

  rowsBox.addEventListener('click', (e) => {
    const button = (e.target as HTMLElement).closest('button[data-key]')
    if (!button) return
    const key = (button as HTMLElement).dataset.key!
    if (selected && targetKey(selected) === key) selected = null
    else selected = findTarget(key)
    updateRows()
  })
  function closePanel() {
    panelOpen = false
    panel.hidden = true
    navButton.setAttribute('aria-pressed', 'false')
  }
  navButton.addEventListener('click', () => {
    panelOpen = !panelOpen
    panel.hidden = !panelOpen
    navButton.setAttribute('aria-pressed', String(panelOpen))
    if (panelOpen) rowsBox.dataset.signature = ''
  })
  $('lifeClose').addEventListener('click', closePanel)

  function update() {
    if (blocked() || document.body.classList.contains('clean')) {
      hideCard()
      selected = null
      if (tag) {
        tag.remove()
        tag = null
      }
      if (panelOpen) closePanel()
      return
    }
    // 选中个体被移除时自动取消。
    if (selected) {
      const key = targetKey(selected)
      if (!findTarget(key)) {
        selected = null
        updateRows()
      }
    }
    // 卡片优先级：悬停个体 > 选中个体 > 无
    const hoveredTarget = hoverPick()
    renderCard(hoveredTarget ?? selected)
    // 高亮标签：跟随选中的个体投影。
    if (selected) {
      const label = targetLabel(selected)
      if (!tag) {
        tag = document.createElement('div')
        tag.className = 'fishTag'
        document.body.append(tag)
      }
      const position = selected.kind === 'fish' ? selected.fish : selected.mesh.position
      const at = toScreen(position)
      if (at) {
        tag.style.opacity = '1'
        tag.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -140%)`
      } else tag.style.opacity = '0'
      if (tag.textContent !== label.name + ' ' + label.index) {
        tag.textContent = label.name + ' ' + label.index
      }
    } else if (tag) {
      tag.remove()
      tag = null
    }
    updateRows()
  }

  return { update }
}
