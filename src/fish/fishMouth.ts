import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import type { Swimmer } from './swimming.ts'
import type { Pellet } from './feeding.ts'

// 生成鱼体和判定接触使用同一对嘴唇。模型局部坐标以 +X 为前方。
// 程序鱼几何（fish.js 的 fishBody）直接用这两个椭球画嘴唇，
// 吞食判定也用它们，保证"看到的嘴"和"能吃到粮的嘴"完全一致。
export const lips = [
  { center: new Vector3(0.457, -0.008, 0), radius: new Vector3(0.016, 0.011, 0.038) },
  { center: new Vector3(0.459, 0.003, 0), radius: new Vector3(0.012, 0.011, 0.032) },
]

// 鱼的朝向由三个角合成：yaw 水平航向、pitch 俯仰、turn 弯身带来的轻微滚转。
// YZX 顺序保证先俯仰再弯身，视觉与判定一致。
export function faceRotation(fish: Swimmer, rotation: Euler) {
  return rotation.set(0.062 * (fish.turn ?? 0), -fish.yaw, fish.pitch, 'YZX')
}

// 鱼头位于弯曲区之前。骨骼动画和进食判定共用横向位移，与 materials.js 的程序鱼一致。
export const sway = (fish: Swimmer) => 0.009 * Math.sin((fish.phase ?? 0) + 1)

// 只由成功摄食驱动。先快速张开，颗粒被吸入时达到峰值，再缓慢收唇。
export function koiOpening(fish: Swimmer) {
  const t = fish.biteProgress
  if (t == null) return 0
  return MathUtils.smoothstep(t, 0, 0.28) * (1 - MathUtils.smoothstep(t, 0.45, 1))
}
const rotation = new Euler()
const orientation = new Quaternion()
const point = new Vector3()

// 嘴尖的世界坐标。局部 (0.467, -0.0025, sway) 乘体型后随鱼身旋转平移。
// 复用的嘴尖坐标。所有调用方都在下一次调用前读完，不持有引用。
const mouthPoint = new Vector3()
export function mouth(fish: Swimmer, out: Vector3 = mouthPoint) {
  return out
    .set(0.467, -0.0025, sway(fish))
    .multiplyScalar(fish.size)
    .applyEuler(faceRotation(fish, rotation))
    .add(fish)
}

export function touchesLips(fish: Swimmer, pellet: Pellet, radius: number) {
  // 把颗粒转入鱼身坐标，分别检查上下唇，避免从脸颊、头顶或嘴前方隔空吞食。
  orientation.setFromEuler(faceRotation(fish, rotation)).invert()
  point.subVectors(pellet, fish).applyQuaternion(orientation)
  point.z -= sway(fish) * fish.size
  // 贴底颗粒会被砂面遮住一部分，给鱼唇留出很小的接触余量，避免鱼已经
  // 俯身贴近却因颗粒中心略低而反复绕圈。水中颗粒仍使用严格的原半径。
  const biteRadius = radius + (pellet.state === 'resting' ? 0.018 : 0)
  for (const lip of lips) {
    const x =
      (point.x - lip.center.x * fish.size - (fish.biteStretch ?? 0) * fish.size) /
      (lip.radius.x * fish.size + biteRadius)
    const y = (point.y - lip.center.y * fish.size) / (lip.radius.y * fish.size + biteRadius)
    const z = point.z / (lip.radius.z * fish.size + biteRadius)
    if (x * x + y * y + z * z <= 1) return true
  }
  // 啄食时只沿鱼嘴前方扩大接触窗口。这样鱼嘴可以略微进入砂面或石面，
  // 但鱼粮在脸颊侧面、鱼尾方向仍不能被吞下。
  const stretch = (fish.biteStretch ?? 0) * fish.size
  const mouthDx = point.x - 0.467 * fish.size - stretch
  const mouthDy = point.y + 0.0025 * fish.size
  const mouthDz = point.z
  // 锦鲤张口时两唇之间也可进食。椭球随个体尺寸缩放，限制在吻部。
  if (fish.id === 'koi' && fish.meal === pellet) {
    const dx = (point.x - 0.467 * fish.size) / (radius + 0.049 * fish.size)
    const dy = mouthDy / (radius + 0.049 * fish.size)
    const dz = mouthDz / (radius + 0.06 * fish.size)
    if (dx * dx + dy * dy + dz * dz <= 1) return true
  }
  if ((fish.peck ?? 0) > 0.12) {
    const depth = pellet.state === 'resting' ? 0.16 : 0.08
    if (mouthDx > -0.03 && mouthDx < depth && Math.abs(mouthDy) < 0.075 && Math.abs(mouthDz) < 0.035)
      return true
  }
  // 砂面或石面会把颗粒中心压低，严格椭球可能让鱼已经贴到嘴边仍然
  // 吃不到。只对已经落稳的颗粒使用这一小段三维接触窗口，水中颗粒
  // 继续使用上面的严格唇形判定。
  if (pellet.state === 'resting' && mouth(fish).distanceTo(pellet) <= 0.11) return true
  return false
}
