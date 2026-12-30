import * as THREE from 'three'
// 快捷构造三维向量。参数可选，等价于 GLSL 的 vec3 书写习惯。
export const V = (...args: [x?: number, y?: number, z?: number]) => new THREE.Vector3(...args)
let seed = 78621
// 生成固定造景时保持随机序列可复现，重建地形不会更换石纹和叶片。
export function resetSeed(value = 78621) {
  seed = value
}
// 线性同余伪随机数。固定种子让造景在导入导出、刷新页面后完全一致。
export const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
export const rnd = (a: number, b: number) => a + (b - a) * rand()
export const mul = (c: number[], x: number) => c.map((y) => y * x)
export const mix = (a: number[], b: number[], t: number) =>
  a.map((v, i) => v + (b[i] - v) * t)

// 把许多小物体合为一张索引网格，减少绘制调用。
// info.x 是材质编号，0 砂面、1 岩石、2 碎砾、3 水草、4 鱼身、5 鱼鳍、6 眼睛、7 虾和食物，8 沉木。
// info.y 由同一材质自行解释，例如水草用它控制弯曲，砂面用它控制遮蔽。
export class Batch {
  positions: number[] = []
  uvs: number[] = []
  colors: number[] = []
  attributes: number[] = []
  indices: number[] = []
  roots: { x: number; z: number; start: number }[] = []

  // 同一石块 / 植株的顶点使用共同的基点。改砂只平移整组，避免拉长叶片。
  anchor(x: number, z: number) {
    this.roots.push({ x, z, start: this.positions.length })
  }
  vertex(p: THREE.Vector3, c: number[], id: number, y = 1, u = 0, v = 0) {
    this.positions.push(p.x, p.y, p.z)
    this.colors.push(...c)
    this.attributes.push(id, y)
    this.uvs.push(u, v)
    return this.positions.length / 3 - 1
  }
  quad(n: number, w: number, reverse = false) {
    if (reverse) this.indices.push(n, n + w, n + 1, n + 1, n + w, n + w + 1)
    else this.indices.push(n, n + 1, n + w, n + 1, n + w + 1, n + w)
  }
  grid(nx: number, ny: number, gen: (s: number, t: number, i: number, j: number) => void, rev = false) {
    const start = this.positions.length / 3
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        gen(i / nx, j / ny, i, j)
        if (i < nx && j < ny) this.quad(start + j * (nx + 1) + i, nx + 1, rev)
      }
  }
  ellipsoid(
    p: THREE.Vector3,
    rx: number,
    ry: number,
    rz: number,
    c: number[],
    id: number,
    steps = 10,
  ) {
    this.grid(steps, Math.ceil(steps * 0.62), (s, t) => {
      let u = s * 6.283185,
        v = t * Math.PI
      this.vertex(
        V(
          p.x + rx * Math.sin(v) * Math.cos(u),
          p.y + ry * Math.cos(v),
          p.z + rz * Math.sin(v) * Math.sin(u),
        ),
        c,
        id,
        1,
        s,
        t,
      )
    })
  }
  mesh(material: THREE.Material, scene?: THREE.Scene) {
    let geom = new THREE.BufferGeometry()
    for (const [key, array, sz] of [
      ['position', this.positions, 3],
      ['uv', this.uvs, 2],
      ['tint', this.colors, 3],
      ['info', this.attributes, 2],
    ] as [string, number[], number][])
      geom.setAttribute(key, new THREE.Float32BufferAttribute(array, sz))
    geom.setIndex(this.indices)
    geom.computeVertexNormals()
    const mesh = new THREE.Mesh(geom, material)
    mesh.frustumCulled = false
    scene?.add(mesh)
    return mesh
  }
}
