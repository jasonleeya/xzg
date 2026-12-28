import { defaults, setSatiety, clearCooldown } from '../feeding.js'
import { createDebugPanel } from './panel.js'
import bug from '@phosphor-icons/core/regular/bug.svg?raw'

// 这个模块只在 Vite 开发页加载。每次操作都读取当前鱼群，造景增删鱼后仍可调试。
export function installDebug({ feeding, fish }, feeder, closeSettings) {
  const trigger = document.createElement('button')
  trigger.id = 'debug'
  trigger.title = '投喂调试（F2）'
  trigger.setAttribute('aria-label', '投喂调试')
  trigger.innerHTML = bug
  document.querySelector('nav').prepend(trigger)

  const panel = createDebugPanel({
    settings: feeding.settings,
    fish,
    setSatiety(targets, value) {
      for (const f of targets) setSatiety(f, value)
    },
    clearCooldown(targets) {
      for (const f of targets) clearCooldown(f)
    },
    resetSettings() {
      Object.assign(feeding.settings, defaults)
    },
    clearFood() {
      feeding.clear(fish())
      feeder.clearDrops()
    },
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
  return panel
}
