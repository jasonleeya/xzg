# 从 Blender 导入淡水鱼

每个鱼种使用一个 GLB。以孔雀鱼为例，把模型放到 `assets/fish/guppy.glb`，刷新[开发页面](http://127.0.0.1:5173/)，打开「造景 → 生物」，点击「孔雀鱼」旁的加号即可。更换模型时覆盖同名文件，再刷新页面。发布版需要重新运行 `npm run build`。

项目自带的霓虹灯鱼就是 `assets/fish/neon.glb`。加载器识别到原有的八节骨架、`MouthOpen` 且没有动画片段时，会用代码驱动摆尾和张嘴。换成自己制作的模型时，按下方规则导出 `Swim` 和 `Bite` 即可。缺少 GLB 时，锦鲤沿用程序生成的外形，其他鱼种暂用占位外形。

## Blender 导出设置

1. 让鱼头朝 **+X**，背鳍朝 **+Z**。只选中鱼和所需的骨架，排除灯光、相机和辅助物体。
2. 在「文件 → 导出 → glTF 2.0」中选择 **glTF Binary (.glb)**，勾选「选中的物体」和 **+Y Up**，关闭 **Draco** 压缩。导出后鱼头应朝 +X，背鳍朝 +Y。游戏会自动居中并按鱼种的展示体长缩放。
3. 将程序纹理烘焙成图像贴图，接到原理化 BSDF 的基础色，随 GLB 一起导出。要分别控制尾鳍和其他鳍的透明度，给它们分配独立材质，设置各自的 Alpha 和透明混合模式，确认导出的材质为 `BLEND`。Alpha 越低越透明。
4. 把摆尾动作烘焙为骨骼或形态键的关键帧，导出名为 `Swim` 的原地循环动画。另将张嘴到闭嘴导出为 `Bite`，吞食时播放一次。没有游泳动画时整条鱼会随路径移动，身体不会自动摆动。

## 文件名对照

文件直接放在 `assets/fish/` 下，保留下列小写字母和下划线。

| 鱼种 | 文件名 | 鱼种 | 文件名 |
| --- | --- | --- | --- |
| 霓虹灯鱼（红绿灯鱼） | `neon.glb` | 宝莲灯鱼 | `cardinal.glb` |
| 孔雀鱼 | `guppy.glb` | 月光鱼 | `platy.glb` |
| 剑尾鱼 | `swordtail.glb` | 斗鱼 | `betta.glb` |
| 斑马鱼 | `zebra_danio.glb` | 三角灯鱼 | `harlequin_rasbora.glb` |
| 青铜鼠鱼 | `bronze_corydoras.glb` | 蜜丽鱼 | `honey_gourami.glb` |
| 丽丽鱼 | `dwarf_gourami.glb` | 神仙鱼 | `angelfish.glb` |
| 金鱼 | `goldfish.glb` | 锦鲤 | `koi.glb` |

## 同一模型的多套花色（可选）

只有放进 `assets/fish/<id>.glb` 的自定义模型会读取外部花色。贴图路径为 `assets/fish/<id>/<材质名>/<花色名>.png`。材质名须与 GLB 中的材质名完全一致，区分大小写。鱼身需要先展开 UV。

例如，自制锦鲤模型使用 `Body` 鱼身材质和 `CaudalFin` 尾鳍材质，按下面的结构放置文件。

```text
assets/fish/
  koi.glb
  koi/
    Body/
      红白.png
      丹顶.png
    CaudalFin/
      红白.png
      丹顶.png
```

同名 PNG 会组合成一套花色，同种鱼按个体顺序轮换花色。只想替换鱼身时，省略 `CaudalFin/` 即可。贴图沿用原材质的基础色乘色和透明设置。

**现有锦鲤素材** `assets/koi-high-detail.glb` 在 GLB 坐标中鱼头朝 +X，背鳍指向 −Z。导入 Blender 后，先将整条鱼转到背鳍朝 Blender 的 +Z。鱼身使用顶点颜色，没有 UV。若要按上例换花色，请展开 UV、将鱼身材质命名为 `Body`，并检查顶点色是否影响贴图颜色。该文件只有 `Bite` 动画，需要摆尾时请添加 `Swim`，再导出为 `assets/fish/koi.glb`。
