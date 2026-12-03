# 日本地图 CAS 任务候选

## 工作台动态单人配置

CAS详情通过已有账号工作区读取本人绑定车库。选定国家后才加载该国vehicleStore快照，选择已拥有飞机与已核对原生挂载，确认后由浏览器按当前强度生成本地BLK。`src/training-builder.ts` 复用无Node依赖的 `mission.mjs` / `local-core.mjs`；CLI文件读取与打包仍在原包装入口。部署图和生成后的单位/队伍/原生坐标通过独立测试逐项核对。`data/cas-local-player-presets.json` 当前含12架机型24组原生对地预设，未核对型号不推断默认挂载。

2026-12-04实测反馈修订：使用manual恢复与显式unitRespawn将首次出击和3次有限复活绑定到同一原生空中区；不再给所有机型强制850km/h。坦克停留阶段向敌方MBT squad下达一次交战指令，恢复移动时重新发导航命令。玩家实际复活位置、坦克交火和机场补给仍需客户端验证。

## 本地单人苏-30MKK候选

`node previews/cas-training/local.mjs` 从同一场景生成固定玩家的本地 `singleMission`，与 URL 房间版分开。它移除房间出生点及第二玩家占位，使用 `data/cas-local-player-presets.json` 中已核对的原生预设：6枚Kh-29TD、2枚RVV-AE、4枚R-73E。玩家需要账号当前可用的苏-30MKK。标题与 `locDesc` 目标说明直接写入，日期仍需客户端语言条目，详见 `LOCAL-README.txt`。

运行 `node --test previews/cas-training/local.test.mjs previews/cas-training/tactics.test.mjs` 后，用 `python3 previews/cas-training/package-local.py` 打包；`--stage` 仅写入新的哈希资源，不切换页面或发布。复用共享ZIP权限与UID1000实际解压校验。另生成绕开FSM的移动诊断任务，默认ZIP仅收录标准训练，避免误选诊断任务。结构检查不能代替游戏验证。

`data/cas-airfields.json` 保留同地图原生T1动态机场的完整矩阵、实际跑道定义摘要与来源哈希。本地任务实例化内建机场对象、注册原生机场入口并增加返场航点；不添加机场额外AAA，地面仍各16辆。跑道端点距离3200米，正常降落后的维修、加油及装填由原生机场机制处理，实际计时仍待首降确认。

2026-12-03 实机反馈修订：区域目标通过 `unitMoveTo` 发出，先单独恢复navmesh和正速度；禁用的手动触发器保留原生periodicEvent形状并使用 `after_activation=disable`。这些字段有一手任务依据，整组在当前客户端中的移动效果仍待实测。

游戏任务文件使用 `.blk` 格式。此目录的 `.mjs` 用于开发时生成和检查任务；任务包包含三份BLK及纯文本使用说明。工作台内 `#/training/` 为AI训练列表，区分CAS与空战；`#/training/cas/japan` 为日本地图独立详情，提供难度选择、任务直链、ZIP下载、机型建议及使用步骤，复用现有导航和账号栏。玩家选择 A 队，用自己的机库飞机与挂载。当前只完成静态检查，未在游戏客户端运行。

## 构建

在仓库根目录运行，使用 Node.js 内置模块，无新增依赖：

```sh
node previews/cas-training/generate.mjs
node previews/cas-training/check.mjs artifacts/private-cas-ai-research/cas-build/output
node --test previews/cas-training/tactics.test.mjs
python3 previews/cas-training/package.py
```

默认生成器读取源码中的净化 `data/japan-scene.json`、`data/units.json` 和根目录正式 `data/cas-ai-policies.json`，能从Git独立重建相同任务。地图数据只保留必要原生锚点、来源URL与摘要，不含玩家轨迹或私有路径。

`data/recommended-aircraft.json` 保留十二架推荐与扩展机型、获取类型和条件式陆战历史BR；对应信息在 `USER-README.txt` 中以纯文本交付。扩展机型不冒充同图实见。

