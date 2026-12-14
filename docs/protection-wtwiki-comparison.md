# WTWIKI 防护页面只读对照

核对日期：2026-12-03。范围：指定页面、公开前端资产、当前本地源码。只记录调查，不实施、不部署、不运行浏览器或截图验收。本文不附第三方源码副本、模型或本机私有研究资料。

## 结论

对方值得借鉴的是**离线转换发布、分析时切换轻量模型、低分辨率逐级出结果、明确的红黄绿判读**。不能据此宣称它的弹道更准确或实测速度更快。

本次没有浏览器性能录制、同设备冷暖启动对照、FPS 或交互延迟基准。老大反馈的“快、好看”是使用感受；下面的数字是 HTTP 传输和资产结构证据。

## 一、入口与参数

[指定入口](https://wtwiki.pw/models/?r=1000&a=ussr_t_90m_2020&s=3BM60&t=sw_leopard_2a6nl) 返回模型页，实际加载 [penetration-20261111-02f3846c9b08.js](https://wtwiki.pw/assets/penetration-20261111-02f3846c9b08.js)。以下函数名是该公开压缩构建中的定位锚点，不保证下一版本稳定。

| 参数 | 实际语义 | 依据 |
| --- | --- | --- |
| `r=1000` | 计算距离，米；初始化 `Number(r) || 1000` | `cM`，传入穿深和模拟函数 |
| `a=ussr_t_90m_2020` | 攻击方 T-90M 的目录 ID | `cM` 与 attackers 目录 |
| `s=3BM60` | 攻击方炮弹显示名称，在该车弹药列表中查找 | `cM`；不是独立、跨炮通用的弹药 ID |
| `t=sw_leopard_2a6nl` | 目标豹 2A6 的目录 ID | `cM` 与 targets 目录 |

四个参数通过 `history.replaceState` 同步。缺失或无效车型会退回可选默认，弹名不匹配则选该车排序后的默认弹；有效性不能只凭 URL 推定。当前目录还按 `rank >= 7` 筛选。

当前入口默认外观模式，防护着色开关初始为关闭；这些参数本身不自动启动防护图。切换分析后才执行下述采样。

## 二、HTTP 与体积证据

使用有限的匿名 `curl --compressed` GET；GLB 仅 HEAD 与一次 64 KiB Range。没有批量车型采集、压力测试或凭据处理。表中传输量为 curl `size_download`，不含 HTTP 头、TLS/HTTP2 开销；解码后字节数是本地响应体大小。不是浏览器 HAR。

| 资源 | HTTP | 响应体传输字节 | 解码后字节 |
| --- | --- | ---: | ---: |
| 指定入口 HTML | 200 / gzip | 1,897 | 4,447 |
| 页面主 JS | 200 / gzip | 326,236 | 959,073 |
| [targets.json](https://wtwiki.pw/shot/rollback-20261111/targets.json) | 200 / gzip | 220,250 | 1,759,843 |
| [attackers.json](https://wtwiki.pw/shot/rollback-20261111/attackers.json) | 200 / gzip | 233,179 | 1,612,334 |
| [damage-model.json](https://wtwiki.pw/shot/rollback-20261111/damage-model.json) | 200 / gzip | 12,013 | 58,874 |
| [geometry/index.json](https://wtwiki.pw/shot/rollback-20261111/geometry/index.json) | 200 / gzip | 1,765 | 4,489 |
| [目标 geometry](https://wtwiki.pw/shot/rollback-20261111/geometry/sw_leopard_2a6nl.json) | 200 / gzip | 33,633 | 218,730 |
| [目标 mesh](https://wtwiki.pw/shot/rollback-20261111/mesh/sw_leopard_2a6nl.json) | 200 / gzip | 132,905 | 371,582 |
| [目标配置](https://wtwiki.pw/shot/rollback-20261111/datamine/038a6f5e49853ff0ce83743f.json) | 200 / gzip | 13,399 | 66,157 |
| [目标外观 GLB](https://wtwiki.pw/shot/exterior/sw_leopard_2a6nl-f09c874661e6.glb) 前缀 | 206 | 65,536 | 65,536 |

本次 curl 共 11 次 HTTP 请求：10 次有响应体，另一次 GLB HEAD；实际下载响应体合计 **1,040,813 字节**。七份 JSON 传输合计 647,144 字节。这不是完整打开页面的下载量。

GLB HEAD 的 `Content-Length` 与 GLB 头均报告完整长度 **4,146,288 字节**；Range 返回 `bytes 0-65535/4146288`。没有下载剩余内容，也没有计算完整 GLB 哈希。

HTML 直接声明：主 JS、5 个 modulepreload、2 个 CSS、1 个 legacy-redirect 脚本。连同 HTML、七份 JSON、一个目标 GLB，源码显示这条正常目标路径涉及约 **18 个资源请求项**；这是静态依赖推算，未包含嵌套依赖、字体、图标、可选挂载或浏览器去重/缓存效果，不能写成“实测首屏 18 次”。

主 JS 解码后 SHA-256：`02f3846c9b087652a38ba2d60d69c5085d5ff8811057e4d3e1bed3d98a5ce482`。

目标 mesh 解码后 SHA-256：`7c170549ef282d6df27c50693d31aa6ecaa26abe061d9f6a470a551aaa838084`。

### 缓存与压缩

- HTML 与七份 JSON：`Cache-Control: no-cache`，有 ETag / Last-Modified；允许存储但复用前需重新验证，不能解读为完全不缓存。
- 哈希 JS 与 GLB：`public, max-age=31536000, immutable`。JS/JSON/HTML 实测 gzip；GLB Range 无 Content-Encoding。
- 已读业务入口没有发现 IndexedDB、OPFS、Service Worker 或 Cache API 的模型持久化逻辑。Three.js 存在加载器内部缓存，不能据此推定跨会话缓存命中。
- 没有做条件 GET、第二次打开或暖缓存耗时测量；没有验证 CDN 命中。`nginx` 等响应头不足以判断完整部署拓扑。

## 三、模型、几何与材质

### 外观

读取 GLB 前缀中的完整 JSON chunk（20,656 字节），得到：

- glTF 2.0 二进制 GLB，生成器 `gltfpack 1.3`。
- 必需扩展：`KHR_mesh_quantization`、`EXT_meshopt_compression`、`EXT_texture_webp`；另用 `KHR_texture_transform`。
- 一个 glTF mesh、13 个 primitives、13 个材质；索引 accessor 合计 **191,428 个三角形**。一个 mesh 不等于一个 draw call，未实测 GPU 提交次数。
- 35 张内嵌 WebP，bufferView 合计 **2,460,592 字节**；材质有底色、metallic/roughness、normal、部分 MASK alpha。未解码图片或测量显存、纹理尺寸。
- scene extras 指定迷彩纹理、neutral 色和每米重复率；`k_` 在着色器中做世界坐标三向投影与绘制遮罩混合。
- `ts` 用 GLTFLoader + MeshoptDecoder 解析，`Jh` 赋予 PMREM RoomEnvironment，外观材质环境强度 0.55。场景采用半球光、方向光和淡网格；已读路径未见 N8AO/SSGI 后处理。

这说明它通过离线几何压缩、量化与贴图编码控制交付体积，并非单纯降低外观面数。贴图和照明可能改善观感，但本次没有视觉比较证据。

### 分析几何

`wp` 并行读取当前目标的 geometry、mesh 与配置。geometry 是外形轮廓、区域和布局等摘要；mesh 是 JSON 碰撞节点，`v` 整数坐标在前端除以 1000，`i` 为索引，附带节点名、分组、名义厚度等字段。

本目标 mesh 有 **239 个 parts、11,334 个顶点、18,732 个三角形**。量化步长为 1 mm，不能称原始浮点坐标无损。业务计算会筛除不匹配配置的部件，以上不是最终 BVH 的三角形计数。

`Ae` 通过 `m.update(vehicleId, !xray && !overlay)` 控制外观：**开启防护着色或 X-ray 时隐藏完整 GLB，显示碰撞网格与内部件**。碰撞外壳采用简单 MeshStandardMaterial、flatShading 和边线；已有内部网格优先显示，缺失部件才用 `Bp` 的盒体/胶囊等形状补充。不能概括为“所有内构都是真实美术网格”，也不能说它把防护色直接画在高清外观上。

## 四、计算、加速与颜色含义

### 执行位置

已读路径的防护图、悬停和开火分别调用 `qw`、`Wp`，在浏览器 JavaScript 中完成；这些调用没有向服务器请求命中结果。服务器提供静态模型、配置和目录。没有证据表明其所有功能均无后端。

包内**确实有内嵌 WASM**：MeshoptDecoder 在 JS 中嵌入字节并 WebAssembly.instantiate，故没有单独 `.wasm` URL。它用于几何解压，不能称 WASM 防护引擎。

Meshopt 库带 Blob Worker 支持，但公开构建中没有找到 `.useWorkers(...)` 调用；`decodeGltfBufferAsync` 在 worker pool 为空时使用当前线程实例。不能仅看到 `new Worker` 就断言防护计算或模型解码已在 Worker 运行。

### 相交与防护判定

- `Fw` 建立 Float64 三角形和法向数组，以及部件、面索引映射。另以约 5 cm 体素生成内部空间/房间辅助结构 `Uw`，用于判别路径是否进入车内；不是游戏引擎验证过的舱室真值。
- `pA` 是全目标 BVH：最长包围盒轴上按三角形重心排序、中位切分、每叶最多 6 个三角形；平坦 typed arrays 保存节点。
- `go` 用 AABB 裁剪与三角形相交，排序、合并近重合命中，配对同一部件出入口。
- `Ua` 对实体使用出入口距离；薄板使用名义厚度、斜角表或视线余弦，加材质系数与上限。`qw` 的动能分支沿**一条中心射线**累计阻力，结合穿深浮动、跳弹概率和内部空间判断；已读分支未见我们当前的弹丸截面多射线分组。
- `qw` 进入内部或遇内部件时可提前给出进入判定；不是完整穿过目标所有后续层的定义，也没有逐层剩余穿深反查。`Wp` 是独立的开火/损伤路径，不能将防护图等同于完整开火模拟。

### 防护图为何能很快出现一层颜色

`dA=128`，行数由屏幕高宽比计算。`ho=[8,4,2,1]`：先用 8 格跨度铺粗图，再逐轮细化；每次 animation frame 最多约 10 ms 计算预算，颜色 texture 随轮次上传。预算按循环检查，不保证单次长计算也低于 10 ms。

相机变化立即取消旧图，防抖 **180 ms** 后重算。它从相机位置发透视射线，方向随旋转、缩放变化。shader 用 `gl_FragCoord` 采样屏幕 DataTexture，nearest 过滤；这属于屏幕投影，不是世界空间固定正面图，也不是逐显示像素精确计算。粗轮一条射线可暂时填满 8×8 格，首批可见速度与最终完成速度必须分开测。

颜色为绿 `(40,205,70)`、黄 `(255,200,0)`、红 `(235,40,40)`，混合强度 0.5。动能分支大意：

- 低侧浮动穿深足够、已进入内部且跳弹概率较低：绿色。
- 高侧浮动穿深可能足够，或存在中间概率/特殊进入条件：黄色。
- 穿深不足、跳弹概率过高或无法进入内部：红色。

具体阈值来自 damage-model 的 `ricochetTest` 与 pierce 系数；代码还存在默认值。黄不是“未知”，绿不是击杀概率。HE/HESH/HEAT 有另外的近似分支，不能用动能描述覆盖全部弹种。

## 五、与我们当前源码的对照

本地基线 HEAD：`37626baa1244a6091dd162b0f6d4e72bedba6953`；工作区有其他任务的并发变更，以下为调查时读到的文件，不宣称已部署版本相同。

| 项目 | WTWIKI 已核对路径 | 我们当前路径 |
| --- | --- | --- |
| 外观交付 | gltfpack GLB + Meshopt + 内嵌 WebP | 原始资源进入 Worker/WASM 解码、整理几何材质；`native-worker.js`、`native-decoder.mjs` |
| 默认成本 | 简单环境，外观与碰撞分析模型切换 | `viewer.js:126` 附近 `initialDetail=true`，画质选择隐藏；模型同时并行下载车库、远景 |
| 持久化 | 已读入口以 HTTP 缓存为主 | `model-cache.mjs` 校验 SHA/字节并用 OPFS；`native-models.js`、`native-cache.mjs` 保存版本化 gzip 解析缓存 |
| 加速 | 全目标平坦 BVH | `geometry.mjs:30`、`collision-bvh.mjs:19` 已有每节点 BVH 与模型包围盒；仍可研究跨部件顶层索引 |
| 计算线程 | 已读业务路径为主线程 JS | `analysis-worker.js:1` 调用统一 `engine/index.mjs`；另有原始资源解码 Worker/WASM |
| 判读成本 | 中心射线 + 进入内部提前判定 | `shot.mjs:16` 截面多射线、接缝分组、逐层阻力与剩余穿深反查；射线数量取决于炮弹 trace pattern，不能统一写死为 19 |
| 防护图语义 | 当前相机视线进入车内 | `engine/index.mjs:214` 固定正面平行射线，完整路径 `path` 判定 |
| 出图策略 | 128 列、四轮粗细细化 | `frontal-map.mjs:14` 按物理范围/步长生成网格，约 17,600 基准格预算并加边界；每四行输出，8 ms 片段后主动休眠，逐行推进 |
| 着色 | 碰撞壳屏幕红黄绿、50% 混合 | `frontal-map-render.mjs:1` 世界位置、16 位深度匹配与表面遮罩，将固定正面结果混入已照明材质 |
| 重绘 | 持续 rAF 渲染，旋转后重采样 | `render-scheduler.mjs:1` 合并按需提交；固定正面图旋转不重算 |

不能再把“添加 BVH / Worker / 缓存”当作我们缺失的能力。对方持续 rAF 和主线程求解也不是应当照搬的优化。

### 文档与构建证据边界

参阅 [`protection-analysis.md`](protection-analysis.md)、[`protection-ammunition.md`](protection-ammunition.md)、[`scripts/protection/README.md`](../scripts/protection/README.md)。旧说明中的“默认 LOD 1、高清按需”与本次源码 `initialDetail=true` 不一致；本文以源码为准，不修改这些文件。

本仓库根目录没有 `.build`，受限只读查找也未找到本项目 `.build` 文档，不能声称已经对照其构建产物。现有 ignored 渲染评估和历史构建清单只作背景，本文不公布其私有路径、原生研究或用旧包尺寸冒充当前在线流量。没有测量我们当前在线首屏下载量。

## 六、建议优先级（仅提案）

| 优先级 | 建议 | 理由及验证边界 |
| --- | --- | --- |
| P0 | 先拆首个可交互模型、高清资源、车库、远景的加载优先级；提供轻量首帧 | 当前默认高清并发重资源是明确代码事实；可推迟装饰资源，但是否首帧等待车库须另行计时，不能先认定阻塞 |
| P0 | 在现有 Worker 内增加粗到细的渐进采样与最新任务取消 | 改善首批结果反馈；粗格明确标注采样中，不把其色块当精细判定；保留最终统一引擎 |
| P0 | 明确“固定正面分布”和“当前视角命中”；补齐未知与条件的图例 | 先统一语义再对比速度；若增加视角图，应作为独立模式，不能静默改变现有正面图含义 |
| P1 | 评估离线生成受控预转换显示包，保持原始碰撞与来源验证 | 借鉴 gltfpack/Meshopt/WebP，减少冷加载解码环节；继续遵守现有权限、加密/参数隔离、哈希校验，不照搬对方公开 JSON 或模型 |
| P1 | 在既有逐部件 BVH 上评估顶层 BVH、预编译 typed arrays 与索引缓存 | 全目标候选裁剪可能减少部件遍历；先用同一批精确射线验证身份、边界及结果完全一致，再测收益 |
| P1 | 试验独立碰撞壳分析视图、统一色带/混合/轮廓 | 让防护判读更清楚并减少画面负担；外观、名义厚度、路径结论分别标注，黄不能兼任未知；不增加新的真实性承诺 |
| P2 | 用户授权性能验证后，测同车同弹同距离、首批/终图、冷/暖、解码/索引/GPU阶段 | 对方入口为瑞典豹 2A6，我们旧示例为豹 2A4，不能用异车条件或服务端 SwiftShader 结果宣布倍率 |

无需优先把完整求解器改成 WASM。现有证据首先支持减少首屏资源竞争、改进采样调度和显示语义；WASM 是否值得迁移要由阶段耗时决定。

## 七、准确性与未知项

- 对方用了游戏结构/材质参数，不等于经过游戏客户端实射一致性验证。中心射线、毫米量化、实体/薄板推定、体素舱室与 fallback 数值均可能影响细节。
- 公共页面包含 HP、击毁、火灾、爆炸、破片等结果和近似分支；本次未验证这些分支的原生依据或游戏准确率，不能把展示范围当作可信度。
- 我们的完整路径求解也仍有明确支持边界；`engine/index.mjs` 保留 `fullClientParityVerified:false` 等标识，不能以研究投入量宣称完全复现。
- 未运行目标页，因此没有确认其当前 GPU 观感、主线程长任务、运行错误、缓存实际命中、冷暖完成时间或后台请求全量。没有凭“看起来顺滑”推导速度倍率。
- 后续实现应独立设计与验证；本次没有复制第三方模型包、纹理或业务源码进仓库。
