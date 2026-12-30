import { CatmullRomCurve3 } from 'three'
import { V, rnd, mul } from '../geometry.ts'
import { baseHeight } from '../editor/terrain.ts'

// 四种主干的控制点均以根部为局部原点。细枝沿主干分叉并逐渐收尖。
const trunks = [
  [
    [0, 0, 0],
    [0.1, 0.11, 0.01],
    [0.29, 0.16, -0.05],
    [0.51, 0.14, 0.03],
    [0.73, 0.24, 0.02],
  ],
  [
    [0, 0, 0],
    [0.08, 0.18, 0.03],
    [-0.03, 0.41, 0.09],
    [0.07, 0.58, 0.05],
    [0.16, 0.81, -0.06],
  ],
  [
    [0, 0, 0],
    [-0.08, 0.14, 0.03],
    [-0.12, 0.31, 0],
    [-0.04, 0.5, -0.06],
    [-0.07, 0.58, -0.08],
  ],
  [
    [0, 0, 0],
    [0.09, 0.24, -0.06],
    [0.32, 0.37, -0.03],
    [0.59, 0.25, 0.04],
    [0.69, -0.04, 0.01],
  ],
]
export function driftwood(batch, { x, z, size, variant = 0 }) {
  batch.anchor(x, z)
  const y = baseHeight(x, z) - 0.025
  const wood = variant === 2 ? [0.44, 0.249, 0.128] : [0.57, 0.33, 0.165]
  function branch(points, radius, end, segments, detail) {
    const path = new CatmullRomCurve3(points)
    const { normals, binormals } = path.computeFrenetFrames(segments, false)
    const phase = rnd(0, 6)
    const color = mul(wood, rnd(0.78, 1.15))
    batch.grid(detail, segments, (u, v, i, j) => {
      const a = u * 2 * Math.PI
      const r =
        (radius * (1 - v) ** 1.36 + end * v) *
        (1 +
          0.105 * Math.sin(5 * a + phase + v * 5) +
          0.067 * Math.cos(8 * a - v * 8) +
          0.04 * Math.sin(3 * a + v * 21))
      const p = path.getPointAt(v)
      p.addScaledVector(normals[j], r * Math.cos(a))
      p.addScaledVector(binormals[j], r * Math.sin(a))
      p.multiplyScalar(size).add(V(x, y, z))
      batch.vertex(p, color, 8, 0.84 + 0.22 * v + 0.14 * Math.cos(7 * a + phase + v * 4), u, v)
    })
    return path
  }
  const upright = variant === 1 || variant === 2
  const girth = [0.117, 0.09, 0.18, 0.106][variant]
  const trunk = branch(
    trunks[variant].map((p) => V(...p)),
    girth,
    variant === 3 ? 0.027 : 0.003,
    32,
    22,
  )
  for (let i = 0; i < 8; i++) {
    const a = 2.4 * i,
      dx = Math.cos(a),
      dz = Math.sin(a)
    const length = rnd(0.17, 0.39)
    branch(
      [
        trunk.getPointAt(0.145),
        V(dx * 0.11, 0.095, dz * 0.11),
        V(dx * length * 0.74, 0.043, dz * length * 0.71),
        V(dx * length, -0.034, dz * length),
      ],
      girth * 0.59,
      0.003,
      13,
      11,
    )
  }
  const forks = [6, 10, 4, 5][variant]
  for (let i = 0; i < forks; i++) {
    const t = 0.2 + (0.65 * i) / forks
    const p = trunk.getPointAt(t),
      sign = i % 2 ? 1 : -1
    const d = V(
      upright ? sign * rnd(0.1, 0.31) : rnd(0.08, 0.19),
      rnd(0.07, variant === 1 ? 0.32 : 0.22),
      rnd(0.06, 0.23) * sign,
    )
    const q = p.clone().addScaledVector(d, 0.53)
    q.y -= 0.044
    const tip = p.clone().add(d)
    const twig = tip.clone().add(V(0.042, 0.112, -0.044))
    branch([p, q, tip, twig], girth * (0.46 - 0.25 * t), 0.002, 14, 10)
    branch(
      [q, tip.clone().add(V(-0.01, 0.01, 0.037)), tip.clone().add(V(-0.055, 0.093, 0.07))],
      0.014,
      0.001,
      7,
      7,
    )
  }
}
