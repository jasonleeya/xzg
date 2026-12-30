import * as THREE from 'three'

// 敲击缸壁的视觉反馈：在敲击点的玻璃外侧绽放两圈扩散圆环后消散。
// additive 无深度写入的轻量光效，叠在玻璃上不参与水体渲染。
export function createKnockFx(room: THREE.Object3D) {
  const RINGS = 6
  const LIFE = 0.5
  const group = new THREE.Group()
  group.visible = false
  room.add(group)
  const geometry = new THREE.RingGeometry(0.72, 1, 40)
  const rings: { mesh: THREE.Mesh; age: number }[] = []
  for (let i = 0; i < RINGS; i++) {
    const material = new THREE.MeshBasicMaterial({
      color: 0xcdf6e7,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.visible = false
    group.add(mesh)
    rings.push({ mesh, age: 0 })
  }
  let cursor = 0
  // 法线决定圆环贴在哪面玻璃上；位置沿法线推出玻璃外表面（玻璃厚 0.018）。
  function hit(x: number, y: number, z: number, nx: number, nz: number) {
    for (const delay of [0, 0.09]) {
      const slot = rings[cursor++ % RINGS]
      slot.age = -delay
      slot.mesh.visible = true
      slot.mesh.position.set(x + nx * 0.024, y, z + nz * 0.024)
      slot.mesh.lookAt(slot.mesh.position.x + nx, slot.mesh.position.y, slot.mesh.position.z + nz)
    }
    group.visible = true
  }
  function update(dt: number) {
    let active = false
    for (const slot of rings) {
      if (!slot.mesh.visible) continue
      slot.age += dt
      const material = slot.mesh.material as THREE.MeshBasicMaterial
      if (slot.age < 0) {
        material.opacity = 0
        continue
      }
      const k = slot.age / LIFE
      if (k >= 1) {
        slot.mesh.visible = false
        continue
      }
      active = true
      // easeOut 扩散 + 指数消隐，小而淡，像一圈从指尖荡开的轻微震动。
      slot.mesh.scale.setScalar(0.05 + 0.22 * (1 - (1 - k) ** 2))
      material.opacity = 0.5 * (1 - k) ** 1.7
    }
    group.visible = active
  }
  return { hit, update }
}
