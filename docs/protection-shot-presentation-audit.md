# 射击结果与损伤呈现审计

日期：2026-12-03。基线 HEAD：`37626baa1244a6091dd162b0f6d4e72bedba6953`；结论针对当前工作区源码，不代表线上部署版本。仅新增本文，未改实现、测试、配置或部署。

范围：我们从求解结果、Worker 消息到回放和内构着色的链路。第三方算法与资产交由并行调查；背景见 [WTWIKI 对照](protection-wtwiki-comparison.md)。没有浏览器运行、截图、视觉验收或性能基准，以下“弱／不清楚”的感知影响是代码事实支持的解释，不是已经测得的观感结论。

## 1. 按影响排序

### P0：穿透可计算与实射可计算的准入不一致，指定 3BM60 无法进入累计损伤链路

**已确认的功能缺口。** `analysis.js:241` 的 `supported = !!shell?.engineId` 直接控制模拟发射按钮（`:252`），`valid()`（`:309`）只查穿透表。正常发射在 `:424` 固定发送 `reconstruction: true`，Worker `analysis-worker.js:67` 因而调用 `engine.fire`。但 `engine/reconstruction.mjs:34` 要求 `config.ammoIds.includes(shell.id)`；[配置](../data/protection-reconstruction.json#L4) 仅列 `120mm_dm13`、`120mm_dm23`。

本地目录精确查得：

| 身份 | 本地记录 |
| --- | --- |
| 攻击方 | `ussr_t_90m_2020`，`protection-attackers.json:163583` |
| 弹药显示名 | `3BM60` |
| 攻击方绑定 | `weapon-1:3898454b96b1d757` |
| 引擎弹药 ID | `125mm_3bm60@534157bf75f3565c`，目录 `:164113` |
| 原生 ID／支持范围 | `125mm_3bm60`／`support: 'kinetic-path-only'`，目录 `:164114` |
| 穿透参数 | `protection-ammunition.json:47780` 有对应记录 |
| 指定目标 | 原生注册表 `targets.sw_leopard_2a6nl` 存在，且在重建车型允许列表内 |
| 目标参数资源 | `native-params-sw_leopard_2a6nl.72122c086aa69e3e.bin` |
| 目标 dataset SHA-256 | `58497008affa8c0fa995f02aabc7f6778a5868d8980f0cf350f0e5a093caf750`（注册表声明，本次未重新加载核验包） |
| 实射弹药资格 | 上述 3BM60 ID 不在 `ammoIds` |

复现逻辑：选该目标、苏联 T-90M、3BM60、1000 米；穿透悬停／分布图的条件允许，开启模拟发射并点车，`fire` 抛出 `Unsupported reconstruction profile`。Worker 返回 error，UI `analysis.js:740` 统一显示“命中分析失败，请重新选择位置”，掩盖了弹药能力缺口。无需命中特定装甲位置即可触发该准入拒绝；本次没有在浏览器实际操作。

路由核对：`support: 'kinetic-path-only'` 没有参与正常开火的分流；Worker 只有 `message.reconstruction && !message.previewOnly` 这个选择条件，没有 catch 后回退 simulate。`previewOnly:true` 只由 `analysis.js:797` 的破片源下拉 onchange 发送；该控件在 `:64` 隐藏且 showShot 后仍禁用，不能充当 3BM60 正常点击的回退路径。即使经该分支调用 simulate，也只有几何预览，不产生 HP。故这里是“穿透已接入、重建实射被拒绝”，不能解释为“已经有 3BM60 实射 HP，只是画面较弱”。

**建议先做：** 分别暴露穿透与累计损伤能力；不支持实射时明确说明，或者在核对新弹药重建条件后正式扩展配置。不要直接把全部穿透弹药加入伤害白名单来消除报错。

**同条件比较边界：** 本地精确攻击方、弹药和目标身份均有目录记录，不能再称“只有豹 2A4”。但指定弹药的实射链路不通，且本次未加载／验证该目标的完整参数和碰撞包。因此未取得与外站同车同弹同距离、同命中坐标的损伤对照。以下现有测试的豹 2A4 + DM23 只证明本地链路行为，绝不替代指定目标。

### P1：最终 HP 颜色在回放前一次性提交，覆盖“刚刚命中”的颜色

**已确认的呈现行为。** `analysis.js:690` 收到 hit 后先 `showDamageState`，后面 `:757` 才 `showShot`；前者在 `:683` 调用 `visuals.damage(damage.parts)`。`analysis-visuals.js:319` 立即重着色。`render-models.js:92` 的顺序为基础色 → 破片接触橙色 → 主弹接触红色 → 累计损伤色 → 悬停色。

任何受损部件都会被最终 HP 颜色覆盖；失能乘员为深灰 `0x353238`。即使回放拖回 0%，`clear()` 只清接触选中状态，不清 HP，最终失能颜色仍在。`render-performance.test.mjs:100` 的现有测试还明确断言：被毁部件选中后颜色不变。

复现逻辑：使用现有 `reconstruction.test.mjs:12` 的豹 2A4 / DM23 / 500 米射线（`origin=[0,1.4,10]`、`direction=[0,0,-1]`），结果装填手归零。按 UI 的 `damage → shoot → seek(0)` 顺序，装填手从回放开始就是深灰，到达该部件时红色选中被深灰覆盖。是呈现时序／强调方式的限制，不是没有计算乘员伤害。

**建议：** 累计 HP 保留最终快照，但“本发接触／本发新增损伤”用独立轮廓或闪亮层表达；回放状态与累计状态明确区分。若要按时间展示 HP 变化，先扩展事件数据，不能用接触事件冒充准确扣血时刻。

### P1：破片延迟到 85% 才整批出现，缺少从破口向内展开的过程

**已确认的显示限制，不是成功穿透后永久漏画。** `analysis-visuals.js:251` 固定回放 2200 ms；`:255` 在 20%（440 ms）开始冲击；闪光／20 条火花约 700 ms 后消失；`:274` 到 85%（1870 ms）才一次显示全部破片终点连线和破片接触高亮。到 100% 后仍保留这些线，直到清除或下一次 `shoot`。

复现逻辑：同一份 `payload.fragments.rays.length > 0`，拖动进度 0.84 和 0.85；前者破片线隐藏，后者一次全显。进度 0.20～0.84 中，已经返回并参与扣血的破片仍不可见。主弹、冲击火花和破片之间因此缺少连续因果过程；这里未测用户实际注视时间。

**建议：** 使用结果中已有破片起终点做渐进长度／亮度展示，将其开始时间绑定穿透源层到达；保留慢放示意标识。当前破片输出没有逐次接触／伤害时间，不能称真实弹速动画。

### P2：主弹、破片、火花接近同一暖色，只有接触箭头使用穿透红绿

**代码事实：** `analysis-visuals.js:138` 主弹尾迹 `0xffc367`，`:150` 弹体 `0xffdf86`，`:158` 冲击环 `0xffcb66`，`:173` 火花 `0xff9a37`，`:181` 破片 `0xffc85c`、透明度 0.65。均无专门宽线／粒子扩张实现；`LineBasicMaterial` 使用默认线宽。`presentation.mjs:1` 的穿透绿／阻挡红主要用于瞄准箭头 `aim()`，不是发射尾迹的状态色。

主弹和破片在不同时间出现，但最终同屏时区分主要依赖几何形状；不能据此断言外站更亮。建议明确主弹、二次破片、纯装饰火花的图例及不同视觉编码；保留受损／重损／失能颜色的既有意义，不能让绿线被理解为击杀。

### P2：随机跳弹后，结果包的条件穿透 verdict 没有同步重算

**已确认的结果契约不一致。** `engine/index.mjs:118` 在 `evaluate` 计算 `verdicts`；`engine/reconstruction.mjs:70` 抽中跳弹后更改 `analysis.status`、截断 layers 并置 `penetrated=false`；`engine/index.mjs:298` 重建 events、internals、trajectory，保留原 `verdicts`。

复现逻辑：有跳弹概率的原始条件穿透结果进入 `fire`，随机抽中跳弹，则包中可能同时有 `analysis.status='ricochet'` 与旧 `verdicts.path='penetrated'`。本次只核对控制流，没有指定真实射线的动态复现。`showShot` 明确显示“本发跳弹”；前置 `showTip` 虽读旧 verdict，但随即被 `hideAim()` 清掉，**不能声称用户会持续看到绿色命中提示**。

建议明确拆分“完好目标条件直穿”与“本发随机结果”的字段／展示；跳弹反射方向未输出，现有动画只停在接触点，不能凭空补一条反弹轨迹。

## 2. 哪些是模拟输出，哪些只是图示

| 层次 | 实际职责与边界 | 锚点 |
| --- | --- | --- |
| 主弹穿透 | 截面多射线相交、分组及逐层穿深；不等于多颗弹丸 | `shot.mjs:16`、`:27`、`:70`、`:179` |
| 主弹可见轨迹 | 入射点前 2.2 m 的演示起点，经过 first 到 trajectory.end 的插值；只画一条折线，不逐条画求解截面射线 | `analysis-visuals.js:224`、`:230`、`:260` |
| 主弹部件接触 | 由层 members 派生；接触事件 `damageState='not-evaluated'`，到达不等于扣血或穿透该内构 | `engine/events.mjs:20`、`playback.mjs:12` |
| 旧几何破片预览 | 首个合格源层、确定性锥采样、首个表面即止；只有几何接触，不扣血。位于 `experiments.fragmentGeometry` | `fragment-preview.mjs:41`、`engine/index.mjs:141` |
| 正常 UI 实射破片 | 同一锥采样 helper，加逐层材料阻力、射程衰减、部件扣血；返回 `fragments.kind='reconstructed-damage'` | `engine/reconstruction.mjs:85`、`:99`、`:115`、`:131` |
| HP／乘员／模块 | `fire` 的持久本地重建快照与本发 changes；不是完整客户端运行状态 | `engine/reconstruction.mjs:19`、`:48`、`:127` |
| 冲击环／20 条火花 | 固定形状与方向的装饰，任何有 first 的 payload 都会播放；不读取伤害量或破片来源，不应作为“未穿也出破片”的证据 | `analysis-visuals.js:226`、`:241`、`:264` |
| 起火、爆炸画面 | 没有火灾传播／爆炸特效接入；报告固定声明未模拟起火。殉爆是本地概率击毁判定 | `damage-summary.mjs:35`、`engine/reconstruction.mjs:59` |
| 原生 effect helper | 接受调用方传入的已编译规则、概率、种子；返回 mask/flag，不连接场景粒子，不替重建器推断致毁 | `engine/damage-effects.mjs:18`、`:46`、`:67`；`engine/index.mjs:283` |

`engine/index.mjs:63` 的导出 capabilities 仍标 `hpDamage:false`、`nativeFragments:false`、`persistentDamage:false`，另列 `reconstruction:'persistent-local-model'`；`contract.mjs:75` 只接受请求 `targetState:'fresh'`，实际 `fire` 会读累计重建状态。不要把这些字段简化解读为“完全没有损伤”，也不要把 `fire` 升格为原版 HP／破片复现。后续应给 API 消费者明确每个方法的能力与状态语义。

## 3. 针对疑点的排查结论

### 阻挡与成功穿透的破片门控

- `fragment-preview.mjs:33` 的 `fragmentSources` 逐层要求 penetrated、exitContact、非 internal、明确 `createSecondaryShatters=true`。未穿透的阻挡层本身不会成为源；无出口、未知允许标志的层也不会。
- 全路径最终 `stopped` 仍可能有来自前方已穿透层的二次破片。这是按层门控的结果，不能按最终 status 一刀切删光破片。同理，后层发生跳弹并不自动抹去前层已经形成的源。
- `path-penetrated` 不保证一定有破片：仍需合格源层及 shell 分区。正常 UI 的旧预览复选框隐藏且默认为关，但 `fire` 的重建破片循环不读取该复选框，**不是它关闭了正常实射破片**。
- 重建 `maxFragmentSources=1` 只取首个合格源，不是渲染裁剪。生成器对单分区 count 限 256、总锥采样限 512；查看到的渲染路径没有另设抽样／段数预算，也没有 `setDrawRange` 隐藏后半段，传来的 rays 全部上传。

### 相机、方向、遮挡、射击位置

- `geometry.mjs:12` 以 Z 镜像连接 Dagor 与 Three 坐标；`analysis.js:414` 镜像入射 origin/direction，`analysis-visuals.js:228`、`:248` 镜像主弹与破片点。碰撞节点先 `transformPoint` 后镜像，未发现这条链路重复镜像／方向反转的明确缺陷。
- 主弹求解的部分 contact 来自截面偏移射线，渲染只在 first 与 end 之间插值，不能把该示意线称为每条求解射线的精确回放。当前无证据量化其几何误差。
- `viewer.js:79` 创建独立透明 effectRenderer，`:223` 独立绘制 effectScene；主弹、火花、破片材质 `depthTest:false`。因此“被高清外壳深度挡住所有破片”不符合此链路。内构使用主场景常规深度测试，部件可互相遮挡；最终深灰失能轮廓是否难辨需用户看预览判断。
- 自动 X-ray 默认选中（`analysis-panel.mjs:16`）；`analysis.js:675` 在 showShot 后段切到内构。手动关闭它时，内构颜色不可见是当前视图选择，不是 HP 未输出。
- `visuals.damage` 只更新 vertex color，不动几何 position、相机、轨迹或回放进度；`setMode` 只切可见性及 ghost。相机变化的 `invalidate()` 取消在算请求和瞄准，不清已有回放。侧看按钮 `analysis.js:828` 根据已保存的 target/direction 转相机，射线不随新镜头重算。未发现状态重着色把旧命中点移到新相机方向的代码。
- 侧看并非自动动作；从发射视角观察时轨迹可能投影较短，这是待人工确认的解释。不能将相机 foreshortening 当作已证实 bug。

### 取消与旧消息

- Worker `analysis-worker.js:64` 使用 shotGeneration；重建 `:43`、`:94`、`:126` 在 yield 后／提交前查取消、epoch 和 current 快照。reset／重叠 fire 不会提交旧 HP，已有测试通过。
- `analysis-visuals.js:212` 清除时取消 rAF；`:225` 新 shoot 先 clear，避免旧回放继续驱动新 payload。seek 只改展示，replay 不发送新 fire，因此不重复扣血。
- **已确认的接收顺序风险，尚未动态复现：** `analysis.js:690` 在 `:735` revision 检查、`:750` 请求 ID 检查之前就应用 damage。若旧 hit 已提交并排队，用户随后 reset／改条件／转镜头，旧 hit 即使被结果面板拒绝仍可先更新累计颜色和 destroyed。转镜头时接收已经提交的累计 HP 可能合理；reset 场景则可短暂回显旧损伤，直到 reset 的 damage-state 到达。不能把它说成 Worker 取消失效或已经证明永久回滚。建议把累计快照增加明确状态代次，并分别约束“已提交累计状态”与“当前射线回放”，不要简单丢弃一切旧 revision 的已提交 HP。

## 4. 现有测试证据

仅跑与疑点直接相关的现有测试，未新增测试或临时测试脚本：

```sh
node --test --test-name-pattern='batched original interior|scrubbing highlights|forbidden, internal|real model ray damages|cancellation, overlapping|compact report|cumulative and uncomputed' scripts/protection/render-performance.test.mjs scripts/protection/continuation.test.mjs scripts/protection/hit-power.test.mjs scripts/protection/reconstruction.test.mjs scripts/protection/damage-summary.test.mjs
```

结果：**7 项通过，0 失败**。分别覆盖损伤色覆盖选中色、接触到达顺序／阻挡终点、合法破片源、真实基线模型破片扣血与累计／重置、取消／重叠／重置不提交旧 HP、简化报告的本发新增损伤及未知火灾、累计致毁措辞。没有把这些通过结果当作 3BM60 支持、浏览器 GPU 呈现或外站一致性验证。

## 5. 值得实施的顺序与准确性缺口

1. 先统一“穿透支持／重建实射支持”的准入及错误文案，解决可选弹却无法开火的确定缺口；同步明确导出能力字段。
2. 独立呈现本发接触／新增损伤，避免最终 HP 色覆盖全部反馈；按破口时序展开现有破片线，增强主弹与二次破片区分。这些可先做成纯呈现改进，不改物理结论。
3. 给伤害快照加 reset 代次，整理条件 verdict 与本发随机结果的契约，再考虑更细的逐接触回放。
4. 原生破片生成、穿后能量桥接、装药／泄压板、火灾、维修／补员、损毁部件的碰撞变化仍有准确性缺口（见重建配置 differences）。本次不因外站更热闹就放大破片数量、伤害或制造火灾／爆炸。

所有事项均为提案；已确认实现缺口交主 Agent 协调，本文没有源代码补丁或发布操作。
