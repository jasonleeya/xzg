import * as THREE from 'three'
import { buildHabitat } from './habitat.ts'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { Batch, V, rand, rnd, mul, mix, resetSeed } from '../geometry.ts'
import { makeBed } from './bed.ts'
import { makePebbles } from './pebbles.ts'
import { driftwood } from './driftwood.ts'
import { baseHeight as bed, heightAt } from '../editor/terrain.ts'
const { sin, cos, abs, max, min, exp, pow } = Math
const rocks = [
  [-1.14, -0.23, 0.43, 1.06, 0.4, 0.29],
  [-0.76, -0.19, 0.25, 0.67, 0.3, 0.14],
  [-1.48, -0.07, 0.26, 0.65, 0.27, 0.16],
  [-0.93, 0.09, 0.24, 0.48, 0.23, 0.23],
  [-0.52, -0.16, 0.2, 0.41, 0.21, 0.19],
  [-1.32, 0.25, 0.27, 0.34, 0.23, -0.06],
  [-0.64, 0.27, 0.18, 0.21, 0.17, 0.12],
  [-0.39, 0.07, 0.18, 0.17, 0.18, 0.12],
  [1.08, -0.19, 0.43, 0.75, 0.38, -0.24],
  [1.39, 0.012, 0.28, 0.47, 0.32, -0.12],
  [0.78, -0.2, 0.2, 0.5, 0.29, -0.18],
  [0.82, 0.19, 0.29, 0.34, 0.22, -0.14],
  [0.47, 0.075, 0.16, 0.22, 0.18, -0.12],
  [1.54, 0.34, 0.15, 0.21, 0.15, -0.05],
  [1.1, 0.38, 0.16, 0.17, 0.14, -0.04],
]
// 遮蔽权重只作用于预设石景。清空预设时将其关闭。
function ao(x, z) {
  let a = 1
  for (const [px, pz, w, h, d] of rocks) {
    let f = Math.hypot((x - px) / w, (z - pz) / d)
    a *= 1 - 0.56 * exp(-max(0, f - 0.78) * 3.2)
  }
  return max(0.26, a)
}
const hash = (x, y, z) => {
  let f = sin(x * 71.32 + y * 19.491 + z * 57.821) * 28914.75
  return f - Math.floor(f)
}
function noise(x, y, z) {
  const u = Math.floor(x),
    v = Math.floor(y),
    w = Math.floor(z)
  let g = (t) => t * t * (3 - 2 * t)
  const a = g(x - u),
    b = g(y - v),
    c = g(z - w)
  const l = (y, z) => hash(u, y, z) * (1 - a) + hash(u + 1, y, z) * a
  return (
    ((1 - b) * l(v, w) + b * l(v + 1, w)) * (1 - c) + ((1 - b) * l(v, w + 1) + b * l(v + 1, w + 1)) * c
  )
}
function stone(batch, x, z, w, h, d, lean, detail = 16) {
  batch.anchor(x, z)
  let geo: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail)
  geo.deleteAttribute('normal')
  geo.deleteAttribute('uv')
  geo = mergeVertices(geo)
  const attr = geo.attributes.position,
    offset = batch.positions.length / 3
  const base = bed(x, z) - 0.053,
    seed = rnd(0, 20),
    gray = rnd(0.84, 1.15)
  const coeff = mul([0.37, 0.368, 0.353], gray)
  const power = (t) => Math.sign(t) * pow(abs(t), 0.81)
  for (let i = 0; i < attr.count; i++) {
    let a = power(attr.getX(i)),
      b = power(attr.getY(i)),
      c = power(attr.getZ(i))
    const u = a * 1.6 + b * 0.46 + seed,
      v = b + 0.51 * c,
      s = c * 1.7
    const rough =
      (noise(u, v, s) - 0.5) * 0.56 +
      (noise(u * 2.5, v * 3, s * 2) - 0.5) * 0.22 +
      (noise(u * 6, v * 6, s * 5) - 0.5) * 0.102
    let r = 1 + rough - 0.21 * max(0, b)
    const yp = (b * 0.63 + 0.37) * h * (1 + rough * 0.56)
    const p = V(x + a * w * r + lean * yp, base + yp, z + c * d * r)
    const streak = 0.84 + 0.16 * noise(u * 10, v * 4, s * 9)
    const shadow = 0.4 + 0.6 * min(1, max(0, yp / h + 0.11) * 2.2)
    batch.vertex(p, coeff, 1, shadow * streak)
  }
  for (let idx of geo.index.array) batch.indices.push(offset + idx)
  geo.dispose()
}
function rockGroup(batch) {
  for (const [x, z, w, h, d, lean] of rocks) stone(batch, x, z, w, h, d, lean)
}
function garden(b, placement = null) {
  const greens = [
    [0.24, 0.64, 0.183],
    [0.52, 0.78, 0.16],
    [0.105, 0.48, 0.215],
    [0.54, 0.7, 0.24],
    [0.16, 0.55, 0.15],
    [0.22, 0.74, 0.34],
  ]
  function leaf(root, angle, h, span, width, c, type, drift = 0, flex = 0) {
    const dx = cos(angle),
      dz = sin(angle),
      phase = rnd(-3, 3),
      twist = rnd(-1.32, 1.32)
    const nx = type === 2 ? 1 : 2,
      ny = type === 0 ? 12 : type === 2 ? 3 : 6
    const curve = type === 0 ? 0.95 : rnd(0.8, 1.56)
    b.grid(nx, ny, (u, t) => {
      const side = u * 2 - 1
      let out = span * pow(t, 1.37)
      const amp = type === 0 ? 0.063 : 0.011
      const sway = amp * sin(t * 6.9 + phase) * t
      const radius =
        (placement?.kind === 'grass'
          ? [1, 1.85, 0.8][placement.variant ?? 0]
          : placement?.kind === 'fern'
            ? [1, 1.32, 0.58][placement.variant ?? 0]
            : 1) *
        width *
        (type === 0 ? pow(1 - t, 0.56) : pow(max(0, sin(t * Math.PI)), 0.63)) *
        (1 + 0.074 * sin(t * 16))
      let up = h * (t + curve * t * (1 - t))
      if (type === 0) up = h * t
      if (type === 1) up -= abs(side) * radius * 0.29
      const across = angle + twist * t
      let pt = V(
        root.x + dx * out + drift * t * t - dz * sway - sin(across) * radius * side,
        root.y + up,
        root.z + dz * out + dx * sway + cos(across) * radius * side,
      )
      pt.x = max(-1.775, min(1.775, pt.x))
      pt.z = max(-0.762, min(0.762, pt.z))
      b.vertex(
        pt,
        mul(c, 0.65 + 0.35 * t + 0.13 * (1 - abs(side))),
        3,
        flex + t * t * (h * 0.7 + width),
        side,
        t,
      )
    })
  }
  function tuft(x, z, h, n, kind, color) {
    b.anchor(x, z)
    const root = V(x, bed(x, z) - 0.021, z)
    const direction = -Math.sign(x) * rnd(0.055, 0.267)
    for (let i = 0; i < n; i++) {
      const angle = i * 2.399 + z * 10,
        t = i / n
      const high = h * (1 - 0.68 * t) * rnd(0.68, 1.14)
      const w = kind === 0 ? rnd(0.009, 0.026) : kind === 2 ? rnd(0.003, 0.009) : h * rnd(0.05, 0.125)
      leaf(
        root,
        angle,
        high,
        h * (0.14 + 0.56 * t) * rnd(0.58, 1),
        w,
        mul(color, rnd(0.58, 1.3)),
        kind,
        direction * high,
      )
    }
  }
  function stem(x, z, h, color) {
    b.anchor(x, z)
    const root = V(x, bed(x, z) - 0.04, z)
    const angle = rnd(0, 6.28),
      dx = rnd(-0.16, 0.16),
      dz = rnd(-0.09, 0.09)
    const point = (t) => V(x + dx * t * t + 0.042 * sin(angle + t * 5) * t, root.y + h * t, z + dz * t)
    const count = Math.ceil(h * 16)
    for (let k = 0; k < count; k++) {
      const u = k / count,
        base = point(u),
        a = k * 2.4 + angle
      let size = rnd(0.065, 0.125) * (0.66 + 0.45 * sin(u * 2.7))
      for (let i = 0; i < 3; i++) {
        const col = mul(color, (0.54 + 0.67 * u) * rnd(0.85, 1.05))
        leaf(
          base,
          a + 2.094 * i,
          size * rnd(0.6, 1),
          size * rnd(0.59, 1.1),
          size * rnd(0.18, 0.34),
          col,
          1,
          0,
          u * u * h * 0.52,
        )
      }
    }
    b.grid(3, count, (a, t) => {
      const p = point(t)
      p.x += 0.004 * cos(a * 6.283)
      p.z += 0.004 * sin(a * 6.283)
      b.vertex(p, mul(color, 0.82), 3, t * t * h * 0.52, 1, t)
    })
  }
  if (placement) {
    const { x, z, kind, size, variant = 0, stage = 2 } = placement
    // 生长阶段影响株高、叶片数量和分枝，保持独立于用户设置的整体尺寸。
    const scale = size * [0.32, 0.66, 1][stage]
    if (kind === 'red') {
      const palette = [
        [0.85, 0.26, 0.095],
        [0.92, 0.42, 0.11],
        [0.58, 0.12, 0.18],
      ]
      stem(x, z, 0.54 * scale, palette[variant])
      for (let i = 0; i < stage; i++)
        stem(x + (i === 0 ? -0.048 : 0.048) * size, z + 0.03 * size, 0.38 * scale, palette[variant])
    }
    if (kind === 'grass')
      tuft(x, z, [0.48, 0.53, 0.83][variant] * scale, [6, 14, 25][stage], 0, greens[[1, 0, 3][variant]])
    if (kind === 'fern')
      tuft(x, z, [0.29, 0.4, 0.47][variant] * scale, [5, 12, 22][stage], 1, greens[[2, 4, 5][variant]])
    return
  }
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 18; i++) {
      const x = sign * rnd(0.79, 1.694),
        z = rnd(-0.704, -0.47)
      tuft(x, z, rnd(0.68, 1.26), 12, 0, greens[i % 6])
    }
    for (let i = 0; i < 32; i++) {
      const x = sign * rnd(0.37, 1.63),
        z = rnd(-0.68, -0.32)
      const h = min(1.25, rnd(0.58, 0.97) * (0.35 + abs(x) * 0.6))
      const bronze = sign > 0 && x > 0.83 && x < 1.32
      stem(x, z, h, bronze ? [0.79, 0.285, 0.132] : greens[(i + 1) % 5])
    }
    for (let i = 0; i < 66; i++) {
      const x = sign * rnd(0.36, 1.7),
        z = rnd(-0.48, 0.56)
      let h = rnd(0.19, 0.52) * (0.92 - 0.76 * z) * min(1, abs(x) * 1.6)
      if (abs(x) > 1.49) h *= 1.36
      if (ao(x, z) < 0.57) continue
      tuft(x, z, h, 12, i % 4 === 1 ? 0 : 1, greens[i % 6])
    }
    for (let i = 0; i < 335; i++) {
      const x = sign * rnd(0.24, 1.735),
        z = rnd(-0.43, 0.733)
      if (abs(x) < 0.36 + z * 0.63 + 0.15 * sin(z * 9) || ao(x, z) < 0.49) continue
      const h = rnd(0.047, 0.178) * (0.84 + 0.24 * sin(15 * x + z * 8))
      tuft(x, z, h, 8, 2, greens[i % 5])
    }
  }
  // Plant a tight carpet of small round leaves around the stones and on their ledges.
  for (let i = 0; i < 410; i++) {
    const sign = i % 2 ? 1 : -1,
      x = sign * rnd(0.34, 1.675),
      z = rnd(0.04, 0.72)
    if (abs(x) < 0.49 + z * 0.67 + 0.12 * sin(11 * z) || ao(x, z) < 0.45) continue
    const c = mul([0.41, 0.78, 0.187], 0.79 + 0.36 * sin(x * 11 + 4 * z))
    tuft(x, z, rnd(0.08, 0.169), 6, 1, c)
  }
  for (let i = 0; i < 18; i++) {
    let sign = i % 2 ? -1 : 1
    let x = sign * rnd(1.48, 1.69)
    stem(x, rnd(-0.32, 0.1), rnd(0.65, 1.06), i % 4 === 0 ? [0.69, 0.26, 0.116] : greens[i % 5])
  }
  for (let i = 0; i < 42; i++) {
    const sg = i % 2 ? 1 : -1,
      px = sg * rnd(0.53, 1.65)
    const z = rnd(0.18, 0.39)
    tuft(px, z, rnd(0.24, 0.56), 10, 1, greens[i % 5])
  }
  for (let i = 0; i < 22; i++) {
    const k = i % 2 ? 1 : -1
    let x = k * rnd(0.22, 0.53),
      z = rnd(-0.72, -0.57)
    stem(x, z, rnd(0.16, 0.43), greens[i % 6])
  }
}
// 砂面和四个剖面共享一套高度。只更新位置和法线，不反复分配网格。
export function makeGarden(scene, material) {
  resetSeed()
  const surface = makeBed(scene, material, ao)
  const updatePebbles = makePebbles(scene, material)
  const anchored = []
  function build(make, isPreset = false) {
    const batch = new Batch()
    make(batch)
    const mesh = batch.mesh(material, scene)
    const coords = mesh.geometry.attributes.position
    const initial = coords.array.slice()
    const roots = batch.roots.map(({ x, z, start }, i) => ({
      x,
      z,
      start,
      end: batch.roots[i + 1]?.start ?? initial.length,
      base: bed(x, z),
    }))
    const entry = { mesh, roots, coords, initial, isPreset }
    return entry
  }
  anchored.push(build(rockGroup, true), build(garden, true))
  let extras = []
  let lastObjects = ''
  function syncItems(items) {
    const key = JSON.stringify(items)
    if (key === lastObjects) return
    lastObjects = key
    for (const { mesh } of extras) {
      scene.remove(mesh)
      mesh.geometry.dispose()
    }
    extras = items.map((item) => {
      resetSeed(item.seed)
      return build((batch) => {
        const { x, z, size, variant = 0, angle = 0 } = item
        if (item.kind === 'rock') {
          const [w, h, d, lean] = [
            [0.2, 0.415, 0.16, 0.135],
            [0.31, 0.18, 0.175, 0.04],
            [0.16, 0.49, 0.14, 0.42],
            [0.16, 0.35, 0.16, -0.16],
          ][variant]
          stone(batch, x, z, w * size, h * size, d * size, lean, 9)
          if (variant === 3)
            stone(batch, x + 0.14 * size, z, 0.12 * size, 0.23 * size, 0.14 * size, 0.18, 8)
        } else if (item.kind === 'wood') driftwood(batch, item)
        else garden(batch, item)
        // 同一角度也作用于每条侧枝的根部，所有顶点限制在缸内。
        const a = (angle * Math.PI) / 180
        function rotate(x0, z0) {
          const dx = x0 - x,
            dz = z0 - z
          return [
            max(-1.793, min(1.793, x + cos(a) * dx - sin(a) * dz)),
            max(-0.773, min(0.773, z + sin(a) * dx + cos(a) * dz)),
          ]
        }
        for (let j = 0; j < batch.positions.length; j += 3) {
          const [px, pz] = rotate(batch.positions[j], batch.positions[j + 2])
          batch.positions[j] = px
          batch.positions[j + 2] = pz
        }
        for (const [index, root] of batch.roots.entries()) {
          const [px, pz] = rotate(root.x, root.z)
          const shift = bed(px, pz) - bed(root.x, root.z)
          const end = batch.roots[index + 1]?.start ?? batch.positions.length
          for (let k = root.start + 1; k < end; k += 3) batch.positions[k] += shift
          root.x = px
          root.z = pz
        }
      })
    })
  }
  function update(state, sandOnly = false) {
    const { heights, preset, items } = state
    syncItems(items)
    surface.update(state, preset && !sandOnly)
    updatePebbles(state, sandOnly)
    for (const part of [...anchored, ...extras]) {
      const { coords, initial, roots, mesh, isPreset } = part
      mesh.visible = !sandOnly && (!isPreset || preset)
      if (!mesh.visible) continue
      let moved = false
      for (const root of roots) {
        const dy = heightAt(heights, root.x, root.z) - root.base
        if (root.dy === dy) continue
        root.dy = dy
        moved = true
        for (let k = root.start + 1; k < root.end; k += 3) coords.array[k] = min(1.667, initial[k] + dy)
      }
      if (moved) coords.needsUpdate = true
    }
  }
  function habitat(heights) {
    return buildHabitat(heights, [...anchored, ...extras])
  }
  return { update, pickSurface: surface.pickSurface, habitat }
}
