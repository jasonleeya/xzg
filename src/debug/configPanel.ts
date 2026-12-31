import {
  aquarium,
  recovery,
  feed,
  fishSpecies,
  shrimpSpecies,
  scenery,
  sceneryOverrides,
} from '../config/index.ts'
import { liveFields, type ConfigSession } from './configSession.ts'

const labels: Record<string, string> = {
  fishBlockedSeconds: '鱼持续受阻（秒）',
  fishConfinedSeconds: '鱼原地打转（秒）',
  shrimpConfinedSeconds: '虾反复受困（秒）',
  maxLife: '鱼虾上限',
  maxItems: '造景上限',
  maxPebbles: '卵石上限',
  maxLayers: '底床层数上限',
  undoSteps: '撤销步数',
  initialPebbles: '初始卵石',
  portion: '每次投喂（粒）',
  maxPellets: '缸内鱼粮上限',
  sinkSpeed: '下沉速度（%）',
  pelletRadius: '颗粒半径',
  expireSeconds: '残饵保留（秒）',
  'floatSeconds.mixed': '混合料漂浮（秒）',
  'floatSeconds.floating': '浮粮漂浮（秒）',
  'drift.floating': '水面漂速',
  'drift.settled': '减速后漂速',
  'drift.fullFor': '全速时长（秒）',
  'drift.settleFor': '减速完成（秒）',
  'drift.sinking': '下沉漂速',
  'drift.speedRange': '随机漂速倍率',
  'knock.rippleEnergy': '敲击波纹强度',
  'knock.radius': '敲击惊吓半径',
  id: '存档 ID',
  scientificName: '学名',
  group: '类别',
  displayLengthCm: '标称体长（厘米）',
  preferredZone: '偏好水层',
  diet: '食性',
  coverAffinity: '遮蔽偏好（0–1）',
  schoolAffinity: '群游倾向（0–1）',
  territoriality: '领地性（0–1）',
  small: '小型鱼',
  patterns: '花色顺序',
  color: '颜色',
  grabDistance: '平面拾食半径',
  plantPassageCm: '草底穿行高度（厘米）',
  eatSeconds: '啃食时长（秒）',
  shelterSeconds: '躲藏时长（秒）',
  height: '高度',
  model: '模型',
  burial: '埋根深度',
  flex: '水流弯曲系数',
  spread: '冠幅倍率',
  widthScale: '叶宽倍率',
  leaves: '各生长阶段叶数',
  sideHeight: '侧茎高度',
  nodesPerUnit: '单位长度叶节数',
  halfWidth: '半宽',
  halfDepth: '半深',
  lean: '倾斜量',
  companion: '次石',
  offset: '偏移',
  radius: '根部半径',
  tipRadius: '末端半径',
  forks: '侧枝数',
  upright: '直立',
  branchRise: '侧枝高度',
  clearance: '沿缸壁预留',
  trunk: '主干控制点',
  colors: '混色列表',
  heightRatio: '高径比',
  heightVariation: '高度变化',
}
const types = {
  game: '全局',
  fish: '鱼类',
  shrimp: '虾类',
  plants: '水草',
  rock: '石头',
  wood: '沉木',
  pebble: '卵石',
}
const origins = {
  game: '全局',
  common: '分类默认',
  size: '体型默认',
  species: '单独配置',
  temporary: '临时调整',
  sessionDefault: '全缸调整',
}
type Item = {
  id: string
  name: string
  data: object
  origin: (key: string) => string
  live?: boolean
  path: string
}

// Vite 仅在开发页读取源文件名，配置顺序和参数仍完全由注册表决定。
const files = import.meta.glob(
  ['../config/{fish,shrimp,plants,rocks,wood,pebbles}/*.ts', '!../config/*/index.ts'],
  { eager: true, import: 'default' },
)
const paths = new Map(
  Object.entries(files).map(([path, data]) => [data?.['id'] ?? data, path.replace('../', 'src/')]),
)

function catalog(session: ConfigSession): Record<keyof typeof types, Item[]> {
  const life = ({ id, name }) => ({
    id,
    name,
    path: paths.get(id),
    data: session.profile(id),
    origin: (key: string) => session.source(id, key),
    live: true,
  })
  const styles = (kind: keyof typeof scenery): Item[] =>
    scenery[kind].map((data, index) => ({
      id: kind + '-' + index,
      name: data.name,
      path: paths.get(sceneryOverrides[kind][index]),
      data,
      origin: (key: string) =>
        Object.hasOwn(sceneryOverrides[kind][index], key.split('.')[0]) ? 'species' : 'common',
    }))
  return {
    game: [
      {
        id: 'tank',
        name: '容量与初始数量',
        path: 'src/config/game.ts',
        data: aquarium,
        origin: () => 'game',
      },
      {
        id: 'feed',
        name: '鱼粮与敲击',
        path: 'src/config/game.ts',
        get data() {
          const { portion, sinkSpeed } = session.tuning.settings
          return { ...feed, portion, sinkSpeed }
        },
        origin: (field) =>
          (field === 'portion' || field === 'sinkSpeed') &&
          session.tuning.settings[field] !== feed[field]
            ? 'sessionDefault'
            : 'game',
      },
      {
        id: 'recovery',
        name: '鱼虾脱困',
        path: 'src/config/game.ts',
        data: recovery,
        origin: () => 'game',
      },
    ],
    fish: fishSpecies.map(life),
    shrimp: shrimpSpecies.map(life),
    plants: [...styles('grass'), ...styles('fern'), ...styles('red'), ...styles('botanical')],
    rock: styles('rock'),
    wood: styles('wood'),
    pebble: styles('pebble'),
  }
}

