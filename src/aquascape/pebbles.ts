import { scenery } from '../config/scenery.ts'
import * as THREE from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { heightAt } from '../editor/terrain.ts'
import { MAX_PEBBLES } from '../editor/catalog.ts'

// 同一块经过细分、法线平滑的卵石重复实例化。每颗石子的颜色、比例和朝向各不相同。
export function makePebbles(scene, material) {
  const base = new THREE.IcosahedronGeometry(1, 2)
  base.deleteAttribute('normal')
  base.deleteAttribute('uv')
  const geometry = mergeVertices(base)
  base.dispose()
  const p = geometry.attributes.position
  const info = [],
    tint = []
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const r = 1 + 0.065 * Math.sin(3 * x + z * 2) * Math.cos(3 * y - x)
    p.setXYZ(i, x * r, y * r, z * r)
    info.push(2, 0.78 + 0.22 * y)
    tint.push(1, 1, 1)
  }
  geometry.setAttribute('info', new THREE.Float32BufferAttribute(info, 2))
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3))
  geometry.computeVertexNormals()
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_PEBBLES)
  mesh.frustumCulled = false
  scene.add(mesh)
  const object = new THREE.Object3D()
  const palettes = scenery.pebble.map((p) => p.colors.map((c) => Number.parseInt(c.slice(1), 16)))
  const color = new THREE.Color()
  return function update({ heights, pebbles }, hidden) {
    mesh.visible = !hidden && !!pebbles.length
    if (!mesh.visible) return
    mesh.count = pebbles.length
    pebbles.forEach(({ x, z, r, seed, variant }, i) => {
      const { heightRatio, heightVariation } = scenery.pebble[variant]
      const palette = palettes[variant]
      const height = r * (heightRatio + heightVariation * Math.sin(seed))
      object.position.set(x, heightAt(heights, x, z) + height * 0.58, z)
      object.rotation.set(0.1 * Math.cos(seed * 3), seed % 6.28, 0.12 * Math.sin(seed * 6))
      object.scale.set(
        r * (1.08 + 0.16 * Math.sin(seed * 5)),
        height,
        r * (0.82 + 0.17 * Math.cos(seed)),
      )
      object.updateMatrix()
      mesh.setMatrixAt(i, object.matrix)
      color.setHex(palette[Math.abs(seed) % palette.length], THREE.LinearSRGBColorSpace)
      mesh.setColorAt(i, color.multiplyScalar(0.94 + 0.16 * Math.cos(seed * 2)))
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.instanceColor.needsUpdate = true
  }
}
