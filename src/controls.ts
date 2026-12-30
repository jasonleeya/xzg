import * as THREE from 'three'
import { dry, disturb, H } from './water/optics.ts'
import { dryViews, poseDryCamera } from './editor/camera.ts'

// 观察相机与指针输入。预设机位、缓动、触控手势和投喂长按都由这里持有，
// main.js 只负责装配场景、渲染循环和模式编排。goal 数组是模块私有状态，
// 对外只暴露方法，避免外部持有被整体重赋值后的旧引用。
export function createControls({
  canvas,
  camera,
  editor,
  feeder,
  notify,
  isPaused,
  unpause,
  redraw,
  reduce,
  closePanels,
}) {
  const clamp = THREE.MathUtils.clamp
  const presets = [
    [0.502, 0.276, 0.938],
    [0, 0.046, 1.09],
    [Math.PI / 2, 0.076, 1.0],
    [0, 1.37, 1.08],
  ]
  let current = [...presets[0]],
    goal = [...presets[0]]
  const views = Array.from(document.querySelectorAll('[data-view]')) as FlexibleElement[]
  let beforeFeeding = null
  let dryView = 3
  let rememberedPose = [...dryViews[3]]
  let selected = 0

  function choose(i) {
    beforeFeeding = null
    selected = i
    // 自由旋转时 i 为 -1，清除所有预设按钮的选中态。
    views.forEach((btn, k) => btn.setAttribute('aria-pressed', String(i === k)))
    if (i >= 0) {
      goal = [...(dry.value ? dryViews : presets)[i]]
      goal[0] += Math.round((current[0] - goal[0]) / (2 * Math.PI)) * 2 * Math.PI
      if (reduce) current = [...goal]
    }
    redraw()
  }

  // 干缸造景与注水观察之间的机位交接。setDrained 由房间负责水面显隐。
  function applyDry(drained, setDrained) {
    if (drained === dry.value) return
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

  // 投喂模式的机位部分。进入时正视缸口并记住旧机位，退出时还原。
  function feedCamera(active) {
    if (active) {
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

  // 返回是否仍在缓动，调用方据此决定是否继续绘制下一帧。
  function move(dt) {
    // 开始一笔后固定相机，避免视角切换的缓动把笔迹带偏。
    if (editor.painting) goal = [...current]
    let easing = false
    for (let i = 0; i < 3; i++) {
      let d = goal[i] - current[i]
      if (Math.abs(d) < 0.00009) current[i] = goal[i]
      else {
        current[i] += d * (1 - Math.exp(-10 * dt))
        easing = true
      }
    }
    const [az, el, zoom] = current
    if (editor.sculpt) {
      poseDryCamera(camera, canvas, current)
      return easing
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
    return easing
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
        if (success && isPaused()) unpause()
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
    closePanels()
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
      if (originOverOpening && feeder.pour(e) && isPaused()) unpause()
    } else if (!editor.sculpt && click && !isPaused()) {
      const ray = new THREE.Raycaster()
      ray.setFromCamera(
        {
          x: (e.clientX / canvas.clientWidth) * 2 - 1,
          y: 1 - (e.clientY / canvas.clientHeight) * 2,
        } as THREE.Vector2,
        camera,
      )
      const hit = ray.ray.intersectPlane(
        new THREE.Plane(new THREE.Vector3(0, 1, 0), -H),
        new THREE.Vector3(),
      )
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
  views.forEach(
    (btn, i) =>
      (btn.onclick = () => {
        if (!editor.painting) choose(i)
      }),
  )
  return { choose, applyDry, feedCamera, move, stopFeedHold }
}
