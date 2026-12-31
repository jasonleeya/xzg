import { scenery } from '../config/scenery.ts'
import * as THREE from 'three'
import { showHints } from '../hints.ts'
import { panels } from './panels.ts'
import { drawLayer } from './layers.ts'
import { scatter, MAX_PEBBLES } from './catalog.ts'
import { heightAt, HALF_WIDTH, HALF_DEPTH } from './terrain.ts'
import {
  initialLayout,
  MAX_ITEMS,
  MAX_LIFE,
  parseLayout,
  serialize,
  species,
  totalLife,
} from './state.ts'

const $ = (id) => document.getElementById(id) as FlexibleElement
const selectAll = (query) => Array.from(document.querySelectorAll(query)) as FlexibleElement[]
const pressed = (query, key, value) =>
  selectAll(query).forEach((el) => el.setAttribute('aria-pressed', String(el.dataset[key] === value)))

// 把编辑器事件翻译成数据操作，场景更新、视角和重新烘焙由 main.js 负责。
export function createEditor({ history, canvas, camera, pickSurface, notify, onPage, onChange, icons }) {
  let page = null,
    brush = 'raise',
    asset = 'rock',
    stroke = null
  const pointer = new THREE.Vector2(),
    picker = new THREE.Raycaster()
  const ring = $('brushRing')
  const orbitPointers = new Set()
  let orbit = false
  let cursor = null
  const getBrush = () => ({
    tool: brush,
    depth: controls.brushDepth(),
    before: stroke?.before,
    radius: Number($('radius').value) / 50,
    strength: Number($('strength').value) / 100,
  })
  const isDrawing = () => page === 'sand' || page === 'decor'
  const touch = matchMedia('(pointer:coarse)')
  function showGuide() {
    if (!page) return
    if (page === 'life') return showHints(['＋ / －', '调整数量'], ['拖动', '旋转观察'])
    if (orbit)
      return showHints(['拖动', '旋转'], [touch.matches ? '双指' : '滚轮', '缩放'], ['编辑', '继续造景'])
    let action = page === 'sand' ? '拖动塑形' : '放置景物'
    if (page === 'decor' && asset === 'erase') action = '点击根部移除'
    if (page === 'decor' && asset === 'pebble')
      action = controls.pluck ? '点按或拖动捡石' : '点按或拖动撒石'
    if (page === 'sand' && brush === 'spread') action = '定厚铺设'
    if (page === 'sand' && brush === 'strip') action = '擦除当前层'
    if (touch.matches) showHints(action, ['旋转', '调整视角'])
    else showHints(['左键', action], ['右键', '旋转'], ['滚轮', '缩放'])
  }
  function hideCursor() {
    cursor = null
    ring.setAttribute('hidden', '')
    showGuide()
  }
  function setOrbit(active) {
    orbit = active
    document.body.classList.toggle('orbit', orbit)
    $('orbit').setAttribute('aria-pressed', String(orbit))
    $('paint').setAttribute('aria-pressed', String(!orbit))
    hideCursor()
  }
  $('orbit').onclick = () => setOrbit(true)
  $('paint').onclick = () => setOrbit(false)
  for (const id of ['sandOnly', 'contours']) $(id).onchange = () => onChange('preview')
  function refresh() {
    const state = history.state
    $('undo').disabled = !history.canUndo
    $('redo').disabled = !history.canRedo
    $('preset').checked = state.preset
    $('clearAdded').disabled = !state.items.length
    $('emptyLife').disabled = !totalLife(state)
    $('lifeCount').textContent = totalLife(state) + ' / ' + MAX_LIFE
    controls.refresh()
    for (const { id } of species) {
      $('count-' + id).textContent = state.life[id]
      $('plus-' + id).disabled = totalLife(state) >= MAX_LIFE
      $('minus-' + id).disabled = state.life[id] === 0
    }
  }
  function sync(reason = 'all') {
    refresh()
    onChange(reason)
    if (!history.save()) notify('无法写入浏览器，请导出造景文件保存')
  }
  function change(fn: (state: any) => void, reason?: string) {
    history.change(fn)
    sync(reason)
  }
  function jump(action) {
    if (stroke) return
    if (history[action]()) sync()
  }
  function setPage(next) {
    if (stroke) endStroke()
    page = next
    $('studio').hidden = !page
    setOrbit(false)
    document.body.classList.toggle('editing', !!page)
    document.body.classList.toggle('sculpt', isDrawing())
    pressed('[data-page]', 'page', page)
    for (const group of selectAll('[data-tools]')) group.hidden = group.dataset.tools !== page
    document.querySelector('.studio-body').scrollTop = 0
    refresh()
    onPage(page)
  }
  $('edit').onclick = () => setPage('sand')
  $('finish').onclick = () => setPage(null)
  for (const btn of selectAll('[data-page]')) btn.onclick = () => setPage(btn.dataset.page)
  function chooseBrush(name) {
    brush = name
    pressed('[data-brush]', 'brush', brush)
    setOrbit(false)
  }
  const controls = panels({ history, change, notify, chooseBrush, setOrbit })
  for (const btn of selectAll('[data-brush]')) btn.onclick = () => chooseBrush(btn.dataset.brush)
  // 每类记住上一次的选择，切换类别时笔刷与高亮同时更新。
  const selected = { hard: 'rock', plants: 'grass' }
  function chooseAsset(kind) {
    asset = kind
    controls.asset(asset)
    pressed('[data-asset]', 'asset', asset)
    setOrbit(false)
  }
  for (const btn of selectAll('[data-category]')) {
    btn.onclick = () => {
      const key = btn.dataset.category
      pressed('[data-category]', 'category', key)
      for (const group of selectAll('[data-group]')) group.hidden = group.dataset.group !== key
      chooseAsset(selected[key])
    }
  }
  for (const btn of selectAll('[data-asset]')) {
    btn.onclick = () => {
      const group = btn.closest('[data-group]') as FlexibleElement | null
      if (group) selected[group.dataset.group] = btn.dataset.asset
      chooseAsset(btn.dataset.asset)
    }
  }
  $('preset').onchange = () => change((s) => (s.preset = $('preset').checked), 'terrain')
  $('clearAdded').onclick = () => change((s) => (s.items = []), 'terrain')
  $('restoreLayout').onclick = () => change((s) => Object.assign(s, initialLayout()))
  $('undo').onclick = () => jump('undo')
  $('redo').onclick = () => jump('redo')
  $('emptyLife').onclick = () =>
    change((s) => {
      for (const { id } of species) s.life[id] = 0
    }, 'life')
  for (const { id, name, color } of species) {
    const row = document.createElement('div')
    row.className = 'animal'
    row.innerHTML = `<span class="name"><span style="color:${color}">${icons[id === 'shrimp' ? 'shrimp' : 'fish']}</span>${name}</span>
     <div class="counter">
       <button id="minus-${id}" aria-label="减少${name}">${icons.minus}</button>
       <output id="count-${id}" aria-label="${name}数量"></output>
       <button id="plus-${id}" aria-label="添加${name}">${icons.plus}</button>
     </div>`
    $('species').append(row)
    $('plus-' + id).onclick = () => change((s) => s.life[id]++, 'life')
    $('minus-' + id).onclick = () => change((s) => s.life[id]--, 'life')
  }
  $('export').onclick = () => {
    const blob = new Blob([serialize(history.state)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = '心之缸造景.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1500)
  }
  $('load').onclick = () => $('import').click()
  $('import').onchange = async (e) => {
    const input = e.target as HTMLInputElement
    const file = input.files![0]
    if (!file) return
    input.value = ''
    try {
      if (file.size > 2 * 1024 * 1024) throw Error()
      const state = parseLayout(await file.text())
      change((s) => Object.assign(s, state))
      notify('已导入造景，可撤销')
    } catch {
      notify('造景文件无效，原有布局已保留')
    }
  }

  // 笔刷的半径在底砂的 XZ 平面上定义。把圆周逐点贴到地形再投影，
  // 在低角度、坡面或转动镜头时仍能看出笔刷覆盖范围。
  const sample = new THREE.Vector3()
  function showBrush(point) {
    const rect = canvas.getBoundingClientRect()
    const radius =
      page === 'sand'
        ? getBrush().radius
        : asset === 'pebble'
          ? controls.pluck
            ? 0.078
            : (0.035 * Number($('size').value)) / 100
          : asset === 'erase'
            ? 0.235
            : (0.17 * Number($('size').value)) / 100
    function project(x, z) {
      x = THREE.MathUtils.clamp(x, -HALF_WIDTH, HALF_WIDTH)
      z = THREE.MathUtils.clamp(z, -HALF_DEPTH, HALF_DEPTH)
      const y = heightAt(history.state.heights, x, z)
      sample.set(x, y, z).project(camera)
      sample.x = rect.left + ((1 + sample.x) * rect.width) / 2
      sample.y = rect.top + ((1 - sample.y) * rect.height) / 2
      return y
    }
    const height = project(point.x, point.z)
    const center = ring.querySelector('circle')
    center.setAttribute('cx', String(sample.x))
    center.setAttribute('cy', String(sample.y))
    const outline = []
    for (let i = 0; i < 64; i++) {
      const angle = (2 * Math.PI * i) / 64
      project(point.x + radius * Math.cos(angle), point.z + radius * Math.sin(angle))
      outline.push(sample.x.toFixed(1) + ',' + sample.y.toFixed(1))
    }
    ring.querySelector('path').setAttribute('d', 'M' + outline.join('L') + 'Z')
    ring.classList.toggle(
      'cut',
      page === 'sand'
        ? brush === 'lower' || brush === 'strip'
        : asset === 'erase' || (asset === 'pebble' && controls.pluck),
    )
    ring.removeAttribute('hidden')
    const action =
      page === 'sand'
        ? controls.profile(point.x, point.z) || '按住拖动塑形'
        : asset === 'pebble'
          ? controls.pluck
            ? '捡起石子'
            : '逐粒撒放'
          : asset === 'erase'
            ? '点击移除'
            : '点击放置'
    showHints('砂厚 ' + ((height - 0.07) * 25).toFixed(1) + ' cm', [
      touch.matches ? '单指' : '左键',
      action,
    ])
  }
  function hit(event) {
    const rect = canvas.getBoundingClientRect()
    pointer.set(
      (2 * (event.clientX - rect.left)) / rect.width - 1,
      1 - (2 * (event.clientY - rect.top)) / rect.height,
    )
    picker.setFromCamera(pointer, camera)
    // 在同一笔里固定参考平面。低角度连续堆砂时，新升起的砂峰不会把笔尖拉向镜头。
    if (stroke) {
      const p = picker.ray.intersectPlane(stroke.plane, new THREE.Vector3())
      if (!p || Math.abs(p.x) > HALF_WIDTH || Math.abs(p.z) > HALF_DEPTH) return null
      return p
    }
    const hit = picker.intersectObject(pickSurface, false)[0]
    return hit && hit.face.normal.dot(picker.ray.direction) < 0 ? hit.point : null
  }
  function refreshCursor() {
    if (!cursor || !isDrawing() || orbit || orbitPointers.size) return
    const point = hit(cursor)
    if (point) showBrush(point)
    else {
      ring.setAttribute('hidden', '')
      showGuide()
    }
  }
  function place({ x, z }) {
    const items = history.state.items
    if (asset === 'erase') {
      const near = items
        .map((item, index) => ({ distance: Math.hypot(item.x - x, item.z - z), index }))
        .sort((a, b) => a.distance - b.distance)[0]
      if (!near || near.distance > 0.235) {
        notify('这里没有自放景物')
        return
      }
      change((s) => s.items.splice(near.index, 1), 'terrain')
      return
    }
    if (items.length >= MAX_ITEMS) {
      notify('已达到 ' + MAX_ITEMS + ' 个景物上限')
      return
    }
    const size = Number($('size').value) / 100
    const details = controls.details()
    // 卧枝和拱桥主干偏向一边。贴近玻璃放置时将根部向内让开。
    if (asset === 'wood') {
      const yaw = (details.angle * Math.PI) / 180
      const length = scenery.wood[details.variant].clearance * size
      const dx = Math.cos(yaw) * length,
        dz = Math.sin(yaw) * length
      const pad = 0.2 * size
      x = THREE.MathUtils.clamp(x, -1.79 + pad - Math.min(0, dx), 1.79 - pad - Math.max(0, dx))
      z = THREE.MathUtils.clamp(z, -0.77 + pad - Math.min(0, dz), 0.77 - pad - Math.max(0, dz))
    }
    const margin = (asset === 'rock' ? 0.28 : 0.1) * size
    x = THREE.MathUtils.clamp(x, -1.79 + margin, 1.79 - margin)
    z = THREE.MathUtils.clamp(z, -0.77 + margin, 0.77 - margin)
    change(
      (s) =>
        s.items.push({
          x,
          z,
          size,
          kind: asset,
          ...details,
          seed: Math.floor(Math.random() * 10000000),
        }),
      'terrain',
    )
  }
  function draw(point) {
    if (point) {
      if (page === 'decor') {
        const list = history.state.pebbles
        const count = list.length
        stroke.prev = scatter(list, stroke.prev, point, {
          size: Number($('size').value) / 100,
          variant: controls.details().variant,
          density: Number($('density').value),
          erase: controls.pluck,
        })
        if (!controls.pluck && count === MAX_PEBBLES && !stroke.limit) {
          stroke.limit = true
          notify('小石子已达上限')
        }
        if (count !== list.length) onChange('pebbles')
        return
      }
      stroke.clipped = drawLayer(history.state, stroke.prev, point, getBrush()) || stroke.clipped
      onChange('drag')
    }
    stroke.prev = point
  }
  function endStroke() {
    if (!stroke) return
    if (stroke.clipped) notify('已达到底床厚度限制')
    stroke = null
    history.commit()
    sync('terrain')
  }
  // 一个指针只执行一种动作。旋转手势交给 main.js，直到该指针抬起。
  canvas.addEventListener('contextmenu', (e) => {
    if (isDrawing()) e.preventDefault()
  })
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (!isDrawing()) return
      if (!stroke && (orbit || event.button === 2 || event.altKey || orbitPointers.size)) {
        if (event.button === 0 || event.button === 2) orbitPointers.add(event.pointerId)
        hideCursor()
        return
      }
      event.stopImmediatePropagation()
      if (event.button !== 0 || stroke) return
      cursor = event
      const point = hit(event)
      if (!point) return
      if (page === 'decor' && asset !== 'pebble') {
        place(point)
        return
      }
      history.begin()
      canvas.setPointerCapture(event.pointerId)
      stroke = {
        id: event.pointerId,
        prev: null,
        plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -point.y),
      }
      if (page === 'sand' && ['spread', 'strip'].includes(brush)) {
        stroke.before = history.state.layers[history.state.active].depth.slice()
      }
      draw(point)
      showBrush(point)
    },
    true,
  )
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (!isDrawing() || orbit || orbitPointers.size) return
      if (stroke && stroke.id !== event.pointerId) return
      cursor = event
      if (!stroke) return refreshCursor()
      const point = hit(event)
      draw(point)
      if (point) showBrush(point)
      else ring.setAttribute('hidden', '')
    },
    true,
  )
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(
      event,
      (e) => {
        if (orbitPointers.delete(e.pointerId) || !isDrawing()) return
        if (e.pointerId === stroke?.id) endStroke()
        if (e.pointerType !== 'mouse') hideCursor()
      },
      true,
    )
  }
  canvas.addEventListener('pointerleave', hideCursor)
  document.addEventListener('keydown', (e) => {
    if (e.repeat || e.altKey) return
    if (page && (e.metaKey || e.ctrlKey) && ['KeyZ', 'KeyY'].includes(e.code)) {
      e.preventDefault()
      jump(e.code === 'KeyY' || e.shiftKey ? 'redo' : 'undo')
      return
    }
    if (e.ctrlKey || e.metaKey) return
    if (e.code === 'KeyE' || (page && e.key === 'Escape')) setPage(page ? null : 'sand')
  })
  return {
    refreshCursor,
    get sandOnly() {
      return page === 'sand' && $('sandOnly').checked
    },
    get contours() {
      return page === 'sand' && $('contours').checked
    },
    get painting() {
      return !!stroke
    },
    get active() {
      return !!page
    },
    get sculpt() {
      return isDrawing()
    },
  }
}
