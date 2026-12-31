# 心之缸 · 配置与调试

想先试效果，在开发页按 **F2**。想永久保存，在 `src/config/` 里修改相应文件。下面的路径以这个文件夹为起点。

## 快速定位

| 要改什么 | 文件 | 常用字段 |
| --- | --- | --- |
| 生物总量、景物、卵石、底床、撤销 | `game.ts` 的 `aquarium` | `maxLife`、`maxItems`、`maxPebbles`、`maxLayers`、`undoSteps` |
| 新缸放多少鱼虾和石子 | `game.ts` 的 `aquarium` | `initialLife`、`initialPebbles` |
| 每次投粮、下沉、漂浮、清理、敲击 | `game.ts` 的 `feed` | `portion`、`maxPellets`、`sinkSpeed`、`floatSeconds`、`drift`、`expireSeconds`、`knock` |
| 所有鱼、大小鱼的默认值 | `fish/index.ts` | `fishCommon` 和 `sizeOverrides` |
| 霓虹灯鱼、锦鲤 | `fish/neon.ts`、`fish/koi.ts` | `speedMultiplier`、`satietyGain`、`noticeRange`、`burst` |
| 虾类共用参数、樱花虾 | `shrimp/index.ts`、`shrimp/cherry.ts` | `crawlSpeed`、`swimSpeed`、`eatSeconds`、`shelterSeconds` |
| 可放置造景的分类默认值和存档顺序 | `scenery.ts` | `sceneryDefaults` 和 `sceneryOverrides` |
| 红宫廷、苦草、水榕 | `plants/scarletRotala.ts`、`plants/fineVallisneria.ts`、`plants/miniAnubias.ts` | `height`、`widthScale`、`color`，另有茎节密度或分阶段叶片数 |
| 青龙石、沉木、卵石 | `rocks/standingPeak.ts`、`wood/archedLog.ts`、`pebbles/ivory.ts` | 岩石形态、枝干控制点、卵石配色 |

当前项目保留原有开局。鱼虾共用 64 个名额，新缸有 7 条锦鲤、12 条霓虹灯鱼、0 只虾。每次投喂 10 粒，同时最多有 768 粒。初始数量超过总量时，依照 `initialLife` 中的顺序分配。修改初始值不会往已有存档里加鱼。

## 模型水草和硬景

在造景编辑器打开「水生植物 → 更多水草」，从款式列表选择模型。三种生长阶段、缩放、旋转、撤销和存档都可用。在开发页按 F2，进入「游戏配置 → 水草」即可查看模型文件、款式和参数来源。

| 款式 | 配置文件 | 原始成株高度 |
| --- | --- | ---: |
| 矮牛毛毡 | `plants/hairgrass.ts` | 4.6 cm |
| 小水榕 | `plants/anubias.ts` | 8.5 cm |
| 温蒂椒草 | `plants/cryptocoryne.ts` | 13.5 cm |
| 铁皇冠 | `plants/javaFern.ts` | 21 cm |
| 红丁香 | `plants/ludwigia.ts` | 24 cm |
| 虎纹苦草 | `plants/vallisneria.ts` | 35.5 cm |

`height` 是整株标称高度，`burial` 控制埋根深度，`spread` 为冠幅倍率，`flex` 决定随水流摆动的幅度。高株接近水面会自动压缩高度。虾会在草根躲藏，能沿高株的叶柄、中脉或主茎攀爬。矮牛毛毡可以穿过，始终只提供遮蔽。

六种模型共用 `assets/plants.glb` 和 `assets/leaves.webp`。在项目根目录运行 `python scripts/pack_plants.py <原始六份GLB所在文件夹>` 可重新打包，需要 Pillow。脚本按这套 Blender 模型的茎叶拓扑提取攀爬路线。修改拓扑后要复核路径数量和实际爬行。

`rocks/` 控制四款青龙石的尺寸、倾斜与次石。`wood/` 控制沉木主干曲线、粗细和侧枝数量。预设石群使用独立构图，预设前景的模型水草和拱桥沉木复用款式配置。原有造景款式编号保持不变。

## 先用 F2 调试

1. 在项目根目录运行 `npm run dev`，打开开发页，退出造景编辑和纯净模式，按 F2 或点击调试图标。
2. **运行总览、游戏配置、投喂** 可以同时展开。关闭面板按 Esc 或 F2。收起运行总览后就会暂停性能采样。
3. 展开 **游戏配置**，选择分类和具体品种。顶部显示对应文件路径。悬停某行能看到字段名。数字输入框用于临时调整，可直接观察缸内已存在的个体。速度在后续运动决策生效，进食相关值在下一次对应判定生效。暂停时需继续播放才能看到运动。
4. 展开 **投喂**，可选择所有生物、某一品种或单个个体，调整饱食度、清除冷却、清空鱼粮。下方是全缸的鱼粮参数和鱼类进食默认值。虾类代谢与消化参数独立。
5. **还原此品种** 清除该品种临时调整，重新继承当前默认值。**还原投喂参数** 清除投喂区的默认值调整，保留品种专属调整。刷新会清除两种临时调整。调试数值不会写入配置文件和造景存档。

