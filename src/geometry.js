import * as T from 'three'
export const V = (...args) => new T.Vector3(...args)
let seed = 78621
// 生成固定造景时保持随机序列可复现，重建地形不会更换石纹和叶片。
export function resetSeed(value = 78621) {
  seed = value
}
export const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
export const rnd = (a, b) => a + (b - a) * rand()
export const mul = (c, x) => c.map((y) => y * x)
export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
// 把许多小物体合为一张索引网格，减少绘制调用。
// info.x 是材质编号，0 砂面、1 岩石、2 碎砾、3 水草、4 鱼身、5 鱼鳍、6 眼睛、7 虾和食物，8 沉木。
// info.y 由同一材质自行解释，例如水草用它控制弯曲，砂面用它控制遮蔽。
export class Batch {
  constructor() {
    this.positions = []
    this.uvs = []
    this.colors = []
    this.attributes = []
    this.indices = []
    this.roots = []
  }
  // 同一石块 / 植株的顶点使用共同的基点。改砂只平移整组，避免拉长叶片。
  anchor(x, z) {
    this.roots.push({ x, z, start: this.positions.length })
  }
  vertex(p, c, id, y = 1, u = 0, v = 0) {
    this.positions.push(p.x, p.y, p.z)
    this.colors.push(...c)
    this.attributes.push(id, y)
    this.uvs.push(u, v)
    return this.positions.length / 3 - 1
  }
  quad(n, w, reverse = false) {
    if (reverse) this.indices.push(n, n + w, n + 1, n + 1, n + w, n + w + 1)
    else this.indices.push(n, n + 1, n + w, n + 1, n + w + 1, n + w)
  }
  grid(nx, ny, gen, rev = false) {
    const start = this.positions.length / 3
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        gen(i / nx, j / ny, i, j)
        if (i < nx && j < ny) this.quad(start + j * (nx + 1) + i, nx + 1, rev)
      }
  }
  ellipsoid(p, rx, ry, rz, c, id, steps = 10) {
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
  mesh(material, scene) {
    let geom = new T.BufferGeometry()
    for (const [key, array, sz] of [
      ['position', this.positions, 3],
      ['uv', this.uvs, 2],
      ['tint', this.colors, 3],
      ['info', this.attributes, 2],
    ])
      geom.setAttribute(key, new T.Float32BufferAttribute(array, sz))
    geom.setIndex(this.indices)
    geom.computeVertexNormals()
    const mesh = new T.Mesh(geom, material)
    mesh.frustumCulled = false
    scene?.add(mesh)
    return mesh
  }
}
