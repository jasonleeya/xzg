import { CatmullRomCurve3, Quaternion, type Vector3 } from 'three'
import { V, rnd, mul, type Batch } from '../geometry.ts'
import { baseHeight } from '../editor/terrain.ts'
import { scenery } from '../config/scenery.ts'

const { abs, cos, sin, PI, min, max, exp } = Math
const tau = 2 * PI
type Growth = 'trunk' | 'bough' | 'twig' | 'root' | 'fiber'
type Placement = { x: number; z: number; size: number; variant?: number }

// 内侧转弯时，宽截面不能挤过相邻截面。按弧长取样，再平滑传递截面方向。
function sweep(path: CatmullRomCurve3, rows: number, radius: number) {
  path.arcLengthDivisions = rows * 4
  const points = path.getSpacedPoints(rows)
  const span = min(5, max(1, Math.ceil((radius * rows) / path.getLength())))
  let normal = V()
  const previous = V(),
    rotation = new Quaternion()
  const frames = points.map((p, j) => {
    const a = points[max(0, j - span)]
    const b = points[min(rows, j + span)]
    const tangent = b.clone().sub(a).normalize()
    // 将环向接缝留在背面，后续截面只随切线转动，避免陡弯处木纹突然翻转。
    if (!j) {
      normal = abs(tangent.y) > 0.86 ? V(0, 0, -1) : V(0, -1, 0)
      normal.addScaledVector(tangent, -normal.dot(tangent)).normalize()
    } else normal = normal.clone().applyQuaternion(rotation.setFromUnitVectors(previous, tangent))
    previous.copy(tangent)
    const binormal = V().crossVectors(tangent, normal).normalize()
    return { p, tangent, normal, binormal, safe: Infinity }
  })
  // 曲率大的窄弯内侧不能比弯曲半径更厚。由相邻截面夹角估计这一段的安全半径。
  const axis = V(),
    delta = V()
  for (let j = 1; j < frames.length; j++) {
    const a = frames[j - 1],
      b = frames[j]
    const sine = axis.crossVectors(a.tangent, b.tangent).length()
    if (sine < 0.001) continue
    delta.subVectors(b.p, a.p)
    const limit = (0.84 * max(0.001, min(delta.dot(a.tangent), delta.dot(b.tangent)))) / sine
    a.safe = min(a.safe, limit)
    b.safe = min(b.safe, limit)
  }
  return frames
}