可选前两个参数为场景JSON和输出目录。研究阶段的私有 `map-plan.json` 可作为覆盖输入，生成器会先核对其固定版本原生区域来源摘要，再取锚点；生成器不读取玩家昵称、游戏UID或原始录像。

每个任务同时输出 `.blk` 和相同字节的本地 `.blk.txt`。公开原始任务直链使用 `任务名.<内容哈希>.blk`；ZIP只打包三份BLK和 `README-zh-CN.txt`。package.py 校验构建哈希后打包，显式设置ZIP权限并以普通用户在tmpfs解压读回，更新内容寻址任务URL与工作台数据；它只生成发布输入，不自行上传，不打包录像或研究证据。

## 设计规则

- 地图 `levels/avg_japan.bin`，B 点沿用游戏原生区域中心和约63米半径。
- 三档都严格为每方16辆地面载具，防空计入总数，全部开局部署；无额外增援。玩家飞机不占地面16辆名额。
- 入门：友15辆M1A1＋1辆M247；敌15辆T-80U＋1辆原版ZSU-23-4高炮。
- 标准：友15辆M1A1＋1辆M247；敌15辆T-80U＋1辆Tor-M1。
- 压力：友14辆M1A1＋2辆M247；敌14辆T-80U＋1辆Tor-M1与1辆原版ZSU-23-4。
- 每队坦克分先锋、机动、支援三组，15辆按5/5/5，14辆按5/5/4；所有车辆开局已在场，待命不代表额外增援。
- 使用一秒同步调度的分组/单位状态机；每个单位只在状态转换时收到移动、停驻或攻击指令，不再每5秒盲目重发攻击任务。
- 三组计划投入：入门0/20/45秒，标准0/10/24秒，压力0/4/12秒；组内另有错时。标准/压力在本组损失2辆后可分别短停12/7秒重整一次，保留当前路段后恢复。
- 对方连续独占B达到30/18/8秒时，机动与支援组可一次提前投入，或从A/C阶段显式改派B；重整优先，未恢复前不执行反夺。
- 到B的判定来自该单位的区域条件，不能把发出移动指令当成已经抵达；驻B单位连续3个有效采样秒离开B后会收到返B指令。
- 停驻候选和阶段阈值是参考录像与开源机制的设计初值，不是拟合的人类概率、瞄准时间或实际反应时间。
- 现有录像地面Y与原生任务高度不符，不使用它。只用已知原生出生点及A/C/B终点XYZ；实际通行路线由原生navmesh决定，不宣称逐点重放真人走廊、验证沿途掩体或掌握地形表面高度。
- 标准/压力的机动与支援按出生列经过原生A或C终点，再推进B；入门直接向B。A/C只是路线锚点，胜负仍由B决定。这不等于通行、掩体或侧翼优势已经验证。
- 当前实际地面单位决定自定义占领：连续120秒独占B获胜，争夺或空区重置计时。飞机不参与。此规则不是已验证的原生AI占点。
- 一方全部16辆地面载具（含防空）被击毁也会结束任务。不复活已击毁单位，不无限刷兵。
- 坦克使用正常配置、原生可见性与碰撞约束。Tor-M1显式配置8枚9M331，不使用参考作品的100枚增强配置；高炮使用原生默认武器配置。当前客户端实际弹药载入及雷达/制导仍待验证。
- 不加推力、不设无敌、不取消炮塔运动限制、不自动补弹。补给/重置通过机库重新出击、重新开房完成；没有绑定未验证快捷键。

## 首次试用

复制所需难度的原始任务URL → 自定义战斗 → 创建房间 → 通过URL添加任务。选择历史模式，允许空队伍，关闭房间自动添加的机器人；任务自身已有AI。放开所需科技树/等级，加入A队星形一方，选择空中出生。

- 入门：`https://render.mrtreasure.cc/war-thunder-trees/cas-training/cas-japan-introduction.10123a1c715d1eff.blk`
- 标准：`https://render.mrtreasure.cc/war-thunder-trees/cas-training/cas-japan-standard.c2251ae4ee9bda6d.blk`
- 压力：`https://render.mrtreasure.cc/war-thunder-trees/cas-training/cas-japan-pressure.244cc8c89e211c31.blk`

