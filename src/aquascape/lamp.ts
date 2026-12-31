import * as THREE from 'three'
import { D, RIM } from '../water/optics.ts'

// 背夹式水草灯：C 形夹扣住缸沿后壁，灯管悬在水面上方。灯体走房间光照
// （深灰塑料），灯管下缘自发光；照亮鱼群的 SpotLight 挂在内景，强度与
// 色温由水体设置面板的灯光滑杆驱动（main.ts 的 setLamp）。
// 灯几何是程序化的——与沉木/石头同一思路，改尺寸直接调下面的常量。
export interface LampFixture {
  group: THREE.Group
  setLamp(intensity: number, tone: number, neutral: THREE.Color, target: THREE.Color, mix: number): void
}

const CLAMP_X = 0 // 夹扣居中（缸沿后壁正中）
const BAR_Y = RIM + 0.13 // 灯管离缸沿的高度
const BAR_Z = -D + 0.24 // 灯管前后位置（水面上方偏后）

export function makeLamp(room: THREE.Object3D, inner: THREE.Object3D): LampFixture {
  const group = new THREE.Group()
  const plastic = new THREE.MeshStandardMaterial({
    color: 0x24282b,
    roughness: 0.52,
    metalness: 0.3,
  })
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), plastic)
    mesh.position.set(x, y, z)
    group.add(mesh)
    return mesh
  }
  // 玻璃外表面在 z=-(D+0.018)，护栏厚 0.018：夹口跨 z∈[-0.86,-0.70]。
  box(0.12, 0.22, 0.02, CLAMP_X, RIM - 0.05, -(D + 0.032)) // 背板
  box(0.12, 0.02, 0.1, CLAMP_X, RIM - 0.16, -(D + 0.018)) // 底托
  box(0.12, 0.14, 0.02, CLAMP_X, RIM - 0.08, -(D - 0.008)) // 内板
  box(0.14, 0.03, 0.16, CLAMP_X, RIM + 0.02, -(D + 0.01)) // 顶盖
  // 悬臂从夹扣顶伸出到灯管后端。
  const armLen = 0.36
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.026, armLen), plastic)
  arm.position.set(CLAMP_X, RIM + 0.09, -(D + 0.01) - 0.01 + armLen / 2 + 0.02)
  group.add(arm)
  const riser = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.03), plastic)
  riser.position.set(CLAMP_X, RIM + 0.06, -(D + 0.01) - 0.01 + 0.02)
  group.add(riser)
  // 灯管外壳 + 下缘发光条。
  const barLen = 2.1
  const barX = CLAMP_X // 夹扣居中：灯管与夹扣同轴
  const bar = new THREE.Mesh(new THREE.BoxGeometry(barLen, 0.05, 0.09), plastic)
  bar.position.set(barX, BAR_Y, BAR_Z)
  group.add(bar)
  const stripMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff3dc,
    emissiveIntensity: 2.4,
  })
  const strip = new THREE.Mesh(new THREE.BoxGeometry(barLen - 0.14, 0.008, 0.062), stripMaterial)
  strip.position.set(barX, BAR_Y - 0.028, BAR_Z)
  group.add(strip)
  room.add(group)

  // 照亮鱼群（GLB 材质在内景）的聚光灯：从灯管中心投向缸底中央。
  // 初始色必须与 setLamp 的中性色一致（0xfff3dc），保证暂停对比逐像素稳定。
  const spot = new THREE.SpotLight(0xfff3dc, 2.2, 9, 1.05, 0.6, 0.7)
  spot.position.set(barX, BAR_Y - 0.02, BAR_Z)
  spot.target.position.set(0.1, 0.2, 0.15)
  inner.add(spot, spot.target)

  return {
    group,
    setLamp(
      intensity: number,
      tone: number,
      neutral: THREE.Color,
      target: THREE.Color,
      mix: number,
    ) {
      spot.intensity = 2.2 * intensity
      spot.color.copy(neutral).lerp(target, mix)
      stripMaterial.emissiveIntensity = 2.4 * intensity
      stripMaterial.emissive.copy(neutral).lerp(target, mix)
    },
  }
}
