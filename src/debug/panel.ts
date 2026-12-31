import '../styles/panel.css'
import { species } from '../editor/state.ts'
import { installConfigPanel } from './configPanel.ts'
import { feed } from '../config/game.ts'
import { MIN_BITE_INTERVAL } from '../fish/feeding.ts'
import { createMemorySampler } from './memory.ts'
import { writeFishAttribute } from '../fish/fishAttributes.ts'

const parameters = [
  ['portion', '每次投喂', 1, feed.maxPellets, '粒'],
  ['sinkSpeed', '鱼粮下沉速度', 0, 200, '%'],
  ['smallGain', '小鱼每粒增加饱食度', 1, 100, '%'],
  ['largeGain', '大鱼每粒增加饱食度', 1, 100, '%'],
  ['decay', '鱼每分钟消耗饱食度', 0, 100, '%'],
  ['digest', '鱼的消化间隔', MIN_BITE_INTERVAL, 60, '秒'],
]
const speciesId = (f) => f.speciesId ?? f.id
const fishKey = (f) => speciesId(f) + '-' + f.ordinal
const names = new Map(species.map(({ id, name }) => [id, name]))

// 数字输入允许暂时留空，提交时恢复合法值。饱食度和参数只影响当前模拟。
function bindNumber(input, read, write) {
  const commit = () => {
    const value = input.valueAsNumber
    if (Number.isFinite(value)) {
      const bounded = Math.max(Number(input.min), Math.min(Number(input.max), value))
      write(input.step === '1' ? Math.round(bounded) : bounded)
    }
    input.value = read()
  }
  input.oninput = () => {
    if (input.value && input.validity.valid) write(input.valueAsNumber)
  }
  input.onchange = commit
  input.onkeydown = (event) => {
    if (event.key === 'Enter') input.blur()
  }
}

