import { catalog, plants, MAX_PEBBLES } from './catalog.ts'
import {
  materials,
  activeLayer,
  selectLayer,
  addLayer,
  moveLayer,
  removeLayer,
  compose,
  sectionAt,
  MAX_LAYERS,
} from './layers.ts'
const $ = (id) => document.getElementById(id) as FlexibleElement
const toggle = (id, on) => $(id).setAttribute('aria-pressed', on)
function options(id, names) {
  $(id).replaceChildren(...names.map((name, i) => new Option(name, String(i))))
}
export function panels({ history, change, notify, chooseBrush, setOrbit }) {
  let stage = 2,
    erase = false
  let layerMode = false
  const variants = {}
  const depth = () => Number($('depth').value)
  options('newMaterial', materials)
  $('newMaterial').value = '3'
  const select = (index) => {
    selectLayer(history.state, index)
    refresh()
    history.save()
    setOrbit(false)
  }
  $('layer').onchange = () => select(Number($('layer').value))
  function refresh() {
    const { layers, active, pebbles } = history.state
    $('layerCount').textContent = layers.length + ' / ' + MAX_LAYERS
    $('layer').replaceChildren(
      ...layers
        .map(
          ({ material }, i) =>
            new Option(
              (i === 0 ? '底层' : i === layers.length - 1 ? '表层' : '第 ' + (i + 1) + ' 层') +
                ' · ' +
                materials[material],
              String(i),
            ),
        )
        .reverse(),
    )
    $('layer').value = String(active)
    $('layerUp').disabled = active === layers.length - 1
    $('layerDown').disabled = active === 0
    $('dropLayer').disabled = layers.length === 1
    $('profile').replaceChildren(
      ...layers
        .map(({ material, depth }, i) => {
          const btn = document.createElement('button')
          btn.setAttribute('aria-pressed', String(i === active))
          const title = document.createElement('span')
          const amount = document.createElement('span')
          title.textContent = i + 1 + '　' + materials[material]
          const low = Math.min(...depth) * 25,
            high = Math.max(...depth) * 25
          amount.textContent =
            high < 0.001
              ? '未铺设'
              : (high - low < 0.01 ? '' : low.toFixed(1) + ' – ') + high.toFixed(1) + ' cm'
          btn.append(title, amount)
          btn.onclick = () => select(i)
          return btn
        })
        .reverse(),
    )
    for (const id of ['localLayer', 'fullLayer', 'baseLayer'])
      $(id).disabled = layers.length >= MAX_LAYERS
    $('pebbleCount').textContent = pebbles.length + ' / ' + MAX_PEBBLES
    $('clearPebbles').disabled = !pebbles.length
    document.querySelectorAll('[data-sand]').forEach((element) => {
      const btn = element as FlexibleElement
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.sand) === history.state.substrate))
    })
  }
  function setMode(paving) {
    layerMode = paving
    toggle('shape', !paving)
    toggle('layers', paving)
    $('shapeTools').hidden = paving
    $('layerTools').hidden = !paving
    chooseBrush(paving ? 'spread' : 'raise')
  }
  $('shape').onclick = () => setMode(false)
  $('layers').onclick = () => setMode(true)
  function changed(clipped) {
    if (clipped) notify('已按总厚度范围限制铺设量')
  }
  for (const id of ['localLayer', 'fullLayer', 'baseLayer']) {
    $(id).onclick = () => {
      change(
        (s) =>
          changed(
            addLayer(
              s,
              Number($('newMaterial').value),
              id === 'localLayer' ? 0 : depth(),
              id === 'baseLayer',
            ),
          ),
        'terrain',
      )
      chooseBrush('spread')
    }
  }
  $('layerUp').onclick = () => change((s) => moveLayer(s, 1), 'terrain')
  $('layerDown').onclick = () => change((s) => moveLayer(s, -1), 'terrain')
  $('dropLayer').onclick = () => change(removeLayer, 'terrain')
  function fill(cm) {
    change((s) => {
      activeLayer(s).depth.fill(cm / 25)
      changed(compose(s))
    }, 'terrain')
  }
  $('fillLayer').onclick = () => fill(depth())
  $('flatten').onclick = () => fill(2.25)
  for (const btn of document.querySelectorAll('[data-sand]') as NodeListOf<FlexibleElement>) {
    btn.onclick = () =>
      change((s) => {
        activeLayer(s).material = s.substrate = Number(btn.dataset.sand)
      }, 'terrain')
  }
  for (const btn of document.querySelectorAll('[data-stage]') as NodeListOf<FlexibleElement>) {
    btn.onclick = () => {
      stage = Number(btn.dataset.stage)
      document
        .querySelectorAll('[data-stage]')
        .forEach((b) => (b as FlexibleElement).setAttribute('aria-pressed', String(b === btn)))
      setOrbit(false)
    }
  }
  let current = 'rock'
  function pebbleMode(remove) {
    erase = remove
    toggle('scatter', !erase)
    toggle('pluck', erase)
    setOrbit(false)
  }
  $('density').onchange = () => pebbleMode(false)
  $('scatter').onclick = () => pebbleMode(false)
  $('pluck').onclick = () => pebbleMode(true)
  $('clearPebbles').onclick = () => change((s) => (s.pebbles = []), 'terrain')
  $('variant').onchange = () => {
    variants[current] = Number($('variant').value)
    setOrbit(false)
  }
  function asset(kind) {
    current = kind
    $('assetOptions').hidden = kind === 'erase'
    if (kind === 'erase') return
    options('variant', catalog[kind])
    $('variant').value = String(variants[kind] ?? 0)
    $('styleCount').textContent = catalog[kind].length + ' 款'
    $('growth').hidden = !plants.includes(kind)
    $('rotation').hidden = kind === 'pebble'
    $('pebbleTools').hidden = kind !== 'pebble'
    $('sizeLabel').textContent = kind === 'pebble' ? '随机粒径倍率' : '景物大小'
  }
  asset(current)
  for (const [id, suffix] of Object.entries({
    size: '%',
    strength: '%',
    radius: ' cm',
    depth: ' cm',
    angle: '°',
  })) {
    $(id).oninput = () => ($(id + 'Out').textContent = $(id).value + suffix)
  }
  return {
    refresh,
    asset,
    brushDepth: () => depth() / 25,
    details: () => ({
      variant: Number($('variant').value),
      angle: Number($('angle').value),
      ...(plants.includes(current) ? { stage } : {}),
    }),
    get pluck() {
      return erase
    },
    profile(x, z) {
      if (!layerMode) return ''
      const layers = sectionAt(history.state, x, z)
      return layers
        .filter((l) => l.cm > 0.01)
        .map((l) => materials[l.material] + ' ' + l.cm.toFixed(1))
        .join(' / ')
    },
  }
}
