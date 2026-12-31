import { setSatiety, clearCooldown, releaseFood } from '../fish/feeding.ts'
import { writeFishAttribute } from '../fish/fishAttributes.ts'
import { createConfigSession } from './configSession.ts'
import { createDebugPanel } from './panel.ts'
import bug from '@phosphor-icons/core/regular/bug.svg?raw'

// 这个模块只在 Vite 开发页加载。每次操作都读取当前鱼群，造景增删鱼后仍可调试。
export function installDebug(
  { feeding, fish, shrimps },
  feeder,
  closeSettings,
  { renderer, time, isPaused },
) {
  const trigger = document.createElement('button')
  trigger.id = 'debug'
  trigger.title = '游戏调试（F2）'
  trigger.setAttribute('aria-label', '游戏调试')
  trigger.innerHTML = bug
  document.querySelector('nav').prepend(trigger)

  // 同一帧会分别绘制缸面折射和房间。整帧只重置一次 Three.js 自带的计数。
  renderer.info.autoReset = false
  let frames = 0
  const panel = createDebugPanel({
    settings: feeding.settings,
    config: createConfigSession(feeding.tuning),
    shrimps,
    fish,
    setSatiety(targets, value) {
      for (const f of targets) {
        if (f.speciesId === 'shrimp') {
          writeFishAttribute(f, 'satiety', value)
          f.full = value >= 100
          if (f.full) releaseFood(f)
        } else setSatiety(f, value)
      }
    },
    clearCooldown(targets) {
      for (const f of targets) {
        if (f.speciesId === 'shrimp') f.digest = 0
        else clearCooldown(f)
      }
    },
    clearFood() {
      feeding.clear(fish())
      feeder.clearDrops()
    },
    renderer,
    time,
    isPaused,
    frameCount: () => frames,
    pelletCount: () => feeding.pellets.length,
  })
  trigger.onclick = () => {
    closeSettings()
    panel.toggle()
  }
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'F2' || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return
    event.preventDefault()
    if (document.body.matches('.editing, .clean')) return
    trigger.click()
  })
  return {
    close: panel.close,
    beginFrame() {
      renderer.info.reset()
      frames++
    },
  }
}
