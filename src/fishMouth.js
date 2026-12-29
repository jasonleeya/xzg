import { Euler, Quaternion, Vector3 } from 'three'

// 生成鱼体和判定接触使用同一对嘴唇。模型局部坐标以 +X 为前方。
export const lips = [
  { center: new Vector3(0.457, -0.008, 0), radius: new Vector3(0.016, 0.011, 0.038) },
  { center: new Vector3(0.459, 0.003, 0), radius: new Vector3(0.012, 0.011, 0.032) },
]

export function faceRotation(f, rotation) {
  return rotation.set(0.062 * (f.turn ?? 0), -f.yaw, f.pitch, 'YZX')
}

// 鱼头位于弯曲区之前。骨骼动画和进食判定共用横向位移，与 materials.js 的程序鱼一致。
export const sway = (f) => 0.009 * Math.sin((f.phase ?? 0) + 1)
const rotation = new Euler()
const orientation = new Quaternion()
const point = new Vector3()

export function mouth(f) {
  return new Vector3(0.467, -0.0025, sway(f))
    .multiplyScalar(f.size)
    .applyEuler(faceRotation(f, rotation))
    .add(f)
}

export function touchesLips(f, pellet, radius) {
  // 把颗粒转入鱼身坐标，分别检查上下唇，避免从脸颊、头顶或嘴前方隔空吞食。
  orientation.setFromEuler(faceRotation(f, rotation)).invert()
  point.subVectors(pellet, f).applyQuaternion(orientation)
  point.z -= sway(f) * f.size
  // 贴底颗粒会被砂面遮住一部分，给鱼唇留出很小的接触余量，避免鱼已经
  // 俯身贴近却因颗粒中心略低而反复绕圈。水中颗粒仍使用严格的原半径。
  const biteRadius = radius + (pellet.state === 'resting' ? 0.018 : 0)
  for (const lip of lips) {
    const x =
      (point.x - lip.center.x * f.size - (f.biteStretch ?? 0) * f.size) /
      (lip.radius.x * f.size + biteRadius)
    const y = (point.y - lip.center.y * f.size) / (lip.radius.y * f.size + biteRadius)
    const z = point.z / (lip.radius.z * f.size + biteRadius)
    if (x * x + y * y + z * z <= 1) return true
  }
  // 啄食时只沿鱼嘴前方扩大接触窗口。这样鱼嘴可以略微进入砂面或石面，
  // 但鱼粮在脸颊侧面、鱼尾方向仍不能被吞下。
  const stretch = (f.biteStretch ?? 0) * f.size
  const mouthDx = point.x - 0.467 * f.size - stretch
  const mouthDy = point.y + 0.0025 * f.size
  const mouthDz = point.z
  if ((f.peck ?? 0) > 0.12) {
    const depth = pellet.state === 'resting' ? 0.16 : 0.08
    if (mouthDx > -0.03 && mouthDx < depth && Math.abs(mouthDy) < 0.075 && Math.abs(mouthDz) < 0.035)
      return true
  }
  // 砂面或石面会把颗粒中心压低，严格椭球可能让鱼已经贴到嘴边仍然
  // 吃不到。只对已经落稳的颗粒使用这一小段三维接触窗口，水中颗粒
  // 继续使用上面的严格唇形判定。
  if (pellet.state === 'resting' && mouth(f).distanceTo(pellet) <= 0.11) return true
  return false
}
