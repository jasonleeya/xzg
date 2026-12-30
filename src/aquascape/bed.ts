import * as THREE from 'three'
import { makeGranules } from './granules.ts'
import { Batch, V, mix } from '../geometry.ts'
import { COLS, ROWS, baseHeight, cellIndex } from '../editor/terrain.ts'
import { BASE, MAX_LAYERS } from '../editor/layers.ts'

// 顶面只有一张网格。每层在玻璃边另有四个独立剖面，边缘顶点和顶面一一对应。
export function makeBed(scene, material, shade) {
  const updateGrains = makeGranules(scene, material)
  const batch = new Batch()
  batch.grid(
    COLS,
    ROWS,
    (u, v) => {
      const x = 3.6 * u - 1.8,
        z = 1.56 * v - 0.78
      const border = Math.abs(x - 0.11 * Math.sin(7 * z)) - 0.38 - z * 0.51
      const color = mix(
        [1.29, 1.18, 0.99],
        [0.65, 0.56, 0.47],
        Math.min(1, Math.max(0, (border - 0.14) * 1.55)) * 0.65,
      )
      batch.vertex(V(x, baseHeight(x, z), z), color, 0, shade(x, z))
    },
    true,
  )
  const sides = []
  for (let layer = 0; layer < MAX_LAYERS; layer++) {
    for (const edge of [0, 1, 2, 3]) {
      const across = edge % 2 === 0
      const count = across ? COLS : ROWS
      batch.grid(
        count,
        1,
        (u, v, k) => {
          const i = across ? k : edge === 1 ? COLS : 0
          const j = across ? (edge === 0 ? ROWS : 0) : k
          const at = cellIndex(i, j)
          // uv.y 标明正背面或左右面，uv.x 存该层材质编号。
          sides.push({ at, layer, upper: v === 1 })
          batch.vertex(
            V((3.6 * i) / COLS - 1.8, BASE, (1.56 * j) / ROWS - 0.78),
            [1.16, 1.07, 0.94],
            0,
            0.93,
            0,
            across ? 1 : 2,
          )
        },
        edge === 1 || edge === 2,
      )
    }
  }
  const mesh = batch.mesh(material, scene)
  const { position, info, uv } = mesh.geometry.attributes
  const shadeValues = info.array.slice()
  const plane = mesh.geometry.clone()
  plane.setDrawRange(0, COLS * ROWS * 6)
  plane.setAttribute('position', position)
  const pickSurface = new THREE.Mesh(plane, material)
  const top = new Uint8Array((COLS + 1) * (ROWS + 1))
  const texture = new THREE.DataTexture(top, COLS + 1, ROWS + 1, THREE.RedFormat)
  if (material.uniforms) material.uniforms.bedMap.value = texture
  const levels = Array.from({ length: MAX_LAYERS + 1 }, () => new Float32Array(top.length).fill(BASE))
  function update({ heights, layers }, shadeRocks) {
    top.fill(0)
    for (let i = 0; i < heights.length; i++) {
      position.setY(i, heights[i])
      info.setY(i, shadeRocks ? shadeValues[2 * i + 1] : 1)
      for (let j = 0; j < layers.length; j++) {
        const layer = layers[j],
          d = layer.depth[i]
        levels[j + 1][i] = levels[j][i] + d
        if (d > 0.0006) top[i] = layer.material
      }
    }
    // 仅绘制已存在的层，厚度为零的格子自动退化为线。
    const sideCount = (sides.length / MAX_LAYERS) * layers.length
    for (let j = 0; j < sideCount; j++) {
      const { at, layer, upper } = sides[j]
      const i = top.length + j
      const height = levels[layer + Number(upper)][at]
      position.setY(i, height)
      uv.setX(i, layers[layer].material)
    }
    mesh.geometry.setDrawRange(0, COLS * ROWS * 6 + layers.length * 2 * (COLS + ROWS) * 6)
    position.needsUpdate = info.needsUpdate = uv.needsUpdate = texture.needsUpdate = true
    updateGrains(top, heights, material.uniforms?.contours?.value)
    mesh.geometry.computeVertexNormals()
    plane.computeBoundingSphere()
  }
  return { update, pickSurface }
}
