# Datamine 地图范围审计

## 输入与证据

本次固定源为 `gszabi99/War-Thunder-Datamine` 提交 `bf3b1a0a0a8b2cd3023f9db3185e0f6b86060669`（任务指定游戏版本 `2.61.0.58`）。逐个读取 `data/map-heatmaps.json` 的 54 个地图 ID 对应的 `aces.vromfs.bin_u/levels/{mapId}.blkx`，只提取顶层 `tankMapCoord0`、`tankMapCoord1`、`tankGridSteps`。不把 `mapCoord*`、AI 范围或 `alternativeMapCoord` 冒充坦克全图范围。

比较目标是 `data/ground-maps.json` 的原始 `bounds`。采集器不会覆盖这些原始边界。完整源文件留在被忽略的 `artifacts/private-datamine-cache`；正式数据仅保留所需坐标和来源证据。共享采集器校验缓存的字节数、SHA-256 与提交，并复用原采集时间。网络请求串行，使用共享请求节流；403、429 和其他非 404 错误立即中止，不输出半份数据。

## 数据结构

`data/map-datamine-projections.json` 的根字段为 `schemaVersion: 1`、`repository`、`commit`、`parserVersion`、`coordinateSystem: "world-xz-positive-z-up"` 和按 ID 索引的 `maps`。

每条地图记录包含：

| 字段                      | 含义                                                                            |
| ------------------------- | ------------------------------------------------------------------------------- |
| `canonicalBounds`         | 原始地图边界，缺失或无效时为 `null`                                             |
| `textureBounds`           | Datamine 坦克全图范围候选，缺失或无效时为 `null`；不是 PNG 的独立边界证据       |
| `tankMapCoord0/1`         | 源文件实际有限坐标对，缺失或格式无效时为 `null`，真实零坐标保留                 |
| `tankGridSteps`           | 有限正数步长对；缺失或无效为 `null`                                             |
| `status`                  | `known` / `mismatch` / `missing`，仅描述配置边界比较                            |
| `configurationComparison` | 分别对应 `matching` / `different` / `unavailable`                               |
| `comparisonToleranceM`    | 每个坐标的绝对容差 0.001 米，消除 float32 与十进制源文件表示差异                |
| `reason`                  | 缺失原因；404 为 `level-not-found`，有效比较为 `null`                           |
| `heatmapAlignment`        | 独立的 PNG 人工对齐状态；`pngWorldBounds` 和 `pngGameVersion` 均未知，为 `null` |
| `source`                  | `repository/commit/path/url/checkedAt/sha256/bytes/parserVersion`               |

404 时 `source` 为 `null`，以 `missingSource` 记录请求来源、时间、HTTP 状态及未知的字节数与哈希。存在文件但没有有效坦克世界范围时仍保存来源，状态为 `missing`；不回退到航空/AI 坐标或零边界。不得将缺失数组、零跨度、倒置范围、非有限数字用于投影。

## 配置结果与 PNG 对齐必须独立

54 个关卡均找到有效范围：53 个与原始边界在 1 毫米容差内匹配，1 个不同，无不可用记录。Falklands 的最大原值差约 0.000117 米，保留两组原值但归为表示精度范围内匹配。

`avg_american_valley`：原始范围 `[[0,0],[4096,4096]]`，该提交的坦克范围为 `[[1024,1024],[3072,3072]]`。1000×1000 视图内的候选矩形为 `{x:250,y:250,width:500,height:500}`。这证明两份配置有差异，不能证明热力图 PNG 应放在该矩形。

PNG 归档没有独立游戏版本与世界边界元数据，因此配置匹配不代表图片对齐已经核验。`data/map-heatmap-alignments.json` 单独维护用户确认：越南·高地保留此前整图确认；2026-12-03 用户确认美国·沙漠之城采用新配置范围叠图正确，该地图默认使用 `{x:250,y:250,width:500,height:500}`。确认绑定 PNG SHA-256、目标底图范围，以及新范围对应的配置提交、原件哈希和坐标；任一发生变化时不沿用旧确认。`pngWorldBounds` 与 `pngGameVersion` 仍为未知，不将用户叠图确认冒充图片内嵌元数据。其他地图未自动确认。本次未执行额外浏览器或截图验收。

## 前端辅助函数

从 `src/map-heatmap-projection.ts` 导入：

```ts
projectHeatmapImage(sourceBounds, targetBounds, (viewport = { width: 1000, height: 1000 }));
isHeatmapWorldBounds(value);
HEATMAP_BOUNDS_TOLERANCE_M;
```

输入边界格式为 `[[minX,minZ],[maxX,maxZ]]`。有效返回 `{status:"known"|"mismatch",reason:null,rect:{x,y,width,height}}`；无效或未知返回 `{status:"missing",reason,rect:null}`。调用方在 `rect === null` 时必须明确处理缺失，不得替换为全图或零矩形。

矩形以目标视图的左上角为原点：

```text
x      = (source.minX - target.minX) / target.spanX * viewport.width
y      = (target.maxZ - source.maxZ) / target.spanZ * viewport.height
width  = source.spanX / target.spanX * viewport.width
height = source.spanZ / target.spanZ * viewport.height
```

世界 +Z 朝上，目标 SVG +Y 朝下，`y` 已完成这一坐标转换。全图 PNG 本身不额外反射，不应叠加等高线层的反射矩阵。候选矩形可超出视图，函数不裁剪；目标任务裁剪及图层显示由调用方处理。SVG image 使用 `preserveAspectRatio="none"` 才能精确占据计算的世界范围。

配置相同只表示 `known`，不更新 PNG 的人工对齐状态。已通过身份与范围校验的用户确认决定默认放置方式；尚未确认的新范围仅在用户明确选择时试叠。关闭新范围不会继续显示该新范围的确认标记。

## 执行与检查

```sh
node --experimental-strip-types scripts/collect-datamine-maps.mjs --commit bf3b1a0a0a8b2cd3023f9db3185e0f6b86060669 --proxy http://127.0.0.1:7897
node --experimental-strip-types scripts/collect-datamine-maps.mjs --commit bf3b1a0a0a8b2cd3023f9db3185e0f6b86060669 --offline
node --experimental-strip-types scripts/check-datamine-maps.mjs
```

`--commit` 必须显式传完整提交；可选 `--cache-dir`、`--output`。`--offline` 只使用已校验缓存，缺失时失败。检查覆盖全部热力图 ID、来源结构、原始边界一致性、配置状态、非居中/非等长边界、+Z 方向、浮点容差、溢出及无效/未知输入。脚本只写审计数据，不发布、不创建定时任务、不改后端。
