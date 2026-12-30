import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { images, icons as ICONS } from './resources.js'
import { createHistory } from './editor/state.js'
import { heightAt } from './editor/terrain.js'
import { createEditor } from './editor/controller.js'
import { dryViews, poseDryCamera } from './editor/camera.js'
import { makeWater, dry, time, optics, disturb, water, tint, H } from './water/optics.js'
import { roomScene } from './room.js'
import { materialSystem } from './water/materials.js'
import { makeGarden } from './aquascape/garden.js'
import { makeFish } from './fish/fish.js'
import { loadFishModels } from './fish/fishAssets.js'
import { createFeeder } from './feeder/controller.js'
import { observationHints } from './hints.js'
import { makeParticles } from './water/particles.js'
const $ = (id) => document.getElementById(id)
const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches
const clamp = T.MathUtils.clamp
let timer
function notify(s) {
  $('note').textContent = s
  $('note').classList.add('on')
  clearTimeout(timer)
  timer = setTimeout(() => $('note').classList.remove('on'), 1800)
}
function fail(e) {
  console.error(e)
  $('splash').classList.remove('done')
  $('splash').querySelector('span').textContent =
    '无法启动三维场景，请用支持 WebGL 2 的 Chrome 或 Edge 打开，并启用硬件加速。'
}
async function start() {
  const canvas = $('scene')
  const gl = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  })
  gl.debug.checkShaderErrors = import.meta.env.DEV
  if (import.meta.env.DEV) {
    gl.debug.onShaderError = (ctx, prog, v, f) => {
      throw Error(
        ctx.getProgramInfoLog(prog) + ' ' + ctx.getShaderInfoLog(v) + ' ' + ctx.getShaderInfoLog(f),
      )
    }
  }
  const room = new T.Scene(),
    inner = new T.Scene(),
    camera = new T.PerspectiveCamera(30, 1, 0.03, 110)
  // The imported GLB uses standard PBR materials while the aquarium surfaces
  // use custom shaders. A soft underwater fill keeps the GLB texture visible.
  const neonFill = new T.AmbientLight(0xffffff, 1.45)
  const neonKey = new T.DirectionalLight(0xfff3dc, 1.8)
  neonKey.position.set(-0.6, 2.1, 1.2)
  inner.add(neonFill, neonKey)
  // 图片与手部模型的开发、发布路径都由 Vite 解析。
  const loader = new T.TextureLoader(),
    textures = {}
  await Promise.all(
    Object.entries(images).map(async ([k, url]) => {
      let tex = await loader.loadAsync(url)
      tex.wrapS = T.RepeatWrapping
      tex.wrapT = k === 'room' ? T.ClampToEdgeWrapping : T.RepeatWrapping
      tex.anisotropy = k === 'room' ? 1 : 4
      textures[k] = tex
    }),
  )
  const { room: env, setDrained } = roomScene(room, textures)
  const render = makeWater(room, env)
  const system = materialSystem(textures)
  // 固定造景、游动生物分组管理，阴影烘焙只看造景组。
  const gardenGroup = new T.Group()
  const animals = new T.Group()
  inner.add(gardenGroup, animals)
  let storage
  try {
    storage = window.localStorage
  } catch {}
  const history = createHistory(storage)
  if (history.warning) notify(history.warning)
  const garden = makeGarden(gardenGroup, system.create())
  const ground = (x, z) => heightAt(history.state.heights, x, z)
  const modelLoader = new GLTFLoader()
  const boundTemplates = await loadFishModels(modelLoader, system.shared)
  const fish = makeFish(animals, system, ground, boundTemplates)
  fish.setCounts(history.state.life)
  makeParticles(animals, system.shared)
  let habitatDirty = true
  let terrainDirty = true,
    shadowDirty = true
  let paused = reduce,
    dirty = true
  const presets = [
    [0.502, 0.276, 0.938],
    [0, 0.046, 1.09],
    [Math.PI / 2, 0.076, 1.0],
    [0, 1.37, 1.08],
  ]
  let current = [...presets[0]],
    goal = [...presets[0]]
  const views = Array.from(document.querySelectorAll('[data-view]'))
  const redraw = () => {
    dirty = true
  }
  const feeder = await createFeeder({ canvas, camera, room, fish, redraw, notify })
  let debugPanel
  if (import.meta.env.DEV) {
    const { installDebug } = await import('./debug/install.js')
    debugPanel = installDebug(fish.diagnostics, feeder, () => setPanel(false), {
      renderer: gl,
      time,
      isPaused: () => paused,
    })
  }
  observationHints()
  let beforeFeeding = null
  let dryView = 3
  let rememberedPose = [...dryViews[3]]
  let selected = 0
  function choose(i) {
    beforeFeeding = null
    selected = i
    // 自由旋转时 i 为 -1，清除所有预设按钮的选中态。
    views.forEach((btn, k) => btn.setAttribute('aria-pressed', i === k))
    if (i >= 0) {
      goal = [...(dry.value ? dryViews : presets)[i]]
      goal[0] += Math.round((current[0] - goal[0]) / (2 * Math.PI)) * 2 * Math.PI
      if (reduce) current = [...goal]
    }
    redraw()
  }
  function feedMode(active) {
    if (active === feeder.active) return
    if (!active) stopFeedHold()
    feeder.setActive(active)
    if (active) {
      setPanel(false)
      // 正对缸口，保留已选的俯视机位。手动转动、缩放或选机位后不再恢复旧镜头。
      if (selected !== 3 || goal[2] > 1.12) {
        const restore = { pose: goal, selected }
        choose(-1)
        beforeFeeding = restore
        const straight = Math.round(current[0] / (2 * Math.PI)) * 2 * Math.PI
        goal = [straight, Math.max(0.74, goal[1]), Math.min(1.12, goal[2])]
      }
    } else if (beforeFeeding) {
      const { pose, selected } = beforeFeeding
      choose(selected)
      goal = pose
    }
    if (reduce) {
      current = [...goal]
      move(0)
      redraw()
    }
  }
  document.addEventListener('contextmenu', (e) => {
    if (!feeder.active) return
    e.preventDefault()
    beforeFeeding = null
    feedMode(false)
    choose(1)
  })
  views.forEach(
    (btn, i) =>
      (btn.onclick = () => {
        if (!editor.painting) choose(i)
      }),
  )
  function resize() {
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight)
    camera.aspect = w / h
    const ratio = Math.min(devicePixelRatio, 1.8, Math.sqrt(2140000 / (w * h)))
    gl.setPixelRatio(ratio)
    gl.setSize(w, h, false)
    redraw()
  }
  const editor = createEditor({
    history,
    canvas,
    camera,
    pickSurface: garden.pickSurface,
    notify,
    icons: ICONS,
    onPage(page) {
      if (import.meta.env.DEV) debugPanel.close()
      if (page) feedMode(false)
      else observationHints()
      if (page) document.body.classList.remove('clean')
      setPanel(false)
      resize()
      const drained = editor.sculpt
      if (drained !== dry.value) {
        if (!drained) {
          dryView = selected
          rememberedPose = [...goal]
        }
        dry.value = drained
        setDrained(drained)
        choose(drained ? dryView : 0)
        if (drained) goal = [...rememberedPose]
        current = [...goal]
      }
      terrainDirty = shadowDirty = true
      move(0)
      // move() 会清除 dirty，切换标签仍需绘制一帧，包括暂停时。
      redraw()
    },
    onChange(reason) {
      if (reason === 'life' || reason === 'all') fish.setCounts(history.state.life)
      if (reason !== 'life' && reason !== 'preview' && reason !== 'pebbles') habitatDirty = true
      if (reason !== 'life') terrainDirty = true
      if (reason !== 'drag' && reason !== 'life' && reason !== 'pebbles') shadowDirty = true
      redraw()
    },
  })
  window.addEventListener('resize', resize)
  resize()
  function move(dt) {
    dirty = false
    // 开始一笔后固定相机，避免视角切换的缓动把笔迹带偏。
    if (editor.painting) goal = [...current]
    for (let i = 0; i < 3; i++) {
      let d = goal[i] - current[i]
      if (Math.abs(d) < 0.00009) current[i] = goal[i]
      else {
        current[i] += d * (1 - Math.exp(-10 * dt))
        dirty = true
      }
    }
    const [az, el, zoom] = current
    if (editor.sculpt) {
      poseDryCamera(camera, canvas, current)
      return
    }
    camera.up.set(0, 1, 0)
    const size = Math.max(canvas.clientHeight < 620 ? 1.96 : 1.8, 2.32 / camera.aspect)
    const dist = 1.78 / Math.tan(Math.PI / 12)
    camera.fov = (360 / Math.PI) * Math.atan(size / dist / zoom)
    camera.updateProjectionMatrix()
    const center = 0.776 + 0.04 * Math.sin(el)
    camera.position.set(
      dist * Math.sin(az) * Math.cos(el),
      center + dist * Math.sin(el),
      dist * Math.cos(az) * Math.cos(el),
    )
    camera.lookAt(0, center, 0)
    camera.updateMatrixWorld()
  }
  const points = new Map()
  let origin = null,
    originOverOpening = false,
    pinch = 0,
    moved = false,
    feedHold = null
  const HOLD_DELAY = 360
  const POUR_INTERVAL = 300
  function stopFeedHold() {
    if (!feedHold) return false
    const triggered = feedHold.triggered
    clearTimeout(feedHold.delay)
    clearInterval(feedHold.timer)
    feedHold = null
    return triggered
  }
  function startFeedHold(e) {
    stopFeedHold()
    if (!feeder.active || !originOverOpening) return
    feedHold = { pointerId: e.pointerId, latest: e, triggered: false, delay: 0, timer: 0 }
    feedHold.delay = window.setTimeout(() => {
      if (!feedHold || !points.has(feedHold.pointerId) || moved || !originOverOpening) return
      const pourOnce = () => {
        if (!feedHold || !originOverOpening) return false
        const point = feedHold.latest
        if (!point || !feeder.hit(point)) {
          stopFeedHold()
          return false
        }
        const success = feeder.pour(point)
        if (success && paused) pause(false)
        if (!success) {
          stopFeedHold()
          return false
        }
        return true
      }
      if (!pourOnce()) return
      feedHold.triggered = true
      notify('连续投喂中，松开停止')
      feedHold.timer = window.setInterval(pourOnce, POUR_INTERVAL)
    }, HOLD_DELAY)
  }
  const spread = () => {
    let [a, b] = points.values()
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 && !(editor.sculpt && e.button === 2)) return
    setPanel(false)
    canvas.setPointerCapture(e.pointerId)
    points.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (points.size === 1) {
      origin = [e.clientX, e.clientY]
      feeder.track(e)
      originOverOpening = feeder.active && !!feeder.hit(e)
      moved = false
      startFeedHold(e)
    } else if (points.size === 2) {
      pinch = spread()
      moved = true
      feeder.track(null)
    }
  }
  canvas.onpointermove = (e) => {
    if (!points.has(e.pointerId)) {
      if (e.pointerType !== 'touch') feeder.track(e)
      return
    }
    const prev = points.get(e.pointerId),
      x = e.clientX,
      y = e.clientY
    points.set(e.pointerId, { x, y })
    if (feedHold?.pointerId === e.pointerId) feedHold.latest = e
    if (points.size === 2) {
      let next = spread()
      goal[2] = clamp((goal[2] * next) / Math.max(1, pinch), 0.62, 2.7)
      pinch = next
      choose(-1)
    } else if (points.size === 1) {
      if (!moved && Math.hypot(x - origin[0], y - origin[1]) < 4) return
      stopFeedHold()
      moved = true
      feeder.track(null)
      goal[0] -= (x - prev.x) * 0.006
      goal[1] = clamp(
        goal[1] + (y - prev.y) * 0.0055,
        editor.sculpt ? 0.055 : -0.074,
        Math.PI / 2 - (editor.sculpt ? 0 : 0.004),
      )
      choose(-1)
    }
  }
  canvas.onpointerup = (e) => {
    const click =
      points.has(e.pointerId) &&
      !moved &&
      e.button === 0 &&
      Math.hypot(e.clientX - origin[0], e.clientY - origin[1]) < 4
    const continuous = stopFeedHold()
    if (feeder.active && click && !continuous) {
      if (originOverOpening && feeder.pour(e) && paused) pause(false)
    } else if (!editor.sculpt && click && !paused) {
      const ray = new T.Raycaster()
      ray.setFromCamera(
        { x: (e.clientX / canvas.clientWidth) * 2 - 1, y: 1 - (e.clientY / canvas.clientHeight) * 2 },
        camera,
      )
      const hit = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -H), new T.Vector3())
      if (hit && Math.abs(hit.x) < 1.8 && Math.abs(hit.z) < 0.78) disturb(hit.x, hit.z, 0.018)
    }
    points.delete(e.pointerId)
    if (feeder.active && !points.size) feeder.track(e.pointerType === 'touch' ? null : e)
  }
  canvas.onlostpointercapture = canvas.onpointercancel = (e) => {
    stopFeedHold()
    points.delete(e.pointerId)
  }
  window.addEventListener('blur', stopFeedHold)
  canvas.addEventListener('pointerleave', stopFeedHold)
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      if (editor.painting) return
      beforeFeeding = null
      goal[2] = clamp(goal[2] * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.001)), 0.62, 2.7)
      redraw()
    },
    { passive: false },
  )
  canvas.ondblclick = () => {
    if (!editor.sculpt && !feeder.active) choose(0)
  }
  function pause(next) {
    paused = next
    $('pause').innerHTML = paused ? ICONS.play : ICONS.pause
    const s = paused ? '继续播放' : '暂停动画'
    $('pause').title = s + '（空格）'
    $('pause').setAttribute('aria-label', s)
    redraw()
  }
  pause(paused)
  $('pause').onclick = () => pause(!paused)
  function setPanel(on) {
    if (import.meta.env.DEV && on) debugPanel.close()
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
  $('reset').onclick = () => {
    $('wave').value = 35
    $('tint').value = 0
    $('optics').checked = true
    $('tint').oninput()
    $('wave').oninput()
    $('optics').onchange()
  }
  function clean() {
    if (import.meta.env.DEV) debugPanel.close()
    feedMode(false)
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
  $('feed').onclick = () => {
    if (!editor.active) feedMode(!feeder.active)
  }
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
    if (editor.painting) return
    if (/^[1-4]$/.test(e.key)) choose(Number(e.key) - 1)
    if (e.code === 'KeyF') $('fullscreen').click()
    if (editor.sculpt || (editor.active && e.code === 'KeyH')) return
    if (
      e.code === 'Space' &&
      e.target.tagName !== 'INPUT' &&
      !(e.target.tagName === 'BUTTON' && e.target.matches(':focus-visible'))
    ) {
      e.preventDefault()
      pause(!paused)
    }
    if (e.code === 'KeyG' && !document.body.classList.contains('clean')) $('feed').click()
    if (e.code === 'KeyH') clean()
    if (e.key === 'Escape') {
      feedMode(false)
      setPanel(false)
      document.body.classList.remove('clean')
    }
  })
  let last = performance.now()
  function tick(now) {
    const dt = Math.min(0.065, (now - last) * 0.001)
    last = now
    const live = !paused && !editor.sculpt
    if (live || dirty) {
      if (import.meta.env.DEV) debugPanel.beginFrame()
      if (live) time.value += dt
      move(dt)
      // 多个鼠标事件最多触发一次网格更新。结束笔画时再更新整缸阴影。
      if (terrainDirty) {
        system.shared.contours.value = editor.contours
        garden.update(history.state, editor.sandOnly)
        terrainDirty = false
      }
      animals.visible = false
      if (shadowDirty) {
        system.bake(gl, inner, camera)
        shadowDirty = false
      }
      animals.visible = !editor.sculpt
      feeder.update(live ? dt : 0, editor.sculpt)
      // 干缸编辑期间没有鱼活动，等到注水时才重建障碍高度图。
      if (animals.visible && habitatDirty) {
        fish.setHabitat(garden.habitat(history.state.heights))
        habitatDirty = false
      }
      if (animals.visible) {
        fish.update(live ? dt : 0)
        const report = fish.mealReport()
        if ($('mealStatus').textContent !== report) {
          $('mealStatus').textContent = report
          $('mealStatus').hidden = !report
        }
      }
      render(gl, camera, inner, system.shared)
      if (editor.sculpt) editor.refreshCursor()
    }
    requestAnimationFrame(tick)
  }
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    fail('WebGL context lost')
  })
  canvas.addEventListener('webglcontextrestored', () => location.reload())
  tick(last)
  $('splash').classList.add('done')
}
start().catch(fail)
