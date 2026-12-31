import { icons as ICONS } from './resources.ts'
import { optics, tint, water } from './water/optics.ts'

// 常驻界面交互：暂停按钮、水体设置面板、隐藏模式、全屏和快捷键。
// 提示气泡与模式编排（投喂、造景）仍在 main.js，这里通过回调触发。
export function createUi({
  editor,
  notify,
  redraw,
  isPaused,
  setPaused,
  toggleFeed,
  exitModes,
  choose,
  closeDebug,
  onLamp,
  onAmbient,
}) {
  const $ = (id) => document.getElementById(id) as FlexibleElement
  function pause(next) {
    setPaused(next)
    $('pause').innerHTML = next ? ICONS.play : ICONS.pause
    const s = next ? '继续播放' : '暂停动画'
    $('pause').title = s + '（空格）'
    $('pause').setAttribute('aria-label', s)
    redraw()
  }
  pause(isPaused())
  $('pause').onclick = () => pause(!isPaused())
  function setPanel(on) {
    if (on) closeDebug()
    $('options').hidden = !on
    $('settings').setAttribute('aria-expanded', on)
  }
  $('settings').onclick = () => setPanel($('options').hidden)
  $('close').onclick = () => setPanel(false)
  $('optics').onchange = () => {
    optics.value = Number($('optics').checked)
    redraw()
  }
  $('tint').oninput = () => {
    tint.value = Number($('tint').value) / 100
    $('tintValue').textContent = $('tint').value + '%'
    redraw()
  }
  $('wave').oninput = () => {
    water.value = Number($('wave').value) / 35
    $('amount').textContent = $('wave').value + '%'
    redraw()
  }
  $('ambient').oninput = () => {
    const a = Number($('ambient').value) / 100
    $('ambientValue').textContent = $('ambient').value + '%'
    onAmbient(a)
    redraw()
  }
  $('lamp').oninput = $('lampTone').oninput = () => {
    const intensity = Number($('lamp').value) / 100
    const tone = Number($('lampTone').value) / 100
    $('lampValue').textContent = $('lamp').value + '%'
    $('lampToneValue').textContent = String($('lampTone').value)
    onLamp(intensity, tone)
    redraw()
  }
  $('reset').onclick = () => {
    $('wave').value = 35
    $('tint').value = 0
    $('optics').checked = true
    $('ambient').value = 100
    $('lamp').value = 100
    $('lampTone').value = 0
    ;($('tint').oninput as () => void)()
    ;($('wave').oninput as () => void)()
    ;($('optics').onchange as () => void)()
    ;($('ambient').oninput as () => void)()
    ;(($('lamp').oninput as () => void)())
  }
  function clean() {
    closeDebug()
    exitModes()
    setPanel(false)
    document.body.classList.toggle('clean')
  }
  $('hide').onclick = $('show').onclick = clean
  $('fullscreen').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      notify('当前浏览器不支持全屏')
    }
  }
  document.addEventListener('fullscreenchange', () => {
    const on = !!document.fullscreenElement
    const label = on ? '退出全屏' : '全屏'
    $('fullscreen').title = label + '（F）'
    $('fullscreen').setAttribute('aria-label', label)
    $('fullscreen').innerHTML = on ? ICONS['corners-in'] : ICONS['corners-out']
  })
  $('feed').onclick = toggleFeed
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
    if (editor.painting) return
    if (/^[1-4]$/.test(e.key)) choose(Number(e.key) - 1)
    if (e.code === 'KeyF') $('fullscreen').click()
    if (editor.sculpt || (editor.active && e.code === 'KeyH')) return
    if (
      e.code === 'Space' &&
      (e.target as HTMLElement).tagName !== 'INPUT' &&
      !(
        (e.target as HTMLElement).tagName === 'BUTTON' &&
        (e.target as HTMLElement).matches(':focus-visible')
      )
    ) {
      e.preventDefault()
      pause(!isPaused())
    }
    if (e.code === 'KeyG' && !document.body.classList.contains('clean')) $('feed').click()
    if (e.code === 'KeyL' && !document.body.classList.contains('clean')) $('life').click()
    if (e.code === 'KeyH') clean()
    if (e.key === 'Escape') {
      exitModes()
      setPanel(false)
      document.body.classList.remove('clean')
    }
  })
  return { pause, setPanel }
}
