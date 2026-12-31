import { plantModels, type Botanical } from './sceneryTypes.ts'
import hairgrass from './plants/hairgrass.ts'
import anubias from './plants/anubias.ts'
import cryptocoryne from './plants/cryptocoryne.ts'
import javaFern from './plants/javaFern.ts'
import ludwigia from './plants/ludwigia.ts'
import vallisneria from './plants/vallisneria.ts'
import { freezeConfig } from './freeze.ts'
import type { Pebble, Rock, Stem, Tuft, Variant, Wood } from './sceneryTypes.ts'
import fineVallisneria from './plants/fineVallisneria.ts'
import broadVallisneria from './plants/broadVallisneria.ts'
import longVallisneria from './plants/longVallisneria.ts'
import miniAnubias from './plants/miniAnubias.ts'
import roundAnubias from './plants/roundAnubias.ts'
import narrowAnubias from './plants/narrowAnubias.ts'
import scarletRotala from './plants/scarletRotala.ts'
import orangeRotala from './plants/orangeRotala.ts'
import wineRotala from './plants/wineRotala.ts'
import standingPeak from './rocks/standingPeak.ts'
import lowSlab from './rocks/lowSlab.ts'
import slopingRidge from './rocks/slopingRidge.ts'
import twinPeaks from './rocks/twinPeaks.ts'
import fallenBranch from './wood/fallenBranch.ts'
import antlerRoot from './wood/antlerRoot.ts'
import weatheredStump from './wood/weatheredStump.ts'
import archedLog from './wood/archedLog.ts'
import streamMix from './pebbles/streamMix.ts'
import ivory from './pebbles/ivory.ts'
import blueGrey from './pebbles/blueGrey.ts'
import brown from './pebbles/brown.ts'

interface SceneryTypes {
  botanical: Botanical
  grass: Tuft
  fern: Tuft
  red: Stem
  rock: Rock
  wood: Wood
  pebble: Pebble
}
type Kind = keyof SceneryTypes

// 只管编辑器可放置的款式。内置山景和背景草坪有独立构图，不随单款调色。
// 长度为场景单位（1 单位 = 25 cm），颜色使用线性 RGB，数量必须为整数。
export const sceneryDefaults: SceneryTypes = {
  botanical: { model: 'Anubias', height: 0.34, burial: 0.012, flex: 0.4, spread: 1, color: [1, 1, 1] },
  grass: { height: 0.48, widthScale: 1, color: [0.52, 0.78, 0.16], leaves: [6, 14, 25] },
  fern: { height: 0.29, widthScale: 1, color: [0.105, 0.48, 0.215], leaves: [5, 12, 22] },
  red: { height: 0.54, widthScale: 1, color: [0.85, 0.26, 0.095], sideHeight: 0.38, nodesPerUnit: 16 },
  rock: {
    halfWidth: 0.2,
    height: 0.415,
    halfDepth: 0.16,
    lean: 0.135,
    color: [0.37, 0.368, 0.353],
    companion: null,
  },
  wood: {
    radius: 0.117,
    tipRadius: 0.003,
    forks: 6,
    upright: false,
    branchRise: 0.22,
    clearance: 0.84,
    color: [0.57, 0.33, 0.165],
    trunk: [
      [0, 0, 0],
      [0.1, 0.11, 0.01],
      [0.29, 0.16, -0.05],
      [0.51, 0.14, 0.03],
      [0.73, 0.24, 0.02],
    ],
  },
  pebble: { colors: ['#827968'], heightRatio: 0.52, heightVariation: 0.26 },
}

// 数组下标就是存档中的 variant。增加款式只能追加，不能重排或删除已有位置。
// 调试面板可用 Object.hasOwn(对应款式, 字段名) 区分覆盖值与类别默认值。
export const sceneryOverrides: { [K in Kind]: Variant<SceneryTypes[K]>[] } = {
  botanical: [hairgrass, anubias, cryptocoryne, javaFern, ludwigia, vallisneria],
  grass: [fineVallisneria, broadVallisneria, longVallisneria],
  fern: [miniAnubias, roundAnubias, narrowAnubias],
  red: [scarletRotala, orangeRotala, wineRotala],
  rock: [standingPeak, lowSlab, slopingRidge, twinPeaks],
  wood: [fallenBranch, antlerRoot, weatheredStump, archedLog],
  pebble: [streamMix, ivory, blueGrey, brown],
}

