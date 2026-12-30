import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { handModel } from '../resources.ts'

// 瓶贴绕瓶身重复两次，让从两侧都能看见锦鲤。不同饲料使用不同的色带。
function labelMap() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 640
  const ctx = canvas.getContext('2d')
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = THREE.RepeatWrapping
  map.repeat.x = 2
  map.anisotropy = 4
  function draw(kind) {
    const color = { mixed: '#14635b', floating: '#297592', sinking: '#905532' }[kind]
    ctx.fillStyle = '#fff5dc'
    ctx.fillRect(0, 0, 512, 640)
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 512, 185)
    ctx.fillRect(0, 560, 512, 80)
    ctx.fillStyle = '#edb65b'
    ctx.fillRect(0, 195, 512, 9)
    ctx.fillRect(0, 538, 512, 9)
    ctx.textAlign = 'center'
    ctx.fillStyle = '#fff5dc'
    ctx.font = 'bold 78px "Microsoft YaHei", sans-serif'
    ctx.fillText('溪 境', 256, 119)
    ctx.font = 'bold 35px sans-serif'
    ctx.fillText('A Q U A R I U M', 256, 613)
    ctx.fillStyle = color
    ctx.fill(
      new Path2D(
        'M88 380 Q210 197 358 350 Q410 312 441 286 Q415 360 444 430 Q400 414 358 382 Q230 533 88 380',
      ),
    )
    ctx.fillStyle = '#e5703c'
    ctx.fill(new Path2D('M88 380 Q157 294 215 300 Q158 346 217 433 Q150 434 88 380'))
    ctx.fillStyle = '#fff5dc'
    ctx.beginPath()
    ctx.arc(145, 371, 13, 0, Math.PI * 2)
    ctx.fill()
    map.needsUpdate = true
  }
  draw('mixed')
  return { map, draw }
}

function surface(group, profile, material, segments = 48) {
  const shape = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  )
  const mesh = new THREE.Mesh(shape, material)
  group.add(mesh)
  return mesh
}

// 坐标以毫米绘制。瓶口在局部原点，整组绕出口轻转，撒粮时不会改变落点。
export async function makeBottle() {
  const { scene: hand } = await new GLTFLoader().loadAsync(handModel)
  // 模型内保存了指甲、肤色和握持时的接触阴影，使用非金属表面保留顶点色。
  hand.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    const material = mesh.material as THREE.MeshStandardMaterial
    material.metalness = 0
    material.roughness = 0.64
  })
  const grip = new THREE.Group()
  const label = labelMap()
  const enamel = (color, roughness = 0.45) => new THREE.MeshStandardMaterial({ color, roughness })
  const amber = enamel(0x9f4922, 0.28)
  const jade = enamel(0x105750, 0.32)
  const gold = enamel(0xf4ae4e)
  const paper = new THREE.MeshStandardMaterial({ map: label.map, roughness: 0.7 })
  surface(
    grip,
    [
      [0, -74],
      [25, -74],
      [29, -73],
      [30.5, -70],
      [30.5, 62],
      [30, 66],
      [27, 69],
      [20, 72],
      [19, 78],
      [0, 78],
    ],
    amber,
  )
  surface(
    grip,
    [
      [30.7, -60],
      [30.7, 60],
    ],
    paper,
  )
  surface(
    grip,
    [
      [30.7, -67],
      [30.7, -63],
    ],
    gold,
  )
  // 防滑盖、金色封圈、收窄的出粮嘴与暗色内孔。
  surface(
    grip,
    [
      [19, 74],
      [24, 74],
      [25, 76],
      [25, 89],
      [24, 91],
      [15, 92],
      [11, 97],
      [10, 106],
      [7, 106],
      [7, 98],
    ],
    jade,
  )
  surface(
    grip,
    [
      [25.3, 75],
      [25.3, 78],
    ],
    gold,
  )
  surface(
    grip,
    [
      [0, 99],
      [7.1, 99],
    ],
    enamel(0x311c12),
  )
  const ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 10, 1.4), jade, 42)
  for (let i = 0; i < ribs.count; i++) {
    const a = (i * 2 * Math.PI) / ribs.count
    ribs.setMatrixAt(
      i,
      new THREE.Matrix4().makeRotationY(a).setPosition(25 * Math.sin(a), 84, 25 * Math.cos(a)),
    )
  }
  grip.add(ribs)
  hand.scale.setScalar(1000)
  // 倒持：拇指、食指靠近瓶底，小指靠近瓶口。仅保留手腕处的短袖口。
  const holder = new THREE.Group()
  // 仅沿瓶身轴向镜头转动手腕，保持出粮方向不变。
  holder.rotation.set(0, THREE.MathUtils.degToRad(18), Math.PI, 'YXZ')
  holder.add(hand)
  addCuff(holder)
  grip.add(holder)

  const pivot = new THREE.Group()
  grip.position.y = -106
  pivot.add(grip)
  pivot.scale.setScalar(0.004)
  // 瓶口朝左下，掌心环握，腕部朝屏幕右侧。
  const spout = new THREE.Vector3(-0.68, -0.8, 0.4).normalize()
  const palm = new THREE.Vector3().crossVectors(spout, new THREE.Vector3(1, 0, -0.7)).normalize()
  const wrist = new THREE.Vector3().crossVectors(palm, spout)
  pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(palm, spout, wrist))
  const root = new THREE.Group()
  root.add(pivot)
  return { root, setType: label.draw }
}

function addCuff(grip) {
  const sleeve = new THREE.Group()
  sleeve.position.set(43, -1, 93)
  sleeve.rotation.x = Math.PI / 2
  grip.add(sleeve)
  const knit = new THREE.MeshStandardMaterial({ color: 0x315652, roughness: 0.94 })
  const cuff = surface(
    sleeve,
    [
      [0, 0],
      [36, 0],
      [39, 1],
      [40, 5],
      [40, 22],
      [38, 25],
      [0, 25],
    ],
    knit,
    96,
  )
  cuff.scale.x = 0.81
  const p = cuff.geometry.attributes.position
  for (let i = 0; i < p.count; i += 2) {
    p.setXYZ(i, p.getX(i) * 1.018, p.getY(i), p.getZ(i) * 1.018)
  }
  cuff.geometry.computeVertexNormals()
}
