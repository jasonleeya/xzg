import * as THREE from 'three'
import { images, plantModel, icons as ICONS } from './resources.ts'
import { createGLTFLoader } from './gltfLoader.ts'
import { plantLibrary } from './aquascape/plants.ts'
import { createHistory } from './editor/state.ts'
import { heightAt } from './editor/terrain.ts'
import { createEditor } from './editor/controller.ts'
import { makeWater, time, wrapPhases, stepRipples, lamp, lampColor, ambient } from './water/optics.ts'
import { roomScene } from './room.ts'
import { materialSystem } from './water/materials.ts'
import { makeGarden } from './aquascape/garden.ts'
import { makeLamp } from './aquascape/lamp.ts'
import { makeFish } from './fish/fish.ts'
import { loadFishModels, releaseTemplateCpuCopies } from './fish/fishAssets.ts'
import { createFeeder } from './feeder/controller.ts'
import { observationHints } from './hints.ts'
import { makeParticles } from './water/particles.ts'
import { createControls } from './controls.ts'
import { createInspect } from './inspect.ts'
import { createUi } from './ui.ts'
const $ = (id) => document.getElementById(id) as FlexibleElement
const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches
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
  const gl = new THREE.WebGLRenderer({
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
  const room = new THREE.Scene(),
    inner = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(30, 1, 0.03, 110)
  // The imported GLB uses standard PBR materials while the aquarium surfaces
  // use custom shaders. A soft underwater fill keeps the GLB texture visible.
  const neonFill = new THREE.AmbientLight(0xffffff, 1.45)
  const neonKey = new THREE.DirectionalLight(0xfff3dc, 1.8)
  neonKey.position.set(-0.6, 2.1, 1.2)
  inner.add(neonFill, neonKey)
  // 图片与手部模型的开发、发布路径都由 Vite 解析。
  // 鱼模型体积最大（下载加高分辨率解码），先于贴图启动，两路并行。
  const system = materialSystem({})
  const templatesPromise = loadFishModels(createGLTFLoader(), system.shared)
  const plantsPromise = createGLTFLoader()
    .loadAsync(plantModel)
    .then(({ scene }) => plantLibrary(scene))
  const loader = new THREE.TextureLoader()
  const textures: Record<string, THREE.Texture> = {}
  await Promise.all(
    Object.entries(images).map(async ([k, url]) => {
      let tex = await loader.loadAsync(url)
      tex.wrapS = THREE.RepeatWrapping
      tex.wrapT = k === 'room' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
      tex.anisotropy = k === 'room' ? 1 : 4
      textures[k] = tex
    }),
  )
  const { room: env, setDrained } = roomScene(room, textures)
  const render = makeWater(room, env)
  system.setTextures(textures)
  // 固定造景、游动生物分组管理，阴影烘焙只看造景组。
  const gardenGroup = new THREE.Group()
  const animals = new THREE.Group()
  inner.add(gardenGroup, animals)
  let storage
  try {
    storage = window.localStorage
  } catch {}
  const history = createHistory(storage)
  if (history.warning) notify(history.warning)
  const garden = makeGarden(gardenGroup, system.create(), await plantsPromise)
  const ground = (x, z) => heightAt(history.state.heights, x, z)
  // 等并行加载中的鱼模型就绪，并释放 CPU 侧的贴图解码副本。
  const boundTemplates = await templatesPromise
  releaseTemplateCpuCopies(gl, boundTemplates)
  const fish = makeFish(animals, system, ground, boundTemplates)
  fish.setCounts(history.state.life)
  makeParticles(animals, system.shared)
  let habitatDirty = true
  let terrainDirty = true,
    shadowDirty = true
  let paused = reduce,
    dirty = true
  const redraw = () => {
    dirty = true
  }
  const mealStatus = $('mealStatus') as FlexibleElement
  const feeder = await createFeeder({ canvas, camera, room, fish, redraw, notify })
  // 背夹水草灯：灯体在房间景，聚光灯在内景照亮鱼群；强度与色温由设置面板驱动。
  const lampFixture = makeLamp(room, inner)
  // 色温以原始主灯色（0xfff3dc 暖白）为基准插值：Color.set/lerp 走
  // sRGB→线性转换，色温归零时精确还原初始观感（setRGB 不做转换，会漂移）。
  const keyNeutral = new THREE.Color(0xfff3dc)
  const keyWarm = new THREE.Color(0xffd9a8)
  const keyCool = new THREE.Color(0xcfe6ff)
  const stripWarm = new THREE.Color(0xffdba8)
  const stripCool = new THREE.Color(0xd6e8ff)
  const setLamp = (intensity: number, tone: number) => {
    lamp.value = intensity
    const warm = new THREE.Vector3(1.18, 1.0, 0.74)
    const cool = new THREE.Vector3(0.82, 0.94, 1.22)
    const s = Math.max(-1, Math.min(1, tone))
    const mixTo = (k: number) => (s < 0 ? 1 + (warm.getComponent(k) - 1) * -s : 1 + (cool.getComponent(k) - 1) * s)
    lampColor.value.set(mixTo(0), mixTo(1), mixTo(2))
    // neonFill 是环境光：由环境光滑杆驱动，只有水草灯（neonKey/聚光灯）随灯光亮度。
    neonKey.intensity = 1.8 * intensity
    neonKey.color.copy(keyNeutral).lerp(s < 0 ? keyWarm : keyCool, Math.abs(s))
    lampFixture.setLamp(intensity, tone, keyNeutral, s < 0 ? stripWarm : stripCool, Math.abs(s))
  }
  // 环境光入口：滑杆与未来的真实时间（昼夜）控制器共用。
  const setAmbient = (intensity: number) => {
    ambient.value = intensity
    neonFill.intensity = 1.45 * intensity
  }
  let debugPanel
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
      ui.setPanel(false)
      resize()
      controls.applyDry(editor.sculpt, setDrained)
      terrainDirty = shadowDirty = true
      controls.move(0)
      // move() 的缓动由 controls 继续推进，切换标签仍需绘制一帧，包括暂停时。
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
  // controls 持有相机机位与指针输入，ui 持有常驻界面。两者只在事件里
  // 回调 main 的编排函数，晚于编辑器创建不会有初始化顺序问题。
  const controls = createControls({
    canvas,
    camera,
    editor,
    feeder,
    room,
    scare: fish.scare,
    notify,
    isPaused: () => paused,
    unpause: () => ui.pause(false),
    redraw,
    reduce,
    closePanels: () => ui.setPanel(false),
  })
  const ui = createUi({
    editor,
    notify,
    redraw,
    isPaused: () => paused,
    setPaused: (v) => (paused = v),
    toggleFeed,
    exitModes: () => feedMode(false),
    choose: controls.choose,
    onLamp: setLamp,
    onAmbient: setAmbient,
    closeDebug: () => {
      if (import.meta.env.DEV) debugPanel.close()
    },
  })
  if (import.meta.env.DEV) {
    const { installDebug } = await import('./debug/install.ts')
    debugPanel = installDebug(fish.diagnostics, feeder, () => ui.setPanel(false), {
      renderer: gl,
      time,
      isPaused: () => paused,
    })
  }
  // 悬停检视与生物列表：悬停弹出个体信息卡，列表条目高亮物种。
  const inspect = createInspect({
    canvas: canvas as HTMLCanvasElement,
    camera,
    fishes: () => fish.all(),
    shrimps: () => fish.shrimps(),
    blocked: () => editor.sculpt || feeder.active,
  })
  observationHints()
  function feedMode(active) {
    if (active === feeder.active) return
    if (!active) controls.stopFeedHold()
    feeder.setActive(active)
    if (active) ui.setPanel(false)
    controls.feedCamera(active)
  }
  function toggleFeed() {
    if (!editor.active) feedMode(!feeder.active)
  }
  document.addEventListener('contextmenu', (e) => {
    if (!feeder.active) return
    e.preventDefault()
    feedMode(false)
    controls.choose(1)
  })
  window.addEventListener('resize', resize)
  resize()
  function resize() {
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight)
    camera.aspect = w / h
    const ratio = Math.min(devicePixelRatio, 1.8, Math.sqrt(2140000 / (w * h)))
    gl.setPixelRatio(ratio)
    gl.setSize(w, h, false)
    redraw()
  }
  let last = performance.now()
  function tick(now) {
    const dt = Math.min(0.065, (now - last) * 0.001)
    last = now
    const live = !paused && !editor.sculpt
    if (live || dirty) {
      if (import.meta.env.DEV) debugPanel.beginFrame()
      if (live) time.value += dt
      // 着色器消费的是卷绕相位与涟漪年龄，time 原始值只在 JS 侧累加。
      wrapPhases(time.value)
      stepRipples(time.value)
      dirty = false
      // 相机仍在缓动时保持下一帧绘制，包括暂停状态下的机位切换。
      if (controls.move(dt)) dirty = true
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
        if (mealStatus.textContent !== report) {
          mealStatus.textContent = report
          mealStatus.hidden = !report
        }
      }
      render(gl, camera, inner, system.shared)
      if (editor.sculpt) editor.refreshCursor()
    }
    // 检视在暂停时也保持可用：拾取、标签与列表跟随每帧刷新。
    inspect.update()
    requestAnimationFrame(tick)
  }
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    fail('WebGL context lost')
  })
  canvas.addEventListener('webglcontextrestored', () => location.reload())
  tick(last)
  $('splash').classList.add('done')
  // 开发期性能探针：调试脚本通过 CDP 采样并读取 renderer.info。
  if (import.meta.env.DEV) {
    ;(window as unknown as Record<string, unknown>).__renderer = gl
    // WebGPU 迁移可行性探测（阶段 0）：积累真实环境的支持覆盖率。
    ;('gpu' in navigator
      ? (navigator as { gpu: { requestAdapter(): Promise<unknown> } }).gpu
        .requestAdapter()
        .then((a) => console.info('WebGPU 适配器可用:', a ? '是' : '否'))
        .catch(() => console.info('WebGPU 探测失败，走 WebGL2'))
      : Promise.resolve(console.info('WebGPU 不可用：将依赖 WebGL2 降级'))
    ).catch(() => {})
  }
}
start().catch(fail)
