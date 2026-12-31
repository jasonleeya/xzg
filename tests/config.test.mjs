import test from 'node:test'
import assert from 'node:assert/strict'
import { checkSpecies } from '../src/config/speciesFields.ts'
import {
  aquarium,
  feed,
  fishDefaults,
  fishSpecies,
  fishById,
  fishSource,
  cherry,
  shrimpSource,
  scenery,
  validateGame,
} from '../src/config/index.ts'
import { feed as legacy } from '../src/config.ts'
import { createTuning, defaults } from '../src/config/runtime.ts'
import { createConfigSession } from '../src/debug/configSession.ts'
import { createFeeding, ration, mouth } from '../src/fish/feeding.ts'
import { createSwimmer, stepSchool } from '../src/fish/swimming.ts'
import { Shrimp } from '../src/fish/shrimpBehavior.ts'

const tank = { floor: () => 0.15, plants: () => 0 }
test('生物共用属性与种类偏好分别继承，临时惊吓参数只影响本缸所选品种', () => {
  const first = createTuning(),
    second = createTuning(),
    session = createConfigSession(first)
  assert.equal(fishSource('neon', 'calmRate'), 'common')
  assert.equal(shrimpSource('shrimp', 'calmRate'), 'species')
  assert(fishById.neon.schoolAffinity > fishById.betta.schoolAffinity)
  assert(fishById.betta.territoriality > fishById.neon.territoriality)
  assert.equal(cherry.preferredZone, '底层')
  assert.throws(() => checkSpecies({ ...cherry, calmRate: 0 }), /calmRate/)
  assert.throws(() => checkSpecies({ ...cherry, coverAffinity: 2 }), /coverAffinity/)
  const s = new Shrimp(0, first.shrimp)
  session.set('shrimp', 'startleGain', 77)
  session.set('shrimp', 'boldnessEffect', 0)
  s.startle(0, 0)
  assert.equal(s.attributes.fear, 77)
  assert.equal(second.shrimp.startleGain, cherry.startleGain)
  assert.throws(() => session.set('shrimp', 'cruiseChance', 1.1))
  assert.throws(() => session.set('neon', 'shrimpThreatRangeCm', -0.1))
  assert.throws(() => session.set('neon', 'boldnessEffect', 1.1))
  session.reset('shrimp')
  assert.equal(first.shrimp.startleGain, cherry.startleGain)
})
function swimmer(profile) {
  return createSwimmer({
    profile,
    x: 0,
    y: 1,
    z: 0,
    yaw: 0,
    seed: 1,
    size: profile.displayLengthCm / 25,
    pace: 0.24,
  })
}
test('公共入口与旧读取方式一致，冻结配置和嵌套数组', () => {
  assert.equal(fishSpecies.length, new Set(fishSpecies.map((s) => s.id)).size)
  assert.equal(legacy.portion, feed.portion)
  assert.equal(legacy.koi, fishById.koi.burst)
  assert.equal(legacy.shrimp.gain, cherry.satietyGain)
  assert.equal(fishSource('neon', 'satietyGain'), 'size')
  assert.equal(fishSource('neon', 'color'), 'species')
  assert.equal(fishSource('koi', 'burst.biteSeconds'), 'species')
  assert.equal(shrimpSource('shrimp', 'crawlSpeed'), 'common')
  assert.equal(fishById.neon.satietyGain, fishDefaults.small.satietyGain)
  for (const v of [
    aquarium.initialLife,
    feed.drift.speedRange,
    fishById.koi.burst,
    cherry.eatSeconds,
    scenery.wood[0].trunk[0],
  ])
    assert(Object.isFrozen(v))
})

test('错误的容量、物种、颗粒数、漂移和时长在加载时给出配置名', () => {
  assert.throws(() => validateGame({ ...aquarium, maxLife: 0 }, feed), /maxLife/)
  assert.throws(() => validateGame({ ...aquarium, initialLife: { missing: 1 } }, feed), /missing/)
  assert.throws(() => validateGame(aquarium, { ...feed, portion: feed.maxPellets + 1 }), /portion/)
  assert.throws(
    () => validateGame(aquarium, { ...feed, drift: { ...feed.drift, settleFor: feed.drift.fullFor } }),
    /settleFor/,
  )
  assert.throws(
    () => validateGame(aquarium, { ...feed, floatSeconds: { ...feed.floatSeconds, mixed: [9, 1] } }),
    /floatSeconds.mixed/,
  )
})

test('全缸调整只改继承值，单种调整优先，还原不会污染其他缸或冻结配置', () => {
  const a = createTuning(),
    b = createTuning(),
    session = createConfigSession(a)
  const existing = a.fish.neon
  session.updateSettings({ smallGain: 26, decay: 0 })
  assert.equal(existing.satietyGain, 26)
  assert.equal(existing.decay, 0)
  assert.equal(session.source('neon', 'satietyGain'), 'sessionDefault')
  session.set('neon', 'satietyGain', 43)
  session.updateSettings({ smallGain: 27 })
  assert.equal(a.fish.cardinal.satietyGain, 27)
  assert.equal(existing.satietyGain, 43)
  assert.equal(session.source('neon', 'satietyGain'), 'temporary')
  session.set('koi', 'burst.bitesPerBurst', 5)
  session.set('shrimp', 'speedMultiplier', 1.4)
  session.resetSettings()
  assert.equal(existing.satietyGain, 43)
  assert.equal(a.fish.koi.burst.bitesPerBurst, 5)
  assert.equal(b.fish.koi.burst.bitesPerBurst, fishById.koi.burst.bitesPerBurst)
  assert.equal(a.shrimp.speedMultiplier, 1.4)
  assert.equal(a.settings.smallGain, defaults.smallGain)
  for (const id of ['neon', 'koi', 'shrimp']) session.reset(id)
  assert.equal(existing, a.fish.neon)
  assert.deepEqual(a, b)
  assert.throws(() => session.set('shrimp', 'crawlSpeed', -1), /范围/)
  assert.throws(() => session.set('koi', 'burst.bitesPerBurst', 2.5), /范围/)
  assert.throws(() => session.set('neon', 'displayLengthCm', 18), /范围/)
})

test('配置实际改变在缸鱼的巡航与下一口饱食度，虾体长和游速可独立调整', () => {
  const tuning = createTuning(),
    session = createConfigSession(tuning),
    feeding = createFeeding(tuning)
  const f = swimmer(tuning.fish.neon)
  session.set('neon', 'speedMultiplier', 1.5)
  stepSchool([f], 0.025, tank)
  assert.equal(f.cruise, 0.24 * 1.5)
  session.set('neon', 'satietyGain', 43)
  const [pellet] = ration('sinking', 0, 0, () => 0.5, 1)
  Object.assign(pellet, mouth(f), { rate: 0 })
  feeding.add([pellet])
  for (let i = 0; i < 5 && !feeding.eaten; i++) feeding.update([f], 1 / 60, tank)
  assert.equal(feeding.eaten, 1)
  assert.equal(f.satiety, 43)
  const shrimp = new Shrimp(2, tuning.shrimp)
  const normal = shrimp.swimSpeed
  session.set('shrimp', 'speedMultiplier', 1.4)
  assert.equal(shrimp.swimSpeed, normal * 1.4)
  const larger = new Shrimp(2, { ...cherry, displayLengthCm: cherry.displayLengthCm * 2 })
  assert.equal(larger.scale.x, 2 * shrimp.scale.x)
})
