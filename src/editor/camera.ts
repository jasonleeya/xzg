import { Vector3, PerspectiveCamera } from 'three'
import { W, D, RIM } from '../water/optics.ts'

// 编辑的正面和侧面保留很小的俯角，既能看砂层剖面，也能点中上表面。
export const dryViews: [number, number, number][] = [
  [0.52, 0.46, 1],
  [0, 0.13, 1],
  [Math.PI / 2, 0.14, 1],
  [0, Math.PI / 2, 1],
]
const corner = new Vector3()
// 机位参数 [方位角, 俯仰角, 缩放]，与 controls.js 的 presets 同一格式。
export function poseDryCamera(
  camera: PerspectiveCamera,
  canvas: HTMLCanvasElement,
  [az, el, zoom]: number[],
) {
  const dist = 15.5
  const center = RIM / 2
  const sin = Math.sin,
    cos = Math.cos
  camera.position.set(dist * sin(az) * cos(el), center + dist * sin(el), dist * cos(az) * cos(el))
  // 俯视到 90° 时仍有明确的屏幕上方，不会在极点突然翻滚。
  camera.up.set(-sin(az) * sin(el), cos(el), -cos(az) * sin(el))
  camera.lookAt(0, center, 0)
  camera.updateMatrixWorld()

  const height = canvas.clientHeight
  const top = height < 300 ? 12 : height < 600 ? 53 : 77
  const bottom = height < 300 ? 48 : height < 600 ? 92 : height < 675 ? 102 : 138
  const safe = Math.max(0.48, 1 - (top + bottom) / height)
  let extent = 0
  for (const x of [-W, W])
    for (const y of [0, RIM])
      for (const z of [-D, D]) {
        corner.set(x, y, z).applyMatrix4(camera.matrixWorldInverse)
        extent = Math.max(
          extent,
          Math.abs(corner.x) / (-corner.z * camera.aspect * 0.925),
          Math.abs(corner.y) / (-corner.z * safe * 0.96),
        )
      }
  camera.fov = (360 / Math.PI) * Math.atan(extent / zoom)
  camera.updateProjectionMatrix()
  // 从侧面放大时让焦点落在砂面，避免把需要编辑的部分挤出屏幕。
  const focus = corner.set(0, 0.21, 0).applyMatrix4(camera.matrixWorldInverse)
  const offset = ((zoom - 1) * focus.y) / (-focus.z * extent)
  camera.projectionMatrix.elements[9] = (top - bottom) / height + offset
  // 射线拾取与绘制使用相同的偏移投影。
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
}
