# WTWIKI 穿甲、毁伤与回放专项对照

核对日期：2026-12-03。仅新增本文；不修改引擎、数据或既有文档，不部署、不运行浏览器或截图。相关加载调查见 [前一份对照](protection-wtwiki-comparison.md)。

## 结论先行

1. 对方的效果不只是动画：当前 `Wp` 确实计算穿甲后破片、部件伤害、配置化起火/殉爆和乘员失能。它仍包含近似、默认值和自定规则，不能称完整原生复现。
2. **我们这组精确车型和弹药资料都存在，但普通发射无法进入毁伤计算**：3BM60 的路径计算可用，重建损伤白名单却只有 DM13、DM23。viewer 没有按此白名单禁用发射，Worker 会报错，且不会自动回退几何预览。这比动画表现更优先。
3. 对支持的弹药，我们也已有持久损伤重建；不能沿用旧说明把当前实现概括为“只有几何相交”。不过破片倍率、伤害类型材料、部件效果接线和事件时序仍有实质差异。
4. 我们的部件最终损伤提前显色、破片整批晚出现、跳弹缺少反射轨迹，确实削弱回放的因果表达。这些是可从源码定位的问题；本次没有进行视觉或性能实测。

## 1. 精确条件与证据范围

[指定页面](https://wtwiki.pw/models/?r=1000&a=ussr_t_90m_2020&s=3BM60&t=sw_leopard_2a6nl)：攻击方 `ussr_t_90m_2020`，炮弹 3BM60，距离 1000 m，目标 `sw_leopard_2a6nl`。

URL **没有指定命中坐标、相机位置、法向或随机种子**。因此没有唯一的“这一发穿哪里、杀几人”的数值结果；本次比较实现和条件，不伪造同一命中点的实射对照。

有限匿名 HTTP 请求仅获取以下四个公开文本资产，均经本机 HTTP 代理；没有下载模型、贴图、加密参数或调用射击服务：

| 一手资产 | 用途 | 解码后字节 / SHA-256 |
| --- | --- | --- |
| [公开 bundle](https://wtwiki.pw/assets/penetration-20261111-02f3846c9b08.js) | `Wp`、`Fw`、`Dw`、`Rw`、`Xw`、`cM` 等 | 959,073 / `02f3846c9b087652a38ba2d60d69c5085d5ff8811057e4d3e1bed3d98a5ce482` |
| [attackers](https://wtwiki.pw/shot/rollback-20261111/attackers.json) | T-90M、3BM60 精确弹体参数 | 1,612,334 / `6cb9f8711811a0a693ec2bfd866558abb5ff9a80fe48bc26574857856bef7277` |
| [damage-model](https://wtwiki.pw/shot/rollback-20261111/damage-model.json) | 穿深、斜角、破片、能量与效果参数 | 58,874 / `84f1e9c3256e5a3ad5fade222ecef25e1544ad0c7de1fb2e4652c20283d88116` |
| [精确目标配置](https://wtwiki.pw/shot/rollback-20261111/datamine/038a6f5e49853ff0ce83743f.json) | DamageParts、DamageEffects、ammoStowages | 66,157 / `9471dbe049f6950b1bd309856687abd4143d56b502d0e640d35066daf1ba86da` |

函数锚点指上述哈希版本，可在浏览器保存的公开 bundle 中搜索；临时格式化的行号不是上游源码行号，本文不冒充 source map。配置驱动表示“读取了这些公开字段”，不表示本次验证其与现行客户端一致。

本地 HEAD 为 `37626baa1244a6091dd162b0f6d4e72bedba6953`；读到的工作区有其他任务并发变更。本文不推定本地版本等于当前线上版本。

## 2. 首先核实：我们精确条件下实际走哪条路

资料并未缺车或缺弹：

- [`data/protection-attackers.json`](../data/protection-attackers.json)：T-90M 的 3BM60，`nativeId=125mm_3bm60`，`engineId=125mm_3bm60@534157bf75f3565c`，`support=kinetic-path-only`。
- [`data/protection-native-registry.json`](../data/protection-native-registry.json)：目标 ID 存在，参数资源为 `native-params-sw_leopard_2a6nl.72122c086aa69e3e.bin`，数据 SHA-256 为 `58497008affa8c0fa995f02aabc7f6778a5868d8980f0cf350f0e5a093caf750`。没有为本次调查解密或读取该参数包。
- [`data/protection-reconstruction.json`](../data/protection-reconstruction.json)：目标在允许列表，但 `ammoIds` 仅 `120mm_dm13` 与 `120mm_dm23`。3BM60 不在其中；当前弹药库中的该弹也没有 `fragmentPreview`。

实际路由如下，均来自当前源码：

| 操作 | viewer / Worker / engine | 3BM60 的实际能力边界 |
| --- | --- | --- |
| 浏览状态悬停 | `analysis.js:406`，未打开模拟时请求 inspect | 只做检查，不扣血 |
| 模拟状态悬停 | `analysis.js:424` 发送 shot=false；`analysis-worker.js:64` 调 evaluate | 条件直穿路径；不做 HP |
| 防护分布 | `analysis-worker.js:98` 调 sampleFrontalMap | 完好目标的路径判定，不做 HP |
| 普通点击 / 中心发射 | `analysis.js:424` 发送 shot=true、reconstruction=true，未设置 previewOnly | Worker 选择 active.fire，随后弹药白名单拒绝 |
| 切换破片起点 | `analysis.js:790` 另发 previewOnly=true；Worker 选择 active.simulate | 独立几何预览，不扣血；依赖已有 lastShotRay，且缺 preset 时返回缺失原因 |

普通发射分支在 [`analysis-worker.js:67`](../previews/protection-result/analysis-worker.js) 明确以 reconstruction 与 previewOnly 选择 fire/simulate；没有捕获“不支持重建”后重试 simulate 的逻辑。异常由同文件末尾转为 error，UI 在 [`analysis.js:740`](../previews/protection-result/analysis.js) 附近显示通用命中失败。

[`engine/index.mjs:295`](../previews/protection-result/engine/index.mjs) 先 evaluate，再交给 reconstruction.fire；[`engine/reconstruction.mjs:34`](../previews/protection-result/engine/reconstruction.mjs) 的白名单在扣血前拒绝。没有“有路径表便能自动获得毁伤支持”的接线。

做了一个**只验证白名单的内存探针**：用精确目标 ID、空 parts、精确 3BM60 engineId 调实际 createReconstruction.fire，得到 `Unsupported reconstruction profile`。这个探针故意不提供碰撞或命中，不是车型 fixture，不代表完成整车、浏览器或射击测试。完整路由结论另由上述真实发送端与接收端代码支持。

## 3. 穿透层：对方 Wp 的实际路径

### 弹体与初始穿深

T-90M 3BM60 关联对方 bullet key `125mm_3bm60@1660`：质量 5.12 kg，初速 1660 m/s，标称口径 125 mm，弹芯/弹道直径 22 mm，Cx=0.843，长杆钨材参数长度 640、密度 17500。

`Up` 以恒定密度、指数阻力近似求当前距离速度；`Cw` 用长杆公式，含固定的目标硬度常数 260；`bA` 优先公式，公式无结果时才读目录表。不是直接拿页面的整数 557 mm 计算所有层。

本机只按公开公式做标量复算：1000 m 速度约 **1597.568 m/s**，基础穿深约 **556.864 mm**；`Wp` 再抽取 ±5% 穿深浮动，约 529.021～584.707 mm。我们对应弹药表为 **556.845825 mm**。这些是公式/表格对照，不是实射测量，也不足以解释击毁差异。

### 碰撞、材质与出入口

`go` 查询中心射线的 BVH 接触，排序并按部件配对入口/出口。`Fw` 根据部件字段与材质构造薄板/实体属性；部分判断依赖材质名正则与缺省值。`Ua` 依据伤害类型取材质质量、厚度上限；实体优先使用实际穿行长度，薄板使用斜角曲线或余弦。缺失材质质量默认 1，缺失 HP 默认 100。

`Wp` 对穿透层逐次减等效阻力；进入内部前按 `Np` 的跳弹曲线抽样，跳弹则生成镜面反射轨迹并终止。未见此动能主路径做连续法线化折弯；斜角穿深修正不能称弹道法线化。后续接触点始终沿输入射线。

我们 [`shot.mjs:16`](../previews/protection-result/shot.mjs) 使用弹丸截面多射线、接缝分组、薄板/实体阻力、斜角曲线与逐层剩余穿深反查（同文件末尾 penetrationShift）。这不等于对方中心射线减厚度，也不能直接以哪边结果“看起来合理”判准确率。

## 4. 穿甲后：对方实际计算了什么

### 主弹伤害与剩余速度

`Wp` 在内部件接触时，以初始距离速度乘 **剩余穿深比例的 1/1.43 次幂**近似剩余速度，再交 `Bw` 查动能伤害表。`Bw` 还按弹芯/标称口径比缩放有效质量。1.43 指数不是从本文核到的配置读取；本次没有原生一致性证据。

我们重建在 [`reconstruction.mjs:64`](../previews/protection-result/engine/reconstruction.mjs) 查初始动能伤害，再乘各层可用穿深/初始穿深比例及目标倍率；没有同样的残速反求、子口径有效质量分支。两者都不能直接等同真实剩余能量。只有基础穿透求解时使用了穿深反查，也不表示毁伤重建已使用该反查得到的真实速度。

### 二次破片：并非固定扇形动画

`Wp` 内部的 `k` 读取 shatters preset：

| 3BM60 的分区 | 半角范围 | 参考条数 | 射程 | 穿深起止 mm | 伤害起止 | 点火系数 |
| --- | --- | ---: | ---: | --- | --- | ---: |
| 1 | 0～5° | 10 | 6 m | 17→10 | 30→25 | 3.2 |
| 2 | 7.5～14.5° | 45 | 4 m | 10→8 | 20→15 | 1 |
| 3 | 5～50° | 50 | 3 m | 4→3 | 14→12 | 1 |

105 只是参考条数之和。实际每层的生成数量按剩余穿深 count 曲线与口径/厚度 ratio 曲线缩放、随机舍入；穿深和伤害也分别按曲线缩放。当前 preset：count 为 0.6→1.5，pen 为 0.7→1.2，damage 为 0.85→2.5（剩余穿深 50～400 mm 区间），ratio 为 0.9→1（比值 0.5～1）。

`U` 在分区立体角内随机取方向；`k` 按 minShatterAngle=15°约束相对表面法向的方向，最多重抽四次，仍不合格则丢弃。生成位置来自已穿过装甲的出口，且部件允许生成并判定已进入内部。可在多层合格装甲后分别产生；不是固定只从入口产生一次。

`P` 沿每条破片射线继续查询网格，按距离插值穿深/伤害，扣除前层阻力并累计 restrain；伤害类型为 secondaryShatter，可对内部件调用 `S` 扣血、点火。还有全射线调用预算 2500 和若干几何容差。这些是实现简化/资源预算，不能从配置值反推原生随机序列。

我们有两条明确不同的破片路径：

- [`fragment-preview.mjs:41`](../previews/protection-result/fragment-preview.mjs)：纯几何说明，只到首个表面，不扣血；用 preset 原始条数、确定性均匀方向。
- [`reconstruction.mjs:85`](../previews/protection-result/engine/reconstruction.mjs)：支持弹药的毁伤重建，用同一确定性方向生成器，默认只取首个合格来源；会跨层扣阻力、伤害与 HP，但材料阻力复用动能模型，未接入对方那种 secondaryShatter 专用质量/上限。数量、穿深和伤害未应用上述动态倍率或法向拒绝采样。这些限制已经在本地重建配置 differences 中声明。

因此“我们没有破片伤害”对支持的 DM13/DM23 不成立；“3BM60 已有相同破片伤害能力”也不成立。

### HP、效果、乘员与车辆判死

对方 `S` 累加浮点伤害，再按配置倍率、HP 和 DamageEffects 判断效果：

- `Dw` 读取 onHit/onKill，过滤 damageType/notDamageType；onHit 选符合单次伤害阈值的最高条目。fire 与 expl 在该分支是分别抽样；onKill 则从匹配条目的概率区间选择一个效果。
- full_expl 与 expl 在简化记录里相加。没有核实这些合并和阈值比较与客户端编译效果记录完全一致。
- HP 归零设 dead；模块展示通常在达到 HP 的 10% 后才标受损，一个关联部件 dead 就可令聚合模块显示 destroyed。没有我们的 16 位归一化扣血量化。
- `Rw` 读取弹药库 fatalExplosion：该目标炮塔尾舱弹药显式 false，车体弹药继承 true。致命殉爆标整车 destroyed，并将乘员展示为全部失能；非致命殉爆只记泄压。该判定不包括动态装弹量和破口/舱门传播求解。
- 剩余乘员不足 2（或全亡）判 knockedOut，是 `Wp` 的硬编码规则；没有本次可证实的模式、技能、补员或换位逻辑。
- 火灾来自配置效果与概率，产生 fire 标志和视觉火焰；`Wp` 没有时间推进的持续燃烧扣血循环，不能把出现火焰解释为已模拟火灾最终致毁。

我们当前 fire 接线只用了 [`part-health.mjs`](../previews/protection-result/engine/part-health.mjs) 的 65535 单位扣血：损伤/最大 HP 经 Float32 后向上取整到整数健康单位。乘员倍率 2、至少 2 人、弹药架归零时 60% 致命殉爆、最多一个破片源，来自 [`protection-reconstruction.json`](../data/protection-reconstruction.json) 的本地桥接规则；没有接入目标泄压板，也没有起火判定。

[`damage-effects.mjs`](../previews/protection-result/engine/damage-effects.mjs) 和 [`crew-state.mjs`](../previews/protection-result/engine/crew-state.mjs) 虽有隔离原生算术辅助函数，`engine/index.mjs` 也导出 compiled-effect/resolved-damage 入口，**实际 reconstruction.fire 未调用它们**。不能用“文件里已经有函数”宣称射击链路已实现这些效果。

## 5. 同条件假设矩阵

“我们重建”列描述其支持弹药的分支；精确 3BM60 普通发射仍被白名单挡住。

| 维度 | 对方 Wp | 我们路径 / 重建 | 依据与边界 |
| --- | --- | --- | --- |
| 精确车弹 | 有该目标和弹，配置齐全时走 Wp；缺依赖时 cM 会选 kp 简化回退 | 同车同弹资料存在；路径可算，fire 拒绝 3BM60 | 不把任何 fallback 当精确求解 |
| 相交粒度 | 一条中心射线，BVH/出入口 | 截面多射线与覆盖分组 | 接缝、窄小部件不能直接比较 |
| 跳弹/法线化 | 进入内部前概率抽样，镜面反射线；未见动能连续折弯 | 路径条件化不跳弹；重建另抽样并截断，未输出反射段 | 斜角表不是法线化 |
| 材料 | 按伤害类型质量/上限；部分默认和名称推定 | 主路径显式参数；重建破片复用动能材质 | 需要独立核对，不能直接移植系数 |
| 剩余量 | 穿深线性减阻；内部伤害用残速幂近似 | 路径穿深反查；重建伤害按穿深比例缩放 | 两者非完整能量守恒求解 |
| 破片锥/数量/距离 | 3BM60 三分区；动态倍率、随机方向/舍入、法向约束；多来源 | 支持弹药确定性参考采样，首个来源；3BM60 缺 preset | 不以 105 当实际条数 |
| 破片传播/扣血 | 距离衰减、跨层阻力、专用类型效果 | 纯预览不扣血；重建跨层扣血但桥接规则不同 | 两条分支必须分别标识 |
| 模块 HP | 浮点累加，配置 HP/默认100；10%显示受损 | 基准 HP、16位量化；任意扣血即受损 | 无同输入实际 HP 差异基准 |
| 弹药殉爆 | onHit/onKill、类型概率、fatalExplosion | 归零后60%致命；不区分该车尾舱泄压 | 对精确目标属于明显能力差异 |
| 火灾 | 效果概率+fire状态+火焰；无持续燃烧求解 | 未模拟；summary 明示未知 | 不把未知显示成未起火 |
| 击毁条件 | 致命殉爆，或乘员不足2 | 本地最低乘员、殉爆规则；部件损坏禁用能力 | 都不含完整客户端判死上下文 |
| 连续射击 | 每次 Wp 新建伤害 Map；cM 增 seed，不保留上发HP | 支持弹药保留 HP 和 RNG 到 reset；碰撞不变 | 连续两发不可直接当相同初态 |
| 确定性 | Rp 的确定性随机数，同输入同seed可复现；UI每次发射换seed | Xorshift、初始137，reset重置；破片方向固定 | 都不是已核实的客户端随机序列 |

`jw` 的 100 次试算是反复调用新目标的 Wp，不是向同一受损目标连打 100 发。本次没有运行它，也没有把试算频率称游戏击杀率。

## 6. 动画为何表达得更完整：实际渲染与时序

### 对方：Xw + aM 的事件编排

- `Xw` 将计算 segments 分为入射、弹芯、跳弹、破片等轨迹；首段到命中固定 0.6 s。弹芯演示速度 3.2、二次破片 2.2、弹体破片 2 等，都是回放常数，不是 1598 m/s 的物理飞行。
- 二次破片按产生位置到命中点的距离推迟开始，再加最多约 0.12 s 的显示错峰；每条线按自身起止时间逐渐伸长。模块到达时间由路径和模块盒体相交、爆炸半径等近似求得，不是伤害求解器输出的精确时间戳。
- `aM.pe/Me` 为轨迹建立外套、内芯、移动亮点及部分弹芯几何，多数轨迹关闭 depthTest；在 X-ray/遮挡下仍清楚，但属于透视式表达。细线、亮芯和显式到达顺序比单批静态线更容易看懂。
- 模块到达时闪白约 0.12 s，再切受损/毁坏色；爆炸球、超压圈、火焰和殉爆后振动有各自时间。火球半径1.8、持续0.7 s、火焰摆动与震动等是固定美术参数。
- 发射入口 `cM.F` 会打开 X-ray。回放读取结果，不再次扣血；页面持续 rAF 更新。

以上说明它的表现有“发生在哪里→轨迹到达→部件变色→后效”的编排，不说明已验证它比我们更漂亮或更快。

### 我们：playbackState + analysis-visuals

- [`playback.mjs:3`](../previews/protection-result/playback.mjs) 用标准化时间轴推进主路径与组件接触；[`analysis-visuals.js:251`](../previews/protection-result/analysis-visuals.js) 固定 2.2 s，20%命中，85%主路径走完。时间不是物理弹速。
- 破片几何在回放开始即一次建立，直到 85% 才整批可见；没有各源开始时间、逐条线伸长、破片接触时的独立 HP 变化事件。
- [`presentation.mjs`](../previews/protection-result/presentation.mjs) 只提供判读颜色和导出，并不包含后效事件引擎。`events.mjs` 主事件是位置/相交顺序，不是扣血/火灾事件。
- 现有火花是20条确定性演示线，闪光与火花有淡出；不能把它们当实算破片。减弱动态偏好、暂停/拖动与重播已有支持。

## 7. 已确认的本地问题与优先级

以下是源码可确认的功能/表达问题，未执行修改。仅将“实际行为与接线矛盾”列为缺陷；没有以对方实现作为物理真值。

| 优先级 | 确认问题 | 代码证据 | 建议 |
| --- | --- | --- | --- |
| P0 | 3BM60 的路径支持被 UI 当成普通发射支持，实际必被重建白名单拒绝 | analysis.js:233 只查 engineId；:424 发 reconstruction=true；Worker:67 选 fire；reconstruction:34 拒绝 | 独立报告路径、预览、毁伤能力；先修能力门控/可读提示。要接入3BM60须另补参数与验证，不能直接删白名单 |
| P1 | 损伤状态在 revision/id 校验前更新，存在跨代或乱序接收风险；源码顺序已确认，尚未动态复现错误状态 | analysis.js:690 更新，:735 才校验revision，:751附近再校验id | 区分已提交HP快照的会话/重置代次与提交顺序，以及当前射线的revision/id；分别决定累计状态和回放是否接收，不按旧revision一律丢弃已提交HP |
| P1 | 支持弹药的最终 HP 颜色在命中动画前已生效，倒放也不恢复当时 HP | analysis.js:690→showDamageState→visuals.damage；render-models.js:104 在接触高亮之后覆盖颜色 | 物理状态可立即提交，但显示用发射前后快照与到达事件；拖动时仅还原显示，不重复扣血 |
| P1 | 实算破片路径到85%整批出现，所有相关接触同时高亮，缺少传播过程 | analysis-visuals.js:246、:274；playback.mjs仅推进主接触 | 由引擎输出来源/接触事件，显示层编排每段生长和到达；不让渲染层反推杀伤 |
| P1 | 重建跳弹只截断分析，回放仍用直线主弹道，没有反射弹道 | reconstruction.mjs:70；events.mjs trajectory；analysis-visuals.js:229 | 输出明确跳弹事件和方向；支持前保留“跳弹已判、轨迹未实现”含义 |

上述接收顺序问题只确认了静态控制流风险，未动态复现过期消息污染界面。射线或展示条件变化不必然撤销已提交的累计损伤；后续应以目标/重置代次和损伤提交顺序接收权威快照，再以当前请求身份筛选命中报告与回放。不能只将所有HP更新移到射线revision过滤之后。相关本地呈现结论参阅 [射击结果与损伤呈现审计](protection-shot-presentation-audit.md)，不重复其验收。

另外两项是**已确认能力缺口，不是本次已证实的物理 bug**：

1. 动态破片倍率、多层来源、伤害类型材料及配置效果尚未进入我们的完整 fire 链路；先逐项建立独立输入证据，再扩支持范围。已有 damage-effects 辅助函数不能自动解决配置编译与运行时状态来源。
2. 本目标尾舱 fatalExplosion=false 与车体=true 的区别，对方有静态处理，我们本地60%统一致毁没有处理。后续应明确装弹量、泄压条件和支持范围，不能把“尾舱”名称直接当永久无害。

不建议为了“像对方”直接加入其1.43残速指数、硬编码火球、固定伤害概率或近似房间判定，也不建议把纯几何 fragment-preview 改名成完整毁伤。

## 8. 限制与交付状态

- 外部代码/配置已读、调用路径已核对；没有打开交互页面，不能确认当次浏览器是否走 Wp 或因资产失败退回 kp。本文按依赖成功的 Wp 分支分析，并记录 fallback 存在。
- 没有取得该目标的精确命中射线，也没有加载本地加密参数；没有用豹2A4碰撞替代该车做同条件比较。只有一个白名单最小探针与公开标量公式复算。
- 不声称双方穿透、随机数、破片、血量或击毁与游戏完全一致，不报告未测的帧率、速度倍率、击杀率或观感验收结果。
- 仅新增本文；临时第三方文本副本在整理后清理。未改其他并行任务文件，未部署。