export function driftwood(batch: Batch, { x, z, size, variant = 0 }: Placement) {
  batch.anchor(x, z)
  const origin = V(x, baseHeight(x, z) - 0.025, z)
  const { color, trunk, radius, tipRadius, upright, forks, branchRise } = scenery.wood[variant]
  const antler = variant === 1,
    stump = variant === 2,
    arch = variant === 3
  const whorls = Array.from({ length: forks }, (_, i) => 0.19 + (0.655 * (i + rnd(0.03, 0.71))) / forks)
  const twist = rnd(-PI, PI)

  // 环绕方向 u 与纹理首尾相接，v 沿枝条弧长递增。主干始终排第一，供虾沿面取路。
  function limb(
    points: Vector3[],
    r0: number,
    r1: number,
    rows: number,
    sides: number,
    type: Growth,
    broken = false,
  ) {
    const path = new CatmullRomCurve3(points)
    const frames = sweep(path, rows, r0)
    const main = type === 'trunk'
    const root = type === 'root' || type === 'fiber'
    const fine = type === 'fiber' || type === 'twig'
    const phase = rnd(-PI, PI)
    const shade = mul(color, rnd(0.87, 1.09) * (root ? 0.86 : 1))
    const swirl = rnd(-0.63, 0.63)
    const eccentricity = rnd(0.06, 0.145)
    const start = batch.positions.length / 3
    const toWorld = (q: Vector3) => q.multiplyScalar(size).add(origin)
    const widths: number[] = []
    // 枝节附近的木纤维绕开节眼，在节眼边缘隆起并向中心凹陷。
    const knots = main
      ? whorls.map((t, i) => ({
          t,
          angle: twist + 2.39996 * i,
          width: 0.058 - 0.023 * t,
        }))
      : []
    for (let j = 0; j <= rows; j++) {
      const t = j / rows
      const { p, normal, binormal, tangent, safe } = frames[j]
      const power = main ? (stump ? 0.72 : arch ? 1.05 : 0.93) : root ? 1.22 : fine ? 0.76 : 0.92
      let radiusAt = (r0 - r1) * (1 - t) ** power + r1
      // 枯桩顶部露出折断的心材，拱木远端保留落地的支撑。
      if (main && stump) radiusAt += 0.31 * r0 * t ** 3
      if (main && arch) radiusAt += 0.077 * r0 * t ** 5
      let collar = 1
      if (main) {
        for (const f of whorls) collar += 0.088 * exp(-(((t - f) / 0.037) ** 2))
      } else if (!fine) collar += 0.145 * exp(-((t - 0.13) ** 2) / 0.007)
      radiusAt *= collar * (1 + 0.053 * sin(9 * t + phase) + 0.041 * cos(19 * t - phase))
      radiusAt = min(radiusAt, safe)
      widths.push(radiusAt)
      const grainAngle = phase + swirl * t + 0.081 * sin(5.1 * t + phase)
      const local = knots.filter((k) => abs(k.t - t) < 2.2 * k.width)
      for (let k = 0; k <= sides; k++) {
        const a = k === sides ? 0 : (tau * k) / sides
        let relief = 0,
          displace = 0
        for (const knot of local) {
          const da = a - knot.angle
          const d2 = ((t - knot.t) / knot.width) ** 2 + 9 * (1 - cos(da))
          relief += 0.082 * exp(-((d2 - 1) ** 2) * 1.65) - 0.13 * exp(-d2 * 4)
          displace += 0.76 * sin(da) * exp(-d2 * 0.68)
        }
        const theta = a + grainAngle + displace
        // 纵向沟槽在根部更深，近端的厚节与远端的磨损沿同一纤维逐渐过渡。
        const flutes =
          cos(5 * theta + 0.37 * sin(3 * t + phase)) * 0.078 + sin(3 * theta - 0.55 * t) * 0.065
        const split = max(0, cos(3 * theta + 0.66 * sin(4 * t))) ** 7
        const groove = max(0, cos(2 * theta + 0.3 * t + phase)) ** 12
        const rough = fine
          ? 0.04 * cos(3 * theta)
          : flutes -
            0.093 * split +
            (main
              ? 0.046 * sin(9 * theta + 3 * t) +
                0.026 * cos(7 * theta - 16 * t + phase) -
                0.109 * groove * (0.76 + 0.24 * cos(8 * t + phase))
              : 0)
        const r = min(
          safe,
          radiusAt * (1 + eccentricity * cos(2 * a + phase + t * 0.74) + rough + relief),
        )
        const q = p
          .clone()
          .addScaledVector(normal, r * cos(a))
          .addScaledVector(binormal, r * sin(a))
        if (j === rows && broken) {
          const chip =
            0.2 * sin(3 * a + phase) + 0.19 * sin(a + phase) - 0.45 * split + 0.08 * cos(7 * a)
          q.addScaledVector(tangent, chip * min(r, (path.getLength() / rows) * 0.76))
        }
        const ambient =
          0.89 +
          0.14 * t +
          0.65 * rough -
          0.107 * split +
          0.044 * sin(4 * theta + t) -
          (root ? 0.085 : 0)
        const id = batch.vertex(toWorld(q), shade, 8, ambient + relief * 0.8, k / sides, t)
        if (j < rows && k < sides) batch.quad(id, sides + 1)
      }
    }
    // 端面独立展 UV，负 v 表示横断纹。复制外圈以保留树皮和折面间的硬边。
    function cap(end: boolean) {
      const j = end ? rows : 0,
        frame = frames[j],
        r = widths[j]
      const cut = end && broken
      const offset = start + j * (sides + 1)
      const ring = batch.positions.length / 3
      const center = toWorld(frame.p.clone())
      const core = mul(shade, cut ? 1.14 : 0.87)
      const outer = (i: number) => V().fromArray(batch.positions, (offset + i) * 3)
      for (let i = 0; i < sides; i++) {
        const a = (tau * i) / sides
        batch.vertex(outer(i), core, 8, cut ? 1.12 : 0.81, 0.5 + 0.48 * cos(a), -0.5 + 0.48 * sin(a))
      }
      let inside = ring
      if (cut) {
        inside = batch.positions.length / 3
        for (let i = 0; i < sides; i++) {
          const a = (tau * i) / sides
          const q = outer(i)
            .lerp(center, 0.39)
            .addScaledVector(frame.tangent, -r * size * (0.11 + 0.046 * cos(a * 3 + phase)))
          batch.vertex(
            q,
            core,
            8,
            0.93 + 0.09 * cos(a * 5 + phase),
            0.5 + 0.2928 * cos(a),
            -0.5 + 0.2928 * sin(a),
          )
          const k = (i + 1) % sides
          batch.indices.push(ring + i, ring + k, inside + i, inside + i, ring + k, inside + k)
        }
        center.addScaledVector(frame.tangent, -r * size * 0.17)
      }
      const hub = batch.vertex(center, core, 8, cut ? 0.74 : 0.81, 0.5, -0.5)
      for (let i = 0; i < sides; i++) {
        const a = inside + i,
          b = inside + ((i + 1) % sides)
        if (end) batch.indices.push(a, b, hub)
        else batch.indices.push(b, a, hub)
      }
    }
    cap(false)
    cap(true)
    return path
  }

  const stem = limb(
    trunk.map((p) => V(...p)),
    radius,
    tipRadius,
    35,
    24,
    'trunk',
    stump,
  )
  // 八条根系在不同高度嵌入主干，拱桥末端也扎根，避免支根横填桥洞。
  for (let i = 0; i < 8; i++) {
    const far = arch && i >= 5
    const t = far ? rnd(0.902, 0.963) : rnd(0.076, 0.179)
    const base = stem.getPointAt(t)
    const a = twist + i * 2.39996 + rnd(-0.27, 0.27)
    const out = V(cos(a), 0, sin(a))
    if (arch) out.x = (far ? 1 : -1) * abs(out.x)
    const side = V(-out.z, 0, out.x)
    const length = rnd(0.19, 0.385) * (far ? 0.74 : 1)
    const bend = rnd(-0.28, 0.28) * length
    const rootSize = radius * rnd(0.34, 0.58) * (far ? 0.55 : 1)
    const point = (d: number, offset: number, h: number) => {
      const p = base
        .clone()
        .addScaledVector(out, d * length)
        .addScaledVector(side, offset)
      p.y = h
      return p
    }
    const raised = max(0.062, base.y * 0.76)
    const primary = limb(
      [
        base,
        point(0.25, bend * 0.34, raised + rnd(0.012, 0.047)),
        point(0.52, bend, rnd(0.052, 0.089)),
        point(0.78, bend * 0.38, rnd(0.017, 0.06)),
        point(1, bend * 0.6, -0.041),
      ],
      rootSize,
      0.0023,
      12,
      9,
      'root',
    )
    const t0 = rnd(0.38, 0.65)
    const attachment = primary.getPointAt(t0)
    const offset = (i % 2 ? 1 : -1) * rnd(0.043, 0.115)
    const end = point(0.96, offset, -0.024)
    const mid = attachment
      .clone()
      .lerp(end, 0.52)
      .addScaledVector(side, offset * 0.27)
    mid.y += rnd(0.01, 0.043)
    limb([attachment, mid, end], rootSize * 0.27, 0.0014, 6, 5, 'fiber')
  }

  // 侧枝从主干内发出，接近根部较壮。通过有节的支枝与短断桩打破规则的对称分叉。
  for (let i = 0; i < forks; i++) {
    const t = whorls[i],
      base = stem.getPointAt(t),
      along = stem.getTangentAt(t)
    const sign = i % 2 ? 1 : -1
    const a = twist + 2.39996 * i + rnd(-0.27, 0.27)
    const side = V(cos(a), 0, sin(a))
    const broken = stump ? i % 3 !== 1 : (i + variant) % 5 === 3
    const reach = broken ? rnd(0.52, 0.74) : rnd(0.85, 1.2)
    const d = upright
      ? V(side.x * rnd(0.16, 0.32), rnd(0.07, branchRise), side.z * rnd(0.14, 0.27))
      : V(rnd(-0.072, 0.22), rnd(0.07, branchRise), sign * rnd(0.107, 0.218))
    d.multiplyScalar(reach)
    const tip = base.clone().add(d)
    const bend = V(-d.z, 0, d.x).multiplyScalar(rnd(-0.42, 0.42))
    const shoulder = base
      .clone()
      .addScaledVector(d, 0.25)
      .addScaledVector(along, min(0.055, d.length() * 0.15))
    shoulder.y -= 0.037 * reach
    const elbow = base.clone().addScaledVector(d, 0.64).add(bend)
    elbow.y -= 0.04 * reach
    tip.y += broken ? 0.013 : antler ? 0.091 : 0.032
    // 折断的短枝保留较粗的末端，未折断的枝梢沿弯折方向伸展。
    const extension = tip.clone().addScaledVector(d, 0.21).addScaledVector(bend, -0.42)
    extension.x += rnd(-0.065, 0.065)
    extension.z += rnd(-0.055, 0.055)
    extension.y += antler ? rnd(0.047, 0.119) : rnd(0.018, 0.082)
    const r = radius * (0.43 - 0.245 * t) * rnd(0.77, 1.09)
    const bough = limb(
      broken ? [base, shoulder, elbow, tip] : [base, shoulder, elbow, tip, extension],
      r,
      broken ? r * 0.38 : 0.0022,
      13,
      10,
      'bough',
      broken,
    )
    const node = bough.getPointAt(broken ? 0.39 : rnd(0.35, 0.61))
    const toward = V(-d.z, 0, d.x)
      .normalize()
      .multiplyScalar(sign * rnd(0.053, 0.136))
    const split = (i + 2 * variant) % 3 === 0
    const fork = node.clone().addScaledVector(d, rnd(-0.11, 0.43)).add(toward)
    fork.y += rnd(0.027, 0.111) * (stump ? 0.62 : 1)
    const kink = node.clone().lerp(fork, 0.42).addScaledVector(toward, 0.25)
    kink.y -= rnd(0.002, 0.026)
    const end = fork
      .clone()
      .addScaledVector(d, rnd(0.03, 0.32))
      .addScaledVector(toward, rnd(-0.44, 0.26))
    end.y += rnd(0.024, 0.091)
    limb(
      split ? [node, kink, fork] : [node, kink, fork, end],
      r * 0.44,
      split ? r * 0.14 : 0.0014,
      8,
      7,
      'twig',
      split,
    )
  }
}
