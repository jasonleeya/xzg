import { MathUtils } from 'three'
import type { AnimationAction, Vector3 } from 'three'
import type { SpineRig } from './fishRig.ts'
import type { Swimmer } from './swimming.ts'
import { koiOpening, mouth } from './fishMouth.ts'

const bendShare = [0.11, 0.2, 0.26, 0.25, 0.18]
const { clamp, damp } = MathUtils

// 只处理自带的五节脊柱和成对鳍片形态键，其他模型按导入片段播放。
export function createSwimMotion(rig: SpineRig, swim: AnimationAction, species: string) {
  if (species !== 'neon' && species !== 'koi') return null
  const small = species === 'neon'
  if (rig.spine.length !== 5 || !rig.spine.every((bone, i) => bone.name === 'Spine_' + (i + 1)))
    return null
  const fins = rig.skinned.flatMap((mesh) => {
    const keys = mesh.morphTargetDictionary
    if (keys?.Fin_3_A == null || keys.Fin_8_B == null) return []
    const weights = mesh.morphTargetInfluences
    const pairs = [3, 4, 6, 7, 8].map((cycles) => ({
      cycles,
      a: keys['Fin_' + cycles + '_A'],
      b: keys['Fin_' + cycles + '_B'],
    }))
    if (pairs.some(({ a, b }) => a == null || b == null)) return []
    return [{ weights, pairs }]
  })
  if (!fins.length) return null
  // 面部按材质拆成皮肤、唇内侧、口腔和喉部，每一片都要同步开合。
  const jaws = rig.skinned.flatMap((mesh) => {
    const index = mesh.morphTargetDictionary?.MouthOpen
    return index == null ? [] : [{ weights: mesh.morphTargetInfluences, index }]
  })
  let opening = 0
  let hold = 0

  const chain = rig.spine.map((bone) => ({
    bone,
    sample: bone.quaternion.clone(),
    turn: 0,
    lift: 0,
  }))
  let pace = 1
  let steering = 0
  // A/B 是一个 Swim 周期内的正弦和余弦。独立计时，片段循环时不会跳相位。
  const tau = 2 * Math.PI
  const phaseRate = tau / swim.getClip().duration
  let chestPhase = swim.time * phaseRate
  let ripplePhase = chestPhase
  return {
    hasJaw: jaws.length > 0,
    before(fish: Swimmer, dt: number) {
      const speed = fish.cruise > 0 ? fish.speed / fish.cruise : 1
      pace = damp(pace, clamp(speed, 0, 3.2), 5, dt)
      steering = damp(steering, clamp((fish.turn ?? 0) / (small ? 3 : 2.1), -1, 1), 9, dt)
      // 只变速 Swim，嘴部开合独立跟踪进食进度。
      swim.timeScale = (small ? 1.28 : 1) * (0.59 + 0.48 * pace + 0.31 * Math.abs(steering))
      // Mixer 会跳过数值未变化的轨道。先还原上次采样，避免重复施加弯曲。
      for (const link of chain) link.bone.quaternion.copy(link.sample)
    },
    after(fish: Swimmer, dt: number) {
      if (!small) opening = koiOpening(fish)
      else {
        const distance = fish.meal ? mouth(fish).distanceTo(fish.meal as unknown as Vector3) : Infinity
        const target = 1 - MathUtils.smoothstep(distance, 0.105, 0.21)
        hold = fish.swallow > 0 ? 0.09 : Math.max(0, hold - dt)
        opening = hold > 0 ? 1 : damp(opening, target, target > opening ? 24 : 10, dt)
        if (opening < 0.001) opening = 0
      }
      for (const { weights, index } of jaws) weights[index] = opening
      const effort = Math.abs(steering)
      const pitch = clamp((fish.pitchVelocity ?? 0) / 1.25, -1, 1)
      const swing = Math.min(2.35, 0.78 + 0.53 * pace + 0.65 * effort)
      // 头先转，弯曲向尾部逐节传递。Roll 为 0，局部 Z 控制侧摆，X 控制俯仰滞后。
      for (let i = 0; i < chain.length; i++) {
        const link = chain[i]
        const { bone, sample } = link
        sample.copy(bone.quaternion)
        const response = (small ? 27 : 19) - 1.5 * i
        link.turn = damp(link.turn, i ? chain[i - 1].turn : steering, response, dt)
        link.lift = damp(link.lift, i ? chain[i - 1].lift : pitch, response, dt)
        const wave = 2 * Math.atan2(sample.z, sample.w)
        const bend = link.turn * bendShare[i] * (small ? 0.94 : 1.18)
        bone.rotation.set(0.22 * link.lift * bendShare[i], 0, clamp(wave * swing + bend, -0.68, 0.68))
      }
      const step = dt * swim.timeScale * phaseRate
      chestPhase = (chestPhase + step * 1.48) % tau
      ripplePhase = (ripplePhase + step * 1.25) % tau
      const stroke = Math.min(1.84, 1.02 + 0.39 * pace + 0.27 * effort + 0.4 * Math.abs(pitch))
      const ripple = Math.min(1.94, 0.93 + 0.39 * pace + 0.45 * effort)
      for (const { weights, pairs } of fins) {
        for (const { cycles, a, b } of pairs) {
          // 胸鳍主划与鳍尖同步加速，尾鳍主波仍然跟随脊柱，只加快边缘细波。
          const chest = cycles === 3 || cycles === 6
          const phase = chest ? chestPhase : cycles === 4 ? swim.time * phaseRate : ripplePhase
          const amplitude = chest ? stroke : ripple
          weights[a] = Math.sin(cycles * phase) * amplitude
          weights[b] = Math.cos(cycles * phase) * amplitude
        }
      }
    },
  }
}