// 从合并结果枚举字段。新配置未提供中文标签时也能按键名查看。
function fields(data: object, prefix = ''): [string, unknown][] {
  return Object.entries(data).flatMap(([key, value]): [string, unknown][] => {
    const path = prefix + key
    if (path === 'name') return []
    if (value && typeof value === 'object' && !Array.isArray(value)) return fields(value, path + '.')
    return [[path, value]]
  })
}
function format(value: unknown): string {
  if (value === null) return '无'
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (Array.isArray(value))
    return value.map((x) => (Array.isArray(x) ? '[' + format(x) + ']' : String(x))).join(' · ')
  return String(value)
}
export function installConfigPanel(root: HTMLElement, session: ConfigSession) {
  const groups = catalog(session)
  const type = root.querySelector<HTMLSelectElement>('#configType')
  const item = root.querySelector<HTMLSelectElement>('#configItem')
  const body = root.querySelector<HTMLElement>('#configRows')
  const reset = root.querySelector<HTMLButtonElement>('#configReset')
  const note = root.querySelector<HTMLElement>('.debug-note')
  for (const [key, label] of Object.entries(types)) type.add(new Option(label, key))
  const selected = (): Item => groups[type.value][item.selectedIndex]
  function render() {
    const entry = selected()
    root.querySelector('#configPath').textContent = entry.path
    body.replaceChildren()
    reset.hidden = !entry.live
    reset.disabled = !session.changed(entry.id)
    note.textContent = entry.live
      ? '数字可临时调整，刷新后恢复。其余字段在配置文件中修改。'
      : '此处只读。修改配置文件并刷新后生效。'
    const list = fields(entry.data)
    if (entry.live) list.sort(([a], [b]) => Number(!!liveFields[b]) - Number(!!liveFields[a]))
    for (const [field, raw] of list) {
      const rule = entry.live && liveFields[field]
      const row = document.createElement('div')
      row.className = 'config-row'
      row.dataset.field = field
      row.title = field
      const title = document.createElement('span')
      const key = field.split('.').pop()
      const name = field.startsWith('initialLife.')
        ? '初始' + (groups.fish.concat(groups.shrimp).find((s) => s.id === key)?.name ?? key)
        : field.startsWith('companion.')
          ? '次石' + (labels[key] ?? key)
          : (labels[field] ?? field)
      title.textContent = rule ? rule[0] + '（' + rule[1] + '）' : name
      const tag = document.createElement('small')
      const refreshTag = () => {
        const origin = entry.origin(field)
        tag.textContent = origins[origin]
        tag.dataset.origin = origin
      }
      refreshTag()
      title.append(tag)
      row.append(title)
      if (rule) {
        const input = document.createElement('input')
        input.type = 'number'
        input.min = String(rule[2])
        input.max = String(rule[3])
        if (field === 'algaeReserve') input.max = String(entry.data['algaeSatietyCap'])
        if (field === 'algaeSatietyCap') input.min = String(entry.data['algaeReserve'])
        input.step = rule[4] ? '1' : 'any'
        input.setAttribute('aria-label', entry.name + ' ' + rule[0])
        let last = String(raw)
        input.value = last
        input.oninput = () => {
          if (!input.value || !input.validity.valid) return
          session.set(entry.id, field, input.valueAsNumber)
          if (field === 'algaeReserve' || field === 'algaeSatietyCap') {
            const lower = field === 'algaeReserve'
            const other = body.querySelector<HTMLInputElement>(
              lower ? '[data-field=algaeSatietyCap] input' : '[data-field=algaeReserve] input',
            )
            if (other) other[lower ? 'min' : 'max'] = input.value
          }
          last = input.value
          reset.disabled = false
          refreshTag()
        }
        input.onchange = () => {
          input.value = last
        }
        input.onkeydown = (e) => {
          if (e.key === 'Enter') input.blur()
        }
        row.append(input)
      } else {
        const out = document.createElement('b')
        out.textContent = format(raw)
        row.append(out)
      }
      body.append(row)
    }
  }
  function fill() {
    item.replaceChildren(...groups[type.value].map(({ name, id }) => new Option(name, id)))
    render()
  }
  type.onchange = fill
  item.onchange = render
  reset.onclick = () => {
    session.reset(selected().id)
    render()
  }
  type.value = 'fish'
  fill()
  return render
}