容量、模型体长、花色和几何结构等只读参数需要修改源文件并刷新。正式发布还需重新构建。

## 覆盖顺序与单位

鱼类按鱼类通用值 → 体型值 → 品种文件合并。虾和造景按分类默认值 → 品种或款式文件合并。**只写想改的字段**，删除覆盖字段即可恢复继承。即使显式填写的数字与默认值相同，该字段也会保留独立配置。数组和嵌套对象整体替换，避免混用不同款式的叶片数、颜色或主干控制点。

调试面板的全缸调整只影响仍继承相关默认值的鱼，单种临时调整优先级最高。字段下方会显示分类默认、体型默认、单独配置、全缸调整或临时调整。

- 体长 `displayLengthCm` 用厘米，个体保留一定体型差异。其他距离用场景单位，1 单位约为 25 厘米。速度用场景单位每秒，时长用秒。
- `speedMultiplier` 乘以个体基础速度。虾的倍率同时影响爬行、追食和游动。鱼的 `satietyGain` 是每粒增加的百分点，`decay` 是每模拟分钟消耗的百分点。
- 生物的 `color` 用于目录色标。模型花纹由资产管理。造景颜色使用线性 RGB 三元组，卵石颜色使用十六进制列表。
- `fish/koi.ts` 中 `burst` 目前设为每组 3 粒、组内至少 0.24 秒、间断 2.5 秒后重新计组。组间按 `digest` 加个体差异休息，至少 1 秒。每一口仍需碰到鱼唇。
- `shrimp/index.ts` 中 `eatSeconds` 默认 4 到 8 秒。虾在水中抓到饲料会带到落脚点再开始消耗，受惊时放下剩余部分。

## 三个修改示例

下列代码是示例，放进对应文件现有的 `export default { ... }` 对象里。已存在的同名字段直接改值。

**只改霓虹灯鱼**，在 `fish/neon.ts` 加入下列字段。其他小型鱼仍采用自己的配置。

```ts
speedMultiplier: 1.32,
satietyGain: 28,
```

**只改樱花虾**，在 `shrimp/cherry.ts` 调整落地啃食时长和爬速。

```ts
eatSeconds: [6, 10],
crawlSpeed: 0.06,
```

**只改朱红款红宫廷**，在 `plants/scarletRotala.ts` 设置成株主茎约 16 厘米，其他颜色仍按自身配置生成。

```ts
height: 0.64,
nodesPerUnit: 18,
```

## 开发与兼容

- 读取合并结果使用 `src/config/index.ts`。例如 `fishById.neon`、`cherry`、`scenery.red[0]`。可调用 `fishSource('neon', 'speedMultiplier')` 查询来源。原 `src/config.ts` 仅保留兼容导出。配置只在模块载入时合并和校验，嵌套数据也会冻结。每个鱼缸通过 `runtime.ts` 创建自己的可调副本。
- **新增鱼种** 时复制相近的鱼类文件，用唯一的小写英文 ID，填好名称、学名、体型、体长和花色。把文件导入 `fish/index.ts` 并追加至 `entries`。正式模型放在 `assets/fish/<id>.glb`，遵循模型目录的绑定说明。缺少专用模型时会使用通用外形。模型与行为是两个独立环节。
- **新增造景款式** 时复制同类文件，保留 `satisfies` 类型检查。在 `scenery.ts` 导入并追加到对应分类末尾。存档使用类别和 `variant` 下标，不能重排已有项。这里调整的是编辑器可放置的款式，内置背景山景和草坪保持独立构图。
- **新增行为或虾种** 时要同步接入模型、生成和行为逻辑。当前虾系统只有樱花虾，模型和存档 ID 为 `shrimp`。只新增配置文件不会自动生成新的骨骼和行为。
- **新增面板参数** 时先接入模拟，中文标签在 `src/debug/configPanel.ts`。可即时调整的字段在 `src/debug/configSession.ts` 的 `liveFields` 中声明单位和范围。未经声明的字段按只读显示。
- 旧存档中的 `gold`、`tancho`、`tricolor` 会合并到 `koi`，这些 ID 应保留。若降低上限导致旧档超限，游戏提示超限项并保留原档，本次使用预设且暂停自动覆盖。需保留本次编辑时手动导出。恢复足够的上限并刷新即可重新读取原档。
- 改完运行 `npm run typecheck`、`npm test` 和 `npm run build`。界面验证使用 `npm run test:debug`。构建后还可运行 `npm run test:browser`、`npm run test:editor`、`npm run test:aquascape`。浏览器测试使用独立的 Chrome 会话。

