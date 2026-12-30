import * as THREE from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { COLS, ROWS, HALF_WIDTH, HALF_DEPTH, cellIndex, heightAt } from '../editor/terrain.ts'

// 每种材料最多一次绘制。只生成露在表面的部分，底下仍由原有剖面网格封住。
// step 为粒心平均间隔，height 是相对间隔的高度。色值使用线性空间。
const recipes = [
  { kind: 1, step: 0.024, height: 0.43, color: [0.47, 0.242, 0.109] },
  { kind: 3, step: 0.019, height: 0.46, color: [0.158, 0.105, 0.073] },
  { kind: 4, step: 0.048, height: 0.36, color: [0.54, 0.49, 0.419] },
  { kind: 5, step: 0.043, height: 0.57, color: [0.32, 0.132, 0.079] },
]
function grainGeometry(kind) {
  const base = new THREE.IcosahedronGeometry(1, kind >= 4 ? 1 : 0)
  base.deleteAttribute('normal')
  base.deleteAttribute('uv')
  const geometry = mergeVertices(base)
  base.dispose()
  const pos = geometry.attributes.position
  const info = [],
    tint = []
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i)
    // 火山石轮廓更破碎，卵石只作轻微变形。
    const rough = kind === 5 ? 0.24 : 0.055
    const r = 1 + rough * Math.sin(9 * x + 3 * z) * Math.cos(7 * y - z)
    pos.setXYZ(i, x * r, y * r, z * r)
    info.push(10 + kind, Math.max(0, y))
    tint.push(1, 1, 1)
  }
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3))
  geometry.setAttribute('info', new THREE.Float32BufferAttribute(info, 2))
  geometry.computeVertexNormals()
  return geometry
}

export function makeGranules(scene, material) {
  const groups = new Map()
  const dummy = new THREE.Object3D()
  const color = new THREE.Color()
  let previous
  return function update(top, heights, contours) {
    // 在移动硬景、撒石子或切换标签时复用之前的几何。
    if (
      previous &&
      previous.contours === contours &&
      top.every((kind, i) => kind === previous.top[i] && heights[i] === previous.heights[i])
    )
      return
    previous = { top: top.slice(), heights: heights.slice(), contours }
    const exposed = new Set(top)
    for (const { kind, step, height, color: base } of recipes) {
      let mesh = groups.get(kind)
      if (contours || !exposed.has(kind)) {
        if (mesh) mesh.visible = false
        continue
      }
      const nx = Math.floor((2 * HALF_WIDTH) / step),
        nz = Math.floor((2 * HALF_DEPTH) / step)
      if (!mesh) {
        mesh = new THREE.InstancedMesh(grainGeometry(kind), material, nx * nz)
        mesh.frustumCulled = false
        groups.set(kind, mesh)
        scene.add(mesh)
      }
      let count = 0
      const dx = (2 * HALF_WIDTH) / nx,
        dz = (2 * HALF_DEPTH) / nz
      for (let row = 0; row < nz; row++)
        for (let col = 0; col < nx; col++) {
          // 由网格地址取种子。只刷左侧的泥，右侧的石粒也会留在同一位置。
          let seed =
            Math.imul(col + 1, 73856093) ^ Math.imul(row + 1, 19349663) ^ Math.imul(kind, 83492791)
          const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
          const margin = step * 0.72
          const x = THREE.MathUtils.clamp(
            (col + 0.1 + 0.8 * random()) * dx - HALF_WIDTH,
            margin - HALF_WIDTH,
            HALF_WIDTH - margin,
          )
          const z = THREE.MathUtils.clamp(
            (row + 0.1 + 0.8 * random()) * dz - HALF_DEPTH,
            margin - HALF_DEPTH,
            HALF_DEPTH - margin,
          )
          const at = cellIndex(
            Math.round(((x + HALF_WIDTH) * COLS) / (2 * HALF_WIDTH)),
            Math.round(((z + HALF_DEPTH) * ROWS) / (2 * HALF_DEPTH)),
          )
          if (top[at] !== kind) continue
          const size = step * (0.62 + 0.52 * random())
          const h = size * height * (0.67 + random() * 0.54)
          dummy.position.set(x, heightAt(heights, x, z) - h * 0.15, z)
          dummy.rotation.set(0.25 * (random() - 0.5), random() * Math.PI * 2, 0.4 * (random() - 0.5))
          dummy.scale.set(size * 0.54, h, size * (kind === 4 ? 0.32 + random() * 0.16 : 0.49))
          dummy.updateMatrix()
          mesh.setMatrixAt(count, dummy.matrix)
          const warmth = (random() - 0.5) * (kind === 4 ? 0.45 : 0.17)
          color.setRGB(base[0] * (1 + warmth), base[1], base[2] * (1 - warmth))
          mesh.setColorAt(count++, color.multiplyScalar(0.58 + random() * 0.8))
        }
      mesh.visible = count > 0
      mesh.count = count
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }
}
