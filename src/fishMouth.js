import { Euler, Quaternion, Vector3 } from 'three'

// 生成鱼体和判定接触使用同一对嘴唇。模型局部坐标以 +X 为前方。
export const lips = [
  { center: new Vector3(0.457, -0.008, 0), radius: new Vector3(0.016, 0.011, 0.038) },
  { center: new Vector3(0.459, 0.003, 0), radius: new Vector3(0.012, 0.011, 0.032) },
]

export function faceRotation(f, rotation) {
  return rotation.set(0.062 * (f.turn ?? 0), -f.yaw, f.pitch, 'YZX')
}

// 鱼头位于弯曲区之前，只需要同步 materials.js 里整条鱼的横向摆动。
const sway = (f) => 0.009 * Math.sin((f.phase ?? 0) + 1)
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
  for (const lip of lips) {
    const x = (point.x - lip.center.x * f.size) / (lip.radius.x * f.size + radius)
    const y = (point.y - lip.center.y * f.size) / (lip.radius.y * f.size + radius)
    const z = point.z / (lip.radius.z * f.size + radius)
    if (x * x + y * y + z * z <= 1) return true
  }
  return false
}
