import './panel.css'
import { species } from '../editor/state.js'
import { MIN_BITE_INTERVAL } from '../feeding.js'

const parameters = [
  ['portion', '每次投喂', 1, 12, '粒'],
  ['sinkSpeed', '鱼粮下沉速度', 0, 200, '%'],
  ['smallGain', '小鱼每粒增加饱食度', 1, 100, '%'],
  ['largeGain', '大鱼每粒增加饱食度', 1, 100, '%'],
  ['decay', '每分钟降低饱食度', 0, 100, '%'],
  ['digest', '吞咽基准时间', MIN_BITE_INTERVAL, 60, '秒'],
]
const fishKey = (f) => f.id + '-' + f.ordinal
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
  panel.setAttribute('aria-label', '投喂调试')
  panel.innerHTML = `
    <div class="line">
      <strong>投喂调试</strong>
      <button id="debugClose" aria-label="关闭调试面板" title="关闭（Esc）">×</button>
    </div>
    <div class="scope">
      <select id="debugSpecies" aria-label="选择品种"></select>
      <select id="debugFish" aria-label="选择单条鱼"></select>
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
      <div class="actions">
        <button id="debugEmpty" title="同时清除所选鱼的吞咽冷却">清空饱食度</button>
        <button id="debugFull">立即喂饱</button>
        <button id="debugCooldown" title="两次吞食至少间隔 1 秒">清除吞咽冷却</button>
      </div>
    </fieldset>
    <div class="line settings-heading">
      <strong>全缸参数</strong>
      <button id="debugReset">还原默认参数</button>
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
      <span>仅本次运行生效</span>
      <button id="debugClearFood">清空鱼粮</button>
    </div>`
  document.body.append(panel)
  trigger.setAttribute('aria-controls', panel.id)
  trigger.setAttribute('aria-expanded', 'false')
  const find = (selector) => panel.querySelector(selector)
  const type = find('#debugSpecies')
  const individual = find('#debugFish')
  const slider = find('#debugSatietyRange')
  const number = find('#debugSatiety')
  let roster = null
  let timer

  const ofType = () => debug.fish().filter((f) => !type.value || f.id === type.value)
  const selected = () => ofType().filter((f) => !individual.value || fishKey(f) === individual.value)

  // 只在鱼群组成或筛选条件变化时重建列表，避免实时刷新打断下拉选择。
  function fillIndividuals(value = '') {
    const group = ofType()
    individual.replaceChildren(new Option(group.length ? `全部 ${group.length} 条` : '暂无鱼只', ''))
    for (const f of group) individual.add(new Option(`${names.get(f.id)} #${f.ordinal + 1}`, fishKey(f)))
    individual.disabled = !group.length
    if (group.some((f) => fishKey(f) === value)) individual.value = value
  }
  function refresh() {
    const group = debug.fish()
    const signature = group.map(fishKey).join(',')
    if (roster !== signature) {
      roster = signature
      const previous = type.value
      type.replaceChildren(new Option('全部品种', ''))
      for (const { name, id } of species) {
        if (group.some((f) => f.id === id)) type.add(new Option(name, id))
      }
      if (group.some((f) => f.id === previous)) type.value = previous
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
  }
  type.onchange = () => {
    fillIndividuals()
    refresh()
  }
  individual.onchange = refresh

  function setSatiety(value) {
    const targets = selected()
    debug.setSatiety(targets, value)
    if (!value) debug.clearCooldown(targets)
    refresh()
  }
  bindNumber(number, () => slider.value, setSatiety)
  slider.oninput = () => setSatiety(slider.valueAsNumber)
  find('#debugEmpty').onclick = () => setSatiety(0)
  find('#debugFull').onclick = () => setSatiety(100)
  find('#debugCooldown').onclick = () => {
    debug.clearCooldown(selected())
    refresh()
  }

  const fields = panel.querySelectorAll('input[name]')
  for (const input of fields) {
    bindNumber(
      input,
      () => debug.settings[input.name],
      (value) => {
        debug.settings[input.name] = value
      },
    )
  }
  function readSettings() {
    for (const input of fields) input.value = debug.settings[input.name]
  }
  find('#debugReset').onclick = () => {
    debug.resetSettings()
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
    clearInterval(timer)
    window.removeEventListener('keydown', escape, true)
    if (panel.contains(document.activeElement)) trigger.focus({ preventScroll: true })
    panel.hidden = true
    trigger.setAttribute('aria-expanded', 'false')
  }
  function toggle() {
    if (!panel.hidden) return close()
    readSettings()
    refresh()
    panel.hidden = false
    trigger.setAttribute('aria-expanded', 'true')
    timer = setInterval(refresh, 200)
    window.addEventListener('keydown', escape, true)
  }
  return { toggle, close }
}