export function createDebugPanel(debug) {
  const trigger = document.getElementById('debug')
  const panel = document.createElement('aside')
  panel.id = 'debugPanel'
  panel.hidden = true
  panel.setAttribute('aria-label', '游戏调试')
  panel.innerHTML = `
    <div class="line">
      <strong>游戏调试</strong>
      <button id="debugClose" aria-label="关闭调试面板" title="关闭（Esc）">×</button>
    </div>
    <details id="overviewGroup" open>
      <summary>运行总览</summary>
    <section id="debugOverview" data-debug-section="overview" aria-label="运行总览">
      <div class="readings overview-readings">
        <div><span>FPS</span><b id="debugFps">—</b></div>
        <div><span>平均帧间隔</span><b id="debugFrameTime">—</b></div>
        <div><span>鱼只</span><b id="debugFishCount">—</b></div>
        <div><span>绘制调用</span><b id="debugDrawCalls">—</b></div>
        <div><span>三角面</span><b id="debugTriangles">—</b></div>
        <div><span>缸内鱼粮</span><b id="debugPellets">—</b></div>
      </div>
      <div class="debug-details">
        <div><span>JS 堆已用 / 上限</span><b id="debugHeap">浏览器未提供</b></div>
        <div><span>几何体 / 纹理数量</span><b id="debugResourceCounts">—</b></div>
        <div><span>画布 / 像素比</span><b id="debugViewport">—</b></div>
        <div><span>虾只</span><b id="debugShrimpCount">—</b></div>
        <div><span>模拟时间</span><b id="debugSimTime">—</b></div>
      </div>
      <p class="debug-note">每秒更新一次。JS 堆为估算值，不含显存。绘制调用和三角面统计最近一帧的所有渲染步骤。</p>
    </section>
    </details>
    <details id="configGroup">
      <summary>游戏配置</summary>
      <section id="debugConfig" aria-label="游戏配置">
        <div class="scope">
          <select id="configType" aria-label="配置分类"></select>
          <select id="configItem" aria-label="配置项目"></select>
        </div>
        <div class="line config-source">
          <code id="configPath"></code>
          <button id="configReset">还原此品种</button>
        </div>
        <p class="debug-note"></p>
        <div id="configRows"></div>
      </section>
    </details>
    <details id="feedingGroup">
      <summary>投喂</summary>
    <section id="debugFeeding" data-debug-section="feeding" aria-label="投喂调试">
      <div class="scope">
        <select id="debugSpecies" aria-label="选择品种"></select>
        <select id="debugFish" aria-label="选择个体"></select>
      </div>
      <div class="readings">
        <div><span id="debugSatietyLabel"></span><b id="debugAverage"></b></div>
        <div><span id="debugDigestLabel"></span><b id="debugDigest"></b></div>
        <div><span>已吃粒数</span><b id="debugBites"></b></div>
      </div>
      <fieldset>
        <div class="line">
          <label for="debugSatiety">设置饱食度</label>
          <input id="debugSatietyRange" aria-label="调整饱食度" type="range" min="0" max="100">
          <input id="debugSatiety" type="number" min="0" max="100" step="1">%
        </div>
        <div class="line" title="选择多个个体时显示平均值。直接调节惊吓值不会触发卷腹或冲刺。">
          <label for="debugFear">设置惊吓值</label>
          <input id="debugFearRange" aria-label="调整惊吓值" type="range" min="0" max="100">
          <input id="debugFear" type="number" min="0" max="100" step="1">点
        </div>
        <div class="line" title="胆量越高，受惊时增加的点数越少。多选时显示平均值，修改会统一所选个体的胆量。">
          <label for="debugBoldness">设置胆量</label>
          <input id="debugBoldnessRange" aria-label="调整胆量" type="range" min="0" max="100">
          <input id="debugBoldness" type="number" min="0" max="100" step="1">点
        </div>
        <div class="actions">
          <button id="debugEmpty" title="同时清除所选个体的吞咽冷却">清空饱食度</button>
          <button id="debugFull">立即喂饱</button>
          <button id="debugCooldown" title="保留当前吞咽动作所需时间">清除吞咽冷却</button>
        </div>
      </fieldset>
      <div class="line settings-heading">
        <strong>投喂默认值</strong>
        <button id="debugReset">还原投喂参数</button>
      </div>
      ${parameters
        .map(
          ([name, label, min, max, unit]) => `
        <label>
          ${label}
          <input type="number" name="${name}" min="${min}" max="${max}"
            step="${name === 'portion' ? 1 : 'any'}" aria-label="${label}">
          <span>${unit}</span>
        </label>`,
        )
        .join('')}
      <div class="line panel-bottom">
        <span>单独配置优先</span>
        <button id="debugClearFood">清空鱼粮</button>
      </div>
    </section>
    </details>`
  document.body.append(panel)
  trigger.setAttribute('aria-controls', panel.id)
  trigger.setAttribute('aria-expanded', 'false')
  const find = (selector) => panel.querySelector(selector) as FlexibleElement
  const type = find('#debugSpecies')
  const individual = find('#debugFish')
  const slider = find('#debugSatietyRange')
  const number = find('#debugSatiety')
  const attributes = [
    { key: 'fear', range: find('#debugFearRange'), input: find('#debugFear') },
    { key: 'boldness', range: find('#debugBoldnessRange'), input: find('#debugBoldness') },
  ]
  let roster = null
  let overviewTimer, feedingTimer
  const overview = panel.querySelector<HTMLDetailsElement>('#overviewGroup')
  const feeding = panel.querySelector<HTMLDetailsElement>('#feedingGroup')
  const renderConfig = installConfigPanel(panel.querySelector<HTMLElement>('#debugConfig'), debug.config)
  const memorySampler = createMemorySampler()

  const allLife = () => [...debug.fish(), ...debug.shrimps()]
  const ofType = () => allLife().filter((f) => !type.value || speciesId(f) === type.value)
  const selected = () => ofType().filter((f) => !individual.value || fishKey(f) === individual.value)

  // 只在鱼群组成或筛选条件变化时重建列表，避免实时刷新打断下拉选择。
  function fillIndividuals(value = '') {
    const group = ofType()
    individual.replaceChildren(new Option(group.length ? `全部 ${group.length} 个` : '暂无生物', ''))
    for (const f of group)
      individual.add(new Option(`${names.get(speciesId(f))} #${f.ordinal + 1}`, fishKey(f)))
    individual.disabled = !group.length
    if (group.some((f) => fishKey(f) === value)) individual.value = value
  }
  let lastTime, lastFrame
  function refreshOverview() {
    const now = performance.now()
    const frames = debug.frameCount()
    const elapsed = lastTime === undefined ? 0 : now - lastTime
    const count = frames - lastFrame
    find('#debugFps').textContent = elapsed > 0 ? ((count * 1000) / elapsed).toFixed(1) : '—'
    find('#debugFrameTime').textContent = count > 0 ? (elapsed / count).toFixed(2) + ' ms' : '—'
    lastTime = now
    lastFrame = frames

    const { info, domElement } = debug.renderer
    find('#debugFishCount').textContent = debug.fish().length
    find('#debugShrimpCount').textContent = debug.shrimps().length
    find('#debugDrawCalls').textContent = info.render.calls
    find('#debugTriangles').textContent = info.render.triangles.toLocaleString('zh-CN')
    find('#debugPellets').textContent = debug.pelletCount()
    const memory = memorySampler.sample()
    const heap = find('#debugHeap')
    if (memory.available) {
      heap.textContent = `${memory.used.toFixed(1)} / ${memory.limit.toFixed(0)} MiB`
      heap.title = Number.isFinite(memory.allocated)
        ? `已用 ${memory.used.toFixed(1)} MiB · 已分配 ${memory.allocated.toFixed(1)} MiB · 上限 ${memory.limit.toFixed(0)} MiB`
        : `已用 ${memory.used.toFixed(1)} MiB · 上限 ${memory.limit.toFixed(0)} MiB`
    } else {
      heap.textContent = '浏览器未提供'
      heap.title = '当前浏览器未提供 performance.memory'
    }
    find('#debugResourceCounts').textContent = `${info.memory.geometries} / ${info.memory.textures}`
    const ratio = debug.renderer.getPixelRatio().toFixed(2)
    find('#debugViewport').textContent = `${domElement.width} × ${domElement.height} · ${ratio}×`
    find('#debugSimTime').textContent =
      `${debug.time.value.toFixed(1)} 秒${debug.isPaused() ? ' · 已暂停' : ''}`
  }

  function refreshFeeding() {
    const group = allLife()
    const signature = group.map(fishKey).join(',')
    if (roster !== signature) {
      roster = signature
      const previous = type.value
      type.replaceChildren(new Option('全部品种', ''))
      for (const { name, id } of species) {
        if (group.some((f) => speciesId(f) === id)) type.add(new Option(name, id))
      }
      if (group.some((f) => speciesId(f) === previous)) type.value = previous
      fillIndividuals(individual.value)
    }
    const targets = selected()
    const count = targets.length
    const sum = (key) => targets.reduce((n, f) => n + (f[key] ?? 0), 0)
    const average = count ? sum('satiety') / count : 0
    const longest = Math.max(0, ...targets.map((f) => f.digest ?? 0))
    find('#debugSatietyLabel').textContent = count > 1 ? '平均饱食度' : '饱食度'
    find('#debugDigestLabel').textContent = count > 1 ? '最长吞咽冷却' : '吞咽冷却'
    find('#debugAverage').textContent = count ? average.toFixed(1) + '%' : '—'
    find('#debugDigest').textContent = count ? longest.toFixed(1) + ' 秒' : '—'
    find('#debugBites').textContent = count ? sum('bites') : '—'
    find('fieldset').disabled = !count
    slider.value = Math.round(average)
    if (document.activeElement !== number) number.value = slider.value
    for (const { key, range, input } of attributes) {
      range.value = count
        ? Math.round(targets.reduce((n, f) => n + (f.attributes?.[key] ?? 0), 0) / count)
        : 0
      if (document.activeElement !== input) input.value = range.value
    }
  }
  type.onchange = () => {
    fillIndividuals()
    refreshFeeding()
  }
  individual.onchange = refreshFeeding

  // 区块相互独立。折叠、隐藏或切到后台时停止对应采样。
  function refreshSummary() {
    clearInterval(overviewTimer)
    if (panel.hidden || document.hidden || !overview.open) return
    lastTime = undefined
    lastFrame = debug.frameCount()
    refreshOverview()
    overviewTimer = setInterval(refreshOverview, 1000)
  }
  function refreshFood() {
    clearInterval(feedingTimer)
    if (panel.hidden || document.hidden || !feeding.open) return
    refreshFeeding()
    feedingTimer = setInterval(refreshFeeding, 200)
  }
  function startRefresh() {
    refreshSummary()
    refreshFood()
  }
  overview.ontoggle = refreshSummary
  feeding.ontoggle = refreshFood

  function setSatiety(value) {
    const targets = selected()
    debug.setSatiety(targets, value)
    if (!value) debug.clearCooldown(targets)
    refreshFeeding()
  }
  bindNumber(number, () => slider.value, setSatiety)
  slider.oninput = () => setSatiety(slider.valueAsNumber)
  for (const { key, range, input } of attributes) {
    const update = (value: number) => {
      for (const animal of selected()) writeFishAttribute(animal, key, value)
      refreshFeeding()
    }
    bindNumber(input, () => range.value, update)
    range.oninput = () => update(range.valueAsNumber)
  }
  find('#debugEmpty').onclick = () => setSatiety(0)
  find('#debugFull').onclick = () => setSatiety(100)
  find('#debugCooldown').onclick = () => {
    debug.clearCooldown(selected())
    refreshFeeding()
  }

  const fields = panel.querySelectorAll('input[name]') as NodeListOf<FlexibleElement>
  for (const input of fields) {
    bindNumber(
      input,
      () => debug.settings[input.name],
      (value) => {
        debug.config.updateSettings({ [input.name]: value })
        renderConfig()
      },
    )
  }
  function readSettings() {
    for (const input of fields) input.value = debug.settings[input.name]
  }
  find('#debugReset').onclick = () => {
    debug.config.resetSettings()
    renderConfig()
    readSettings()
  }
  find('#debugClearFood').onclick = () => debug.clearFood()
  find('#debugClose').onclick = close
  panel.onkeydown = (event) => {
    if (event.key !== 'F2') event.stopPropagation()
  }
  panel.oncontextmenu = (event) => event.stopPropagation()
  function escape(event) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      close()
    }
  }
  function close() {
    if (panel.hidden) return
    clearInterval(overviewTimer)
    clearInterval(feedingTimer)
    document.removeEventListener('visibilitychange', startRefresh)
    window.removeEventListener('keydown', escape, true)
    if (panel.contains(document.activeElement)) trigger.focus({ preventScroll: true })
    panel.hidden = true
    trigger.setAttribute('aria-expanded', 'false')
  }
  function toggle() {
    if (!panel.hidden) return close()
    readSettings()
    panel.hidden = false
    trigger.setAttribute('aria-expanded', 'true')
    document.addEventListener('visibilitychange', startRefresh)
    startRefresh()
    window.addEventListener('keydown', escape, true)
  }
  return { toggle, close }
}