function numberIn(value: number, from: number, to: number) {
  return Number.isFinite(value) && value >= from && value <= to
}
function count(value: number, from: number, to: number) {
  return Number.isInteger(value) && numberIn(value, from, to)
}
function validShape(shape: Pick<Rock, 'halfWidth' | 'height' | 'halfDepth' | 'lean'>) {
  return (
    numberIn(shape.halfWidth, 0.01, 1) &&
    numberIn(shape.height, 0.01, 1.5) &&
    numberIn(shape.halfDepth, 0.01, 1) &&
    numberIn(shape.lean, -1, 1)
  )
}
function validParams(p: SceneryTypes[Kind]) {
  if (
    'color' in p &&
    !(Array.isArray(p.color) && p.color.length === 3 && p.color.every((x) => numberIn(x, 0, 1)))
  )
    return false
  if ('model' in p)
    return (
      plantModels.includes(p.model) &&
      numberIn(p.height, 0.02, 1.55) &&
      numberIn(p.burial, 0, p.height * 0.3) &&
      numberIn(p.flex, 0, 1.5) &&
      numberIn(p.spread, 0.1, 3)
    )
  if ('widthScale' in p) {
    if (!numberIn(p.height, 0.01, 1.5) || !numberIn(p.widthScale, 0.05, 5)) return false
    if ('leaves' in p)
      return Array.isArray(p.leaves) && p.leaves.length === 3 && p.leaves.every((n) => count(n, 1, 128))
    return numberIn(p.sideHeight, 0.01, 1.5) && count(p.nodesPerUnit, 1, 64)
  }
  if ('lean' in p) {
    return (
      validShape(p) &&
      (p.companion === null ||
        (p.companion && validShape(p.companion) && numberIn(p.companion.offset, -1, 1)))
    )
  }
  if ('trunk' in p) {
    return (
      numberIn(p.radius, 0.003, 0.4) &&
      numberIn(p.tipRadius, 0.001, p.radius) &&
      count(p.forks, 0, 32) &&
      typeof p.upright === 'boolean' &&
      numberIn(p.branchRise, 0.07, 1) &&
      numberIn(p.clearance, 0, 1.5) &&
      Array.isArray(p.trunk) &&
      p.trunk.length >= 2 &&
      p.trunk.every(
        (point, i) =>
          Array.isArray(point) &&
          point.length === 3 &&
          point.every((x) => numberIn(x, -1.5, 1.5)) &&
          (i === 0 ? point.every((x) => x === 0) : point.some((x, k) => x !== p.trunk[i - 1][k])),
      )
    )
  }
  return (
    Array.isArray(p.colors) &&
    p.colors.length > 0 &&
    p.colors.every((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) &&
    numberIn(p.heightRatio, 0.05, 1.5) &&
    numberIn(p.heightVariation, 0, p.heightRatio) &&
    p.heightVariation < p.heightRatio
  )
}

// 合并时整项替换颜色、叶片数量、控制点和次石，不修改原始覆盖项。
export function resolveScenery<K extends Kind>(kind: K, variant: Variant<SceneryTypes[K]>) {
  const defaults = sceneryDefaults[kind]
  const value = { ...defaults, ...variant }
  if (
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    Object.keys(variant).some((k) => k !== 'name' && !Object.hasOwn(defaults, k)) ||
    !validParams(value)
  )
    throw Error('造景配置无效 ' + kind + ' / ' + String(value.name))
  return value
}

function variants<K extends Kind>(kind: K) {
  return sceneryOverrides[kind].map((item) => resolveScenery(kind, item))
}
export const scenery = {
  botanical: variants('botanical'),
  grass: variants('grass'),
  fern: variants('fern'),
  red: variants('red'),
  rock: variants('rock'),
  wood: variants('wood'),
  pebble: variants('pebble'),
}
freezeConfig(sceneryDefaults)
freezeConfig(sceneryOverrides)
freezeConfig(scenery)
