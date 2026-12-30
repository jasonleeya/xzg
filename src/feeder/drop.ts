import * as THREE from 'three'
import { W, D, H, RIM } from '../water/optics.ts'
import type { Pellet } from '../fish/feeding.ts'

// 一粒空中颗粒：粮本体 + 出发点 + 按重力算出的总时长与经过时间。
export interface AirborneDrop {
  pellet: Pellet
  origin: THREE.Vector3
  duration: number
  elapsed: number
  position: THREE.Vector3
}

// 复用的射线对象与缸沿平面。调用方都在下一次调用前读完落点。
const raycaster = new THREE.Raycaster()
const rimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -RIM)
const hitPoint = new THREE.Vector3()

// 对准缸口所在平面。即使视线能穿过侧壁看到水，也不能从缸底或侧面投喂。
export function openingHit(
  camera: THREE.Camera,
  rect: DOMRect,
  pointer: { clientX: number; clientY: number } | null,
) {
  if (!pointer || camera.position.y <= RIM) return null
  const x = ((pointer.clientX - rect.left) / rect.width) * 2 - 1
  const y = 1 - ((pointer.clientY - rect.top) / rect.height) * 2
  if (Math.abs(x) > 1 || Math.abs(y) > 1) return null
  // 投喂期间每次指针移动都会调用，射线、平面和落点全部复用。
  raycaster.setFromCamera({ x, y } as THREE.Vector2, camera)
  const hit = raycaster.ray.intersectPlane(rimPlane, hitPoint)
  if (!hit || Math.abs(hit.x) >= W || Math.abs(hit.z) >= D) return null
  return hit
}

// 用同一个模拟时钟推进重力下落、入水和水下行为。生命期和吸水时间从入水开始计算。
const gravity = 9.81 * 4 // 每米 4 个场景单位
export function release(batch: Pellet[], origin: THREE.Vector3): AirborneDrop[] {
  const duration = Math.sqrt((2 * (origin.y - H)) / gravity)
  return batch.map((pellet, i) => ({
    pellet,
    origin: origin.clone(),
    duration,
    elapsed: -0.048 * i,
    position: origin.clone(),
  }))
}

export function fall(drop: AirborneDrop, dt: number) {
  drop.elapsed += dt
  if (drop.elapsed < 0) return false
  const { pellet, origin, duration, position } = drop
  const t = Math.min(1, drop.elapsed / duration)
  position.set(
    THREE.MathUtils.lerp(origin.x, pellet.x, t),
    THREE.MathUtils.lerp(origin.y, H, t * t),
    THREE.MathUtils.lerp(origin.z, pellet.z, t),
  )
  return t === 1
}