只有客户端确认通过后，才可声称机库选择、出生、寻路、实际交火、雷达/制导和占领胜负运行正常。公开直链直接返回原始BLK，与ZIP中的对应任务字节一致；当前客户端加载与托管响应仍待试用。ZIP中的BLK仍是同一个URL房间任务，不是固定机型本地单人版。

## GitHub算法借鉴

- [OpenRA小队状态机](https://github.com/OpenRA/OpenRA/blob/b70cab2b43d831039b21528ac88f46180ae02b88/OpenRA.Mods.Common/Traits/BotModules/Squads/StateMachine.cs)：借鉴角色分组、状态进入/退出和动作归属。
- [libGDX状态机](https://github.com/libgdx/gdx-ai/blob/6726e345248ddcad7cec0737f6ad83e4e028266d/gdx-ai/src/com/badlogic/gdx/ai/fsm/DefaultStateMachine.java)：借鉴状态内检查与状态转换发令的区分。
- [BehaviorTree.CPP优先级重评估](https://github.com/BehaviorTree/BehaviorTree.CPP/blob/365b2e499d34ba1220588188a7aa045158909b0f/src/controls/reactive_fallback.cpp)：借鉴高优先级重整打断低优先级推进，并清除过期命令标记。
- [战雷双边地面编组示例](https://github.com/UmniK/WarThunder_Missions/blob/ad9dc9b0333b382e7eed9a08564e280fe8fdce9f/Mission/Modern_Aviation_Polygon_v1.blk)：核对真实任务中的双边交战与编组条件；不照搬其周期攻击刷新。

本实现自写状态规则，没有移植上述Java/C++/C#运行库或复制其源码。完整GOAP、自动掩体、敌人可见性传感器和底层武器AI不在本轮实现中。已有可见性配置与命名目标列表不等于已证明原生AI不会追踪未见目标。

## 静态检查与来源

`check.mjs` 独立读取生成文件，检查BLK语法、重复ID、单位/区域/变量/触发器引用、只让地面单位占点、每队16辆（含防空）的实体数量、完整损失判定、独立原生出生点、原生地面锚点范围、禁止无敌/推力增强，以及BLK/TXT字节完全相同。另核对同步调度、唯一分组与无异步wait。`tactics.test.mjs`解释生成后的BLK，检查命令不重发、重整优先且恢复同段、一次反夺、驻B返回和死亡门控；它不模拟游戏引擎的寻路、武器或感知，不证明动作被引擎接受。

采用下列公开文档/一手作品中的标准数据结构，任务场景、规则、生成器与文案自行编写，没有复制整份第三方作品：

- [官方 Wiki 坦克任务教程](https://wiki.warthunder.com/737)：正常可见性设置，以及 `unitSetProperties` 的 `stand`/`navmesh` 移动方式。
- [CDK 触发器说明](https://wiki.warthunder.com/cdk/7436-cdk-mission-editor-triggers)：区域、变量、触发器激活、单位状态和任务结束动作。
- [多人空战训练任务](https://live.warthunder.com/post/1080075/en/)：双队玩家翼队、房间出生区域、攻击、睡眠/唤醒结构。
- [对地练习房间任务](https://live.warthunder.com/post/1045284/en/)：`dummy_plane` 玩家槽、URL房间设置、变量计数、`getUnitsCount` 和 `triggerActivate` 的现有字段。
- [突尼斯CAS训练](https://live.warthunder.com/post/1184235/en/)：区域存活条件、变量算术与地面对象结构。
- [防空任务](https://live.warthunder.com/post/1168938/en/)：Tor-M1实体/弹药身份；原作增强弹药数量未沿用。
- [官方 Tor-M1资料](https://wiki.warthunder.com/unit/ussr_tor_m1)：9M331与8枚载弹量。
- [原版ZSU-23-4资料](https://wiki.warthunder.com/unit/ussr_zsu_23_4)：无导弹原版车型，不与M4改型混用。

公开直链和本地源码均不需要携带玩家登录态。URL开房资格沿用官方规定；作品上传WT Live、官方收录和当前候选试用是不同流程。
