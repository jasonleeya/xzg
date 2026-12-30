import * as T from 'three'
import { W, D, H, RIM } from '../water/optics.js'

// 对准缸口所在平面。即使视线能穿过侧壁看到水，也不能从缸底或侧面投喂。
export function openingHit(camera, rect, pointer) {
  if (!pointer || camera.position.y <= RIM) return null
  const x = ((pointer.clientX - rect.left) / rect.width) * 2 - 1
  const y = 1 - ((pointer.clientY - rect.top) / rect.height) * 2
  if (Math.abs(x) > 1 || Math.abs(y) > 1) return null
  const ray = new T.Raycaster()
  ray.setFromCamera({ x, y }, camera)
  const hit = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -RIM), new T.Vector3())
  if (!hit || Math.abs(hit.x) >= W || Math.abs(hit.z) >= D) return null
  return hit
}

// 用同一个模拟时钟推进重力下落、入水和水下行为。生命期和吸水时间从入水开始计算。
const gravity = 9.81 * 4 // 每米 4 个场景单位
export function release(batch, origin) {
  const duration = Math.sqrt((2 * (origin.y - H)) / gravity)
  return batch.map((pellet, i) => ({
    pellet,
    origin: origin.clone(),
    duration,
    elapsed: -0.048 * i,
    position: origin.clone(),
  }))
}

export function fall(drop, dt) {
  drop.elapsed += dt
  if (drop.elapsed < 0) return false
  const { pellet, origin, duration, position } = drop
  const t = Math.min(1, drop.elapsed / duration)
  position.set(
    T.MathUtils.lerp(origin.x, pellet.x, t),
    T.MathUtils.lerp(origin.y, H, t * t),
    T.MathUtils.lerp(origin.z, pellet.z, t),
  )
  return t === 1
}
