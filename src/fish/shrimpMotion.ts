import { Bone, Euler, Object3D, Quaternion, Vector3 } from 'three'

/** clock 秒，stride 为步态弧度，其余输入为 0 到 1 的连续权重。 */
export interface ShrimpPose {
  clock: number
  stride: number
  walk: number
  swim: number
  hold: number
  foodScale?: number
  eat: number
  graze: number
  groom: number
  curl: number
}

const { PI, sin, cos, sqrt, min, max } = Math
const turn = 2 * PI
// 模型长 32 mm。将设计图坐标换到局部 +X 朝前、+Y 朝上的空间。
const units = 930 / 0.032
const point = (x: number, y: number, z: number) => new Vector3(x - 570, 680 - y, z)
function ease(x: number) {
  x = min(1, max(0, x))
  return x * x * (3 - 2 * x)
}

type Link = {
  bone: Bone
  origin: Vector3
  axes: Quaternion
  inverseParent: Quaternion
}

/** 给每只虾的独立 SkeletonUtils.clone 创建一次。仅写骨骼，不改变外层坐标、材质或时钟。 */
export function createShrimpMotion(root: Object3D): (pose: ShrimpPose) => void {
  const links = new Map<string, Link>()
  root.traverse((bone) => {
    if (!(bone as Bone).isBone || !bone.name.startsWith('SR_')) return
    const parent = links.get(bone.parent?.name ?? '')
    const base = parent ? parent.axes.clone() : new Quaternion()
    const origin = bone.position.clone().multiplyScalar(units).applyQuaternion(base)
    if (parent) origin.add(parent.origin)
    links.set(bone.name, {
      bone: bone as Bone,
      origin,
      axes: base.clone().multiply(bone.quaternion).normalize(),
      inverseParent: base.invert(),
    })
  })
  function joint(name: string): Link {
    const link = links.get('SR_' + name)
    if (!link) throw Error('Missing shrimp joint SR_' + name)
    return link
  }
  const euler = new Euler()
  const rotation = new Quaternion(),
    relative = new Quaternion()
  // 在绑定姿势的统一坐标系中旋转，保留各骨骼的本地 roll。
  function apply(link: Link, q: Quaternion) {
    link.bone.quaternion.copy(link.inverseParent).multiply(q).multiply(link.axes)
  }
  function bend(link: Link, x: number, y: number, z: number) {
    apply(link, rotation.setFromEuler(euler.set(x, y, z, 'ZYX')))
  }
  function counter(link: Link, parent: Quaternion, q: Quaternion) {
    apply(link, relative.copy(parent).invert().multiply(q))
  }
  const body = joint('Body'),
    tail = joint('Fan')
  const abdomen = Array.from({ length: 6 }, (_, i) => joint('Ab' + (i + 1)))
  const bodyQ = new Quaternion(),
    bodyInv = new Quaternion()
  const upperQ = new Quaternion(),
    lowerQ = new Quaternion(),
    shoulderQ = new Quaternion()
  const goal = new Vector3(),
    origin = new Vector3(),
    axis = new Vector3(),
    knee = new Vector3()
  const digit = new Vector3(),
    digitQ = new Quaternion(),
    temp = new Vector3()
  function inBody(p: Vector3) {
    return p.sub(body.origin).applyQuaternion(bodyInv).add(body.origin)
  }
  function segment(a: Link, b: Link, tip: Vector3) {
    const first = b.origin.clone().sub(a.origin)
    const second = tip.clone().sub(b.origin)
    const l1 = first.length(),
      l2 = second.length()
    const ref = tip.clone().sub(a.origin).normalize()
    const pole = first.clone().addScaledVector(ref, -first.dot(ref)).normalize()
    return { a, b, tip, pole, l1, l2, first: first.normalize(), second: second.normalize() }
  }
  // 解析双骨 IK。弯曲面由原始膝关节确定，足尖沿地面支撑，再抬起向前摆。
  function solve(l: ReturnType<typeof segment>, parent: Quaternion | null) {
    axis.subVectors(goal, origin)
    const d0 = axis.length()
    axis.multiplyScalar(1 / max(0.0001, d0))
    const d = max(Math.abs(l.l1 - l.l2) + 0.02, min(l.l1 + l.l2 - 0.02, d0))
    const h = (d * d + l.l1 * l.l1 - l.l2 * l.l2) / (2 * d)
    knee.copy(l.pole).addScaledVector(axis, -axis.dot(l.pole))
    knee.setLength(sqrt(max(0, l.l1 * l.l1 - h * h))).addScaledVector(axis, h)
    temp.copy(axis).multiplyScalar(d).sub(knee).normalize()
    upperQ.setFromUnitVectors(l.first, knee.normalize())
    lowerQ.setFromUnitVectors(l.second, temp)
    if (parent) counter(l.a, parent, upperQ)
    else apply(l.a, upperQ)
    counter(l.b, upperQ, lowerQ)
  }
  const sides = ['R', 'L'].map((suffix, index) => {
    const s = index ? -1 : 1
    const antennule = 'A1' + suffix,
      antenna = 'A2' + suffix
    return {
      s,
      phase: index * PI,
      fan: joint('Fan' + suffix),
      short: [
        joint(antennule),
        joint(antennule + 'i'),
        joint(antennule + 'it'),
        joint(antennule + 'o'),
        joint(antennule + 'ot'),
      ],
      long: [joint(antenna), joint(antenna + '0'), joint(antenna + '1'), joint(antenna + '2')],
      mouth: [1, 2, 3].map((i) => joint('M' + i + suffix)),
      paddles: [1, 2, 3, 4, 5].map((i) => {
        const n = 'S' + i + suffix
        return [joint(n), joint(n + 'p')]
      }),
      legs: [3, 4, 5].map((i, j) => {
        const n = 'P' + i + suffix
        const foot = point([942, 752, 479][j] + index * [-57, -40, 49][j], 679, s * [165, 182, 173][j])
        return segment(joint(n + 'a'), joint(n + 'b'), foot)
      }),
      hands: [1, 2].map((i) => {
        const n = 'P' + i + suffix
        const jaws = [joint(n + 'j0'), joint(n + 'j1')]
        const reach = segment(joint(n + 'b'), joint(n + 'c'), jaws[0].origin)
        return {
          shoulder: joint(n + 'a'),
          reach,
          jaws,
          down: new Vector3(i === 1 ? -0.17 : -0.28, -0.97, -s * 0.12).normalize(),
        }
      }),
    }
  })
  return ({ clock: t, stride, walk, swim, hold, foodScale = 1, eat, graze, groom, curl }) => {
    const moving = walk * (1 - swim)
    const clasp = max(hold, eat)
    const scrub = graze * (1 - clasp)
    const clean = groom * (1 - clasp) * (1 - scrub)
    const forage = max(scrub, eat)
    const beat = t * 6.9
    const pitch =
      -0.138 * scrub -
      0.02 * eat +
      0.006 * sin(beat * 2) * forage +
      0.006 * sin(2 * stride) * moving +
      0.017 * sin(8 * t) * swim
    bodyQ.setFromEuler(euler.set(0.005 * moving * sin(stride), 0, pitch, 'ZYX'))
    bodyInv.copy(bodyQ).invert()
    apply(body, bodyQ)
    // 腹节依次屈伸，贴底收腹幅度受地面限制，离底后才完整弹尾。
    for (let i = 0; i < 6; i++) {
      const lag = i * 0.53
      bend(
        abdomen[i],
        0,
        (0.004 + 0.014 * swim) * sin(4.7 * t - lag),
        (0.005 + 0.026 * swim) * sin(9.5 * t - lag) + (0.052 + 0.155 * swim) * curl * (0.7 + 0.094 * i),
      )
    }
    bend(tail, 0, 0.028 * sin(4 * t), 0.05 * sin(7.6 * t - 3.2) + 0.16 * curl)
    for (let side = 0; side < 2; side++) {
      const h = sides[side],
        s = h.s,
        ph = h.phase
      const touch = sin(2.8 * t + ph + 0.65 * sin(0.72 * t))
      const probe = sin(4.3 * t - 0.55 + s * 0.7)
      const brush = clean * (0.5 + 0.5 * sin(5.8 * t + ph))
      bend(
        h.fan,
        s * 0.08 * sin(6.1 * t),
        s * (0.075 * sin(4.5 * t) + 0.095 * swim - 0.23 * curl),
        0.07 * probe,
      )
      // 第一触角两条鞭丝独立试探，第二触角沿三节传递摆动。
      bend(h.short[0], 0, -0.072 * s * touch, 0.067 * probe - 0.105 * brush)
      bend(h.short[1], 0, -0.15 * s * probe, 0.13 * touch)
      bend(h.short[2], 0, 0.13 * s * touch, 0.12 * sin(3.6 * t + ph))
      bend(h.short[3], 0.12 * s * touch, -0.16 * s * touch, -0.12 * probe)
      bend(h.short[4], 0, 0.105 * s * probe, 0.14 * sin(4.2 * t + s))
      bend(h.long[0], 0, -0.085 * s * touch, 0.055 * probe + 0.19 * scrub - 0.24 * brush)
      for (let k = 1; k <= 3; k++) {
        bend(
          h.long[k],
          -0.048 * s * sin(2.7 * t + s - k * 0.56),
          -s * (0.143 * sin(3.4 * t + ph - k * 0.68) + 0.085 * swim),
          0.082 * sin(3.8 * t + s - k * 0.65) + (k === 1 ? 0.2 + 0.125 * scrub + 0.36 * brush : 0),
        )
      }
      for (let k = 0; k < 3; k++) {
        const p = t * 28 + ph - k * 1.2
        bend(h.mouth[k], 0, -0.09 * s * sin(p), (0.07 + 0.22 * forage) * cos(p) - 0.11 * forage)
      }
      // 左右近同步，后排领先前排。每片泳肢在回程时折拢。
      for (let k = 0; k < 5; k++) {
        const wave = s * 0.11 + k * 0.86
        const a = (0.12 + 0.055 * moving) * sin(13.4 * t + wave) + 0.34 * swim * sin(35 * t + wave)
        const f = 0.11 * sin(13.4 * t + wave - 0.94) + 0.25 * swim * sin(35 * t + wave - 0.94)
        bend(h.paddles[k][0], -s * (0.027 + 0.08 * swim), 0, a)
        bend(h.paddles[k][1], s * (0.062 + 0.15 * swim) * cos(13.4 * t + wave), 0, f)
      }
      for (let k = 0; k < 3; k++) {
        const leg = h.legs[k]
        const u = (stride + ph + k * PI + 0.11 * k) / turn
        const cycle = u - Math.floor(u)
        const swing = max(0, (cycle - 0.54) / 0.46)
        const step = cycle < 0.54 ? 1 - (2 * cycle) / 0.54 : -cos(PI * swing)
        const lift = sin(PI * swing) ** 2
        goal.copy(leg.tip)
        goal.x += moving * (step * 40 + (k - 1) * 13 + (k === 2 ? 17 : 0))
        goal.y += moving * lift * 40
        goal.z += s * moving * (lift * 10 - 5)
        inBody(goal)
        temp.copy(leg.tip)
        temp.x -= 85 + k * 13
        temp.y += 111 + 13 * sin(11 * t + k + ph)
        temp.z *= 0.64
        goal.lerp(temp, swim)
        origin.copy(leg.a.origin)
        solve(leg, null)
      }
      for (let k = 0; k < 2; k++) {
        const hand = h.hands[k],
          l = hand.reach
        const pulse = beat + ph + k * PI * 0.5
        const nibble = ease((sin(pulse) - 0.12) * 1.2)
        const transfer = nibble * forage
        const sweep = sin(pulse - 1.6)
        // 以刷毛接触点为目标。两对小钳交替夹取、送向口器和松开。
        const restDip = 13 * sin(4 * t + ph + k) + moving * 14 * cos(stride + ph + k)
        goal.copy(l.tip).addScaledVector(hand.down, 37)
        goal.y += restDip
        goal.x += 12 * cos(3.7 * t + ph + k)
        const yaw = k === 0 ? -0.17 : -0.28
        let angle = yaw,
          lateral = 0.12
        if (clasp > 0) {
          // 以 (.012, .0043, 0) 为中心、半径 2.4 mm 的食团。
          const lift = 0.00045 * units * eat * sin(13 * t)
          temp.set(
            349 - lift + (k ? -7 : 19) * foodScale,
            125 + lift + (k ? -26 : 34) * foodScale,
            s * (k ? 66 : 59) * foodScale,
          )
          temp.x += 4 * sweep * eat * foodScale
          goal.lerp(temp, clasp)
          angle += (-0.64 - yaw) * clasp
          lateral += 0.43 * clasp
        }
        if (scrub > 0) {
          temp.set((k ? 287 : 303) + sweep * 18, 8.5 + 3 * cos(pulse), s * (k ? 68 : 39))
          inBody(temp)
          goal.lerp(temp, scrub)
          lateral += 0.13 * scrub
        }
        if (transfer > 0) {
          temp.set(k ? 334 : 322, k ? 229 : 237, s * (k ? 21 : 14))
          goal.lerp(temp, transfer)
          goal.z += s * sin(PI * nibble) * eat * (k ? 27 : 14)
          angle += (-2.27 - angle) * transfer
          lateral += (0.36 - lateral) * transfer
        }
        if (clean > 0) {
          const arc = 0.5 + 0.5 * sin(5.8 * t + ph - k * 1.5)
          temp.set(
            k ? 296 + arc * 45 : 350 + arc * 44,
            k ? 163 + arc * 53 : 232 + arc * 39,
            s * (k ? 62 : 59),
          )
          goal.lerp(temp, clean)
          angle += ((k ? -1.26 : -2.15) - angle) * clean
          lateral += 0.24 * clean
        }
        if (swim > 0) {
          temp.copy(l.tip)
          temp.x -= 58
          temp.y += 15
          temp.z *= 0.8
          goal.lerp(temp, swim * (1 - clasp))
          angle += (-1.12 - angle) * swim * (1 - clasp)
        }
        digit.set(sin(angle) * cos(lateral), -cos(angle) * cos(lateral), -s * sin(lateral))
        goal.addScaledVector(digit, -37)
        shoulderQ.setFromEuler(
          euler.set(-s * 0.16 * transfer, 0, -0.26 * scrub * (1 - transfer) + 0.18 * transfer, 'ZYX'),
        )
        apply(hand.shoulder, shoulderQ)
        origin
          .copy(l.a.origin)
          .sub(hand.shoulder.origin)
          .applyQuaternion(shoulderQ)
          .add(hand.shoulder.origin)
        solve(l, shoulderQ)
        digitQ.setFromUnitVectors(hand.down, digit)
        const gap = 0.024 + 0.09 * (1 + sin(pulse - 0.95)) * (forage + clean) + 0.019 * sin(5 * t + ph)
        for (let j = 0; j < 2; j++) {
          rotation.setFromEuler(euler.set(0, 0, (2 * j - 1) * gap)).premultiply(digitQ)
          counter(hand.jaws[j], lowerQ, rotation)
        }
      }
    }
  }
}
