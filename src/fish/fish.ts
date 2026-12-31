import * as THREE from 'three'
import { Batch, V, mix, mul, rnd, rand } from '../geometry.ts'
import { feed } from '../config/game.ts'
import { time, surfaceWake } from '../water/optics.ts'
import { createFeeding, MAX_PELLETS, PELLET_RADIUS, SWALLOW_TIME } from './feeding.ts'
import { faceRotation, lips, mouth } from './fishMouth.ts'
import { species, MAX_LIFE } from '../editor/state.ts'
import { createSwimmer, settle, stepSchool } from './swimming.ts'
import type { Swimmer } from './swimming.ts'
import { addFear, attachFishAttributes } from './fishAttributes.ts'
import { swallowedPosition } from './fishRig.ts'
import { createBoundFish } from './modelRuntime.ts'
import type { BoundFish, FishTemplate } from './modelRuntime.ts'
import type { MaterialSystem } from '../water/materials.ts'
import type { HabitatMap } from '../aquascape/habitat.ts'
import { createShrimp } from './shrimp.ts'

const { sin, cos, pow, PI, abs, max, min, atan2 } = Math
const smooth = (lo: number, hi: number, x: number) => {
  let t = min(1, max(0, (x - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}

// 一条缸内鱼 = 游动模拟状态 + 显示用的网格与模型实例。
export interface Fish extends Swimmer {
  id: string
  ordinal: number
  mesh: THREE.Object3D
  external: BoundFish | null
}

function fishBody(pattern: number, small: boolean) {
  const b = new Batch()
  const cream = [1.025, 0.954, 0.857],
    orange = [1.32, 0.394, 0.052],
    red = [1.18, 0.156, 0.038],
    ink = [0.068, 0.071, 0.083]
  const gold = [1.25, 0.66, 0.09]
  // 体轮廓参数化：s 沿鼻尖→尾柄取 0..1，返回该处的横截面圆心与半径。
  function shape(s: number) {
    let r = pow(max(0, sin(s * PI)), 0.635) * (1.2 - 0.54 * s) + 0.019 * s
    return {
      x: 0.468 - 0.756 * s,
      y: 0.003 + 0.019 * sin(s * PI * 1.56) - 0.018 * s,
      ry: (small ? 0.103 : 0.159) * r + 0.038 * s * s,
      rz: (small ? 0.074 : 0.114) * r + 0.021 * s * s,
    }
  }
  const yScale = small ? 0.73 : 1
  b.grid(58, 36, (s, u) => {
    let { x, y, ry, rz } = shape(s)
    const a = u * PI * 2,
      dy = cos(a),
      dz = sin(a)
    let p = V(x, y + dy * ry, dz * rz)
    let c
    if (small) {
      c = mix([0.91, 0.83, 0.61], [0.12, 0.26, 0.31], smooth(-0.9, 0.52, dy))
      c = mix(c, [1.32, 0.065, 0.045], smooth(0.24, 0.44, s) * (1 - smooth(-0.12, 0.05, dy)))
      c = mix(c, [0.075, 1.12, 1.61], smooth(-0.19, -0.045, dy) * (1 - smooth(0.24, 0.37, dy)))
    } else {
      const wave =
        sin(s * 16 + 1.9 * pattern + dy * 2 + cos(dz * 4)) +
        0.38 * cos(dy * 8 - s * 21) +
        0.28 * sin(17 * s + 8 * dz)
      const spots = smooth(-0.16, 0.1, wave + 0.43 * dy)
      c = mix(orange, red, 0.23 + 0.18 * sin(s * 11 + dy * 3))
      if (pattern === 0) c = mix(gold, orange, smooth(-0.72, 0.64, dy))
      if (pattern === 1 || pattern === 2 || pattern === 4)
        c = mix(cream, c, max(spots, 1 - smooth(0.16, 0.22, s)))
      if (pattern === 2)
        c = mix(c, ink, smooth(0.86, 1.17, cos(s * 25 + dy * 3 + dz * 2) + 0.27 * sin(dy * 7 + s * 6)))
      if (pattern === 3) c = mix(cream, red, (1 - smooth(0.18, 0.29, s)) * smooth(-0.55, 0.08, dy))
      if (pattern === 5) c = mix(red, gold, smooth(0.46, 0.83, s))
      c = mix(c, cream, (1 - smooth(-1, -0.49, dy)) * 0.75)
      c = mul(c, 1 - 0.16 * (1 - smooth(0.004, 0.019, abs(s - 0.263 + 0.056 * dy * dy))))
    }
    b.vertex(p, c, 4, 1, s, u)
  })
  // The body is parameterized nose to peduncle, with outward-facing normals.
  const fin = small
    ? [0.32, 0.52, 0.55]
    : pattern === 3
      ? [1.03, 1.03, 0.89]
      : pattern === 2
        ? cream
        : orange
  function membrane(
    n: number,
    m: number,
    gen: (u: number, v: number) => THREE.Vector3,
    base: number[] = fin,
  ) {
    b.grid(n, m, (u, v) => {
      const p = gen(u, v)
      let c = mix(base, small ? [0.63, 0.78, 0.77] : [1.1, 0.91, 0.58], pow(u, 1.9) * 0.81)
      b.vertex(p, c, 5, 1, u, v)
    })
  }
  membrane(13, 30, (u, v) => {
    const k = 2 * v - 1,
      fork = pow(abs(k), 1.72)
    let length = (small ? 0.16 : 0.185) + 0.135 * fork + 0.016 * sin(v * 11)
    return V(
      -0.258 - u * length,
      -0.035 + k * (0.04 + u * (small ? 0.086 : 0.145)) + 0.009 * sin(u * 5 + k) * u,
      0.016 * sin(k * 4 + 2 * u) * u,
    )
  })
  membrane(8, 17, (u, v) => {
    let root = shape(0.25 + v * 0.5)
    return V(
      root.x - u * (0.064 + 0.082 * v),
      root.y + root.ry * 0.82 + u * (0.036 + 0.105 * pow(sin(PI * v), 0.55)) * (1 - 0.54 * v) * yScale,
      0.017 * u,
    )
  })
  for (const k of [-1, 1]) {
    membrane(8, 13, (u, v) =>
      V(
        0.268 - 0.074 * v - u * (0.144 + 0.047 * v),
        -0.007 - 0.05 * v - u * (0.035 + 0.082 * v),
        k * (0.081 + 0.114 * u - 0.039 * v * u) * yScale,
      ),
    )
    membrane(7, 10, (u, v) =>
      V(
        0.048 - 0.07 * v - 0.108 * u,
        -0.124 * yScale - (0.09 - 0.03 * v) * u * yScale,
        k * (0.031 + 0.05 * u) * yScale,
      ),
    )
    const eye = shape(0.126),
      r = small ? 0.037 : 0.032
    const pos = V(eye.x, eye.y + 0.021, k * (eye.rz * 0.95))
    b.ellipsoid(pos, r * 1.27, r * 1.27, 0.013, small ? [0.76, 0.98, 0.97] : [1.1, 0.82, 0.39], 6, 12)
    b.ellipsoid(
      pos.clone().add(V(0.002, 0.001, k * 0.009)),
      r * 0.85,
      r * 0.88,
      0.013,
      [0.028, 0.037, 0.039],
      6,
      12,
    )
    b.ellipsoid(
      pos.clone().add(V(0.008, 0.012, k * 0.021)),
      0.007,
      0.007,
      0.006,
      [1.32, 1.29, 1.21],
      6,
      6,
    )
  }
  const lipColors = small
    ? [
        [0.33, 0.28, 0.24],
        [0.76, 0.76, 0.58],
      ]
    : [
        [0.62, 0.204, 0.078],
        [1.16, 0.58, 0.35],
      ]
  lips.forEach(({ center, radius }, i) => {
    b.ellipsoid(center, radius.x, radius.y, radius.z, lipColors[i], 6, 10)
  })
  return b
}

// 开局构图表：[相位, 基准高度, 深度, 体型, 花色, 游速]。
const swim = [
  [0.41, 1.16, 0.28, 0.495, 1, 0.24],
  [2.34, 0.91, 0.39, 0.414, 0, 0.215],
  [4.03, 1.27, 0.332, 0.417, 3, 0.268],
  [5.88, 0.759, 0.453, 0.465, 2, 0.204],
  [1.21, 1.38, -0.087, 0.401, 5, 0.224],
  [3.48, 1.09, 0.27, 0.386, 4, 0.246],
  [5.49, 0.56, 0.472, 0.33, 0, 0.29],
]

// 同种鱼共享几何数据。每条鱼独立更新骨骼或程序材质中的摆尾相位。
export function makeFish(
  scene: THREE.Object3D,
  system: MaterialSystem,
  ground: (x: number, z: number) => number,
  boundTemplates = new Map<string, FishTemplate>(),
) {
  let habitat: HabitatMap,
    resetPosition = true
  let group: Fish[] = []
  const feeding = createFeeding()
  const shrimp = createShrimp(scene, system, ground, boundTemplates.get('shrimp'), feeding.tuning.shrimp)
  const geometries = new Map<string, THREE.BufferGeometry>()
  // 每种鱼只有一个物种槽。锦鲤个体间的颜色由模型外观方案承载。
  // 这里只预生成原始构图的随机位置。实际数量由 initialLife 或存档传给 setCounts。
  const defaults: { id: string; params: number[] }[] = swim.map((params) => ({ params, id: 'koi' }))
  for (let n = 0; n < 12; n++) {
    defaults.push({
      id: 'neon',
      params: [
        2.39 + n * 0.148,
        0.62 + rand() * 0.44,
        0.22 + rand() * 0.214,
        rnd(0.162, 0.212),
        1,
        rnd(0.325, 0.39),
      ],
    })
  }
  function spawn(id: string, ordinal: number, params: number[]): Fish {
    const profile = feeding.tuning.fish[id]
    const { small, displayLengthCm } = profile
    const [seed, height, depth, baseSize, pattern, pace] = params
    const boundTemplate = boundTemplates.get(id)
    // 导入模型和程序生成的备用模型共用标称体长，避障和进食也沿用同一尺寸。
    const size = (displayLengthCm / 25) * (baseSize / (small ? 0.201 : 0.407))
    const external = boundTemplate ? createBoundFish(boundTemplate, id, size, ordinal) : null
    let mesh: THREE.Object3D = external?.mesh
    if (!mesh) {
      const key = small ? 'neon' : 'carp-' + pattern
      if (!geometries.has(key)) geometries.set(key, fishBody(pattern, small).mesh(null).geometry)
      mesh = new THREE.Mesh(geometries.get(key), system.create())
      mesh.frustumCulled = false
    }
    if (!external) mesh.scale.setScalar(size)
    scene.add(mesh)
    // 正弦分布仅用于开局构图，之后的位置完全由游动模拟决定。
    const toward = cos(seed)
    const motion = createSwimmer({
      x: (small ? 1.12 : 1.475 - 0.19 * size) * sin(seed),
      y: height + 0.074 * sin(seed * 4.7) + 0.046 * sin(2 * seed),
      z: depth + toward * (small ? 0.174 : 0.144) + 0.028 * sin(4 * seed),
      yaw: atan2(-0.144 * sin(seed), 1.35 * toward),
      size,
      pace,
      profile,
      ordinal,
      seed,
      small,
    })
    resetPosition = true
    // spread 会把 satiety getter 变成普通值，重新挂载属性别名，保证
    // 鱼对象与可扩展的个体属性包始终指向同一份饱食度。
    return attachFishAttributes({ ...motion, id, ordinal, mesh, external }) as Fish
  }
  function setCounts(counts: Record<string, number>) {
    shrimp.setCount(counts.shrimp)
    const next: Fish[] = []
    const byId = new Map(group.map((fish) => [fish.id + fish.ordinal, fish]))
    function keep(id: string, n: number, params: number[]) {
      const key = id + n
      next.push(byId.get(key) ?? spawn(id, n, params))
      byId.delete(key)
    }
    const ordinal: Record<string, number> = {}
    for (const { id, params } of defaults) {
      const n = ordinal[id] ?? 0
      ordinal[id] = n + 1
      if (n < counts[id]) keep(id, n, params)
    }
    // 黄金角分布避免连续添加的鱼挤到同一条起始泳道。
    for (const [index, entry] of species.entries()) {
      const { id, patterns, small } = entry
      if (id === 'shrimp') continue
      for (let n = ordinal[id] ?? 0; n < counts[id]; n++) {
        const phase = n * 2.39996 + index * 1.41
        keep(id, n, [
          phase,
          0.98 + 0.34 * sin(phase * 1.45),
          0.266 + 0.17 * cos(phase * 1.81),
          small ? 0.201 : 0.407,
          patterns[n % patterns.length],
          (small ? 0.36 : 0.25) + 0.037 * cos(phase),
        ])
      }
    }
    for (const { mesh, external } of byId.values()) {
      scene.remove(mesh)
      if (external) external.dispose()
      else ((mesh as THREE.Mesh).material as THREE.Material).dispose()
    }
    group = next
  }
  // 鱼粮颗粒：压扁的鼓形更像压制饲料。id=2 走石纹着色分支——原来的 id=7
  // 会被片元着色器抹成纯色，颗粒看起来就是一片平色圆点；id=2 带来漫反射
  // 明暗、砂粒纹理和一点点湿润高光。基色偏虾粮的暖棕，个体色差靠
  // per-instance 颜色乘出来。
  const crumb = new Batch()
  crumb.ellipsoid(
    V(),
    PELLET_RADIUS,
    PELLET_RADIUS * 0.68,
    PELLET_RADIUS * 0.96,
    [0.95, 0.5, 0.16],
    2,
    8,
  )
  const foodMat = system.create()
  // 多次投喂共享同一份几何和材质，每个折射面只需绘制一批颗粒。
  const food = new THREE.InstancedMesh(crumb.mesh(foodMat).geometry, foodMat, MAX_PELLETS + MAX_LIFE)
  food.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  food.instanceColor = new THREE.InstancedBufferAttribute(
    new Float32Array((MAX_PELLETS + MAX_LIFE) * 3).fill(1),
    3,
  )
  food.instanceColor.setUsage(THREE.DynamicDrawUsage)
  food.frustumCulled = false
  food.count = 0
  scene.add(food)
  // 个体色差与大小：相位决定一粒饲料在暖亮与深褐之间落在哪，大小也在
  // ±15% 内抖动。漂移压缩会重排颗粒，但相位跟着颗粒对象走，颜色不失配。
  const tints = [
    new THREE.Color(1.18, 0.98, 0.82),
    new THREE.Color(1, 1, 1),
    new THREE.Color(0.66, 0.72, 0.9),
  ]
  const tint = new THREE.Color()
  function pelletTint(phase: number) {
    const k = (((phase * 0.6366) % 1) + 1) % 1
    if (k < 0.5) tint.lerpColors(tints[0], tints[1], k * 2)
    else tint.lerpColors(tints[1], tints[2], (k - 0.5) * 2)
    return tint
  }
  function pelletScale(phase: number) {
    return 0.86 + 0.28 * ((((phase * 0.377) % 1) + 1) % 1)
  }
  const matrix = new THREE.Matrix4()
  function showPellets() {
    const { pellets } = feeding
    food.count = pellets.length
    for (let i = 0; i < pellets.length; i++) {
      const pellet = pellets[i]
      // 余粮按体积扣减，咬过后丢回水中仍保持原来的大小。
      const scale =
        (pellet.state === 'floating' ? 1.08 : 1) *
        pelletScale(pellet.phase) *
        Math.cbrt(pellet.remaining ?? 1)
      matrix.makeScale(scale, scale, scale).setPosition(pellet.x, pellet.y, pellet.z)
      food.setMatrixAt(i, matrix)
      food.setColorAt(i, pelletTint(pellet.phase))
    }
    // 碰唇后仍画出短暂的吞入口腔过程，低帧率下也能看见最后的接触。
    for (const fish of group) {
      if (!fish.swallow) continue
      // 锦鲤刚碰唇才开始张嘴，颗粒在唇边稍留，再加速缩入嘴里。
      const fraction = fish.swallow / SWALLOW_TIME
      const remaining = fish.id === 'koi' ? 1 - (1 - fraction) ** 2 : fraction
      const scale =
        (fish.external?.hasSpineRig ? remaining : Math.sqrt(remaining)) * pelletScale(fish.seed)
      const position = fish.external?.hasSpineRig
        ? swallowedPosition(fish, remaining, fish.external.mouthAnchor)
        : mouth(fish)
      matrix.makeScale(scale, scale, scale).setPosition(position)
      food.setMatrixAt(food.count, matrix)
      food.setColorAt(food.count, pelletTint(fish.swallowFrom?.phase ?? fish.seed * 2.39996))
      food.count++
    }
    food.visible = food.count > 0
    if (!food.visible) return
    food.instanceMatrix.clearUpdateRanges()
    food.instanceMatrix.addUpdateRange(0, 16 * food.count)
    food.instanceMatrix.needsUpdate = true
    const colors = food.instanceColor!
    colors.clearUpdateRanges()
    colors.addUpdateRange(0, 3 * food.count)
    colors.needsUpdate = true
  }
  function setHabitat(next: HabitatMap) {
    habitat = next
    shrimp.setHabitat(next)
    resetPosition = true
  }
  function update(dt: number) {
    if (resetPosition) {
      settle(group, habitat)
      resetPosition = false
    }
    // 低帧率时细分大步长，保证转向阻尼稳定。暂停时整组保持原姿态。
    const steps = Math.ceil(dt * 40)
    for (let i = 0; i < steps; i++) {
      feeding.update(group, dt / steps, habitat, shrimp.all())
      shrimp.update(dt / steps, group)
      feeding.graze(shrimp.all(), dt / steps, habitat)
      stepSchool(group, dt / steps, habitat)
    }
    if (steps) shrimp.animate()
    for (const fish of group) {
      const { mesh } = fish
      mesh.position.set(fish.x, fish.y, fish.z)
      faceRotation(fish, mesh.rotation)
      if (fish.external) {
        fish.external.update(fish, dt)
      } else {
        const material = (mesh as THREE.Mesh).material as THREE.ShaderMaterial
        // phase 无限累加，卷绕到 0..2π 后再上传：float32 在运行约一个月后
        // 会失去帧级精度，摆尾会从连续变成抽动。
        material.uniforms.phase.value = fish.phase % (Math.PI * 2)
        material.uniforms.turn.value = fish.turn
      }
      if (dt > 0) surfaceWake(fish, time.value)
    }
    showPellets()
  }
  // 敲击缸壁的惊吓反应：附近鱼沿“敲击点→鱼”连线的反方向直线窜逃，
  // 稍后 wander 恢复巡航。只动员敲击点一定半径内的鱼——半径小于缸的
  // 前后跨度，保证敲一侧时另一侧总有鱼不受惊。
  function scare(x: number, z: number, radius = feed.knock.radius) {
    shrimp.scare(x, z, radius)
    for (const fish of group) {
      const dx = fish.x - x,
        dz = fish.z - z
      const distance = Math.hypot(dx, dz)
      if (distance > radius) continue
      // 沿敲击点→鱼连线的正反方向直线逃窜，不偏不靠。
      fish.course = atan2(dz, dx)
      fish.level = fish.y
      // 惊慌期内鱼群聚拢对齐暂停（swimming.panicFor），各自保持逃跑航向。
      fish.panicFor = 1.3 + Math.random() * 0.6
      addFear(fish, fish.profile)
      fish.nextChoice = (fish.panicFor ?? 0) + 0.05
      // 2.4–3.2 倍巡航的全速逃窜，越靠近敲击点冲得越猛。
      fish.dash = 2.4 + 0.8 * (1 - distance / radius)
      fish.speed = max(fish.speed, fish.cruise * 2.2)
      if (fish.meal) {
        fish.meal = null
        fish.wait = max(fish.wait ?? 0, 0.8)
      }
    }
  }
  return {
    update,
    all: () => group,
    shrimps: () => shrimp.all(),
    feed: feeding.add,
    canFeed: feeding.canAdd,
    setCounts,
    setHabitat,
    mealReport: feeding.report,
    portion: () => feeding.settings.portion,
    scare,
    ...(import.meta.env?.DEV && { diagnostics: { feeding, fish: () => group, shrimps: shrimp.all } }),
  }
}
export type FishSystem = ReturnType<typeof makeFish>
