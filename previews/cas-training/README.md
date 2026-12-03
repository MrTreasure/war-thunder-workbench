# 日本地图 CAS 任务候选

游戏任务文件使用 `.blk` 格式。此目录的 `.mjs` 用于开发时生成和检查任务；任务包包含三份BLK及纯文本使用说明。工作台内 `#/training/` 为AI训练列表，区分CAS与空战；`#/training/cas/japan` 为日本地图独立详情，提供难度选择、任务直链、ZIP下载、机型建议及使用步骤，复用现有导航和账号栏。玩家选择 A 队，用自己的机库飞机与挂载。当前只完成静态检查，未在游戏客户端运行。

## 构建

在仓库根目录运行，使用 Node.js 内置模块，无新增依赖：

```sh
node previews/cas-training/generate.mjs
node previews/cas-training/check.mjs artifacts/private-cas-ai-research/cas-build/output
python3 previews/cas-training/package.py
```

默认生成器只读取源码中的净化 `data/japan-scene.json`、`data/units.json`，能从Git独立重建相同任务。地图数据只保留必要原生锚点、来源URL与摘要，不含玩家轨迹或私有路径。

`data/recommended-aircraft.json` 保留十二架推荐与扩展机型、获取类型和条件式陆战历史BR；对应信息在 `USER-README.txt` 中以纯文本交付。扩展机型不冒充同图实见。

可选前两个参数为场景JSON和输出目录。研究阶段的私有 `map-plan.json` 可作为覆盖输入，生成器会先核对其固定版本原生区域来源摘要，再取锚点；它和默认净化场景已核对生成同字节BLK。生成器不读取玩家昵称、游戏UID或原始录像。

每个任务同时输出 `.blk` 和相同字节的本地 `.blk.txt`。公开原始任务直链使用 `任务名.blk.<内容哈希>.txt`；ZIP只打包三份BLK和 `README-zh-CN.txt`。package.py 校验构建哈希后打包，显式设置ZIP权限并以普通用户在tmpfs解压读回，更新内容寻址任务URL与工作台数据；它只生成发布输入，不自行上传，不打包录像或研究证据。

## 设计规则

- 地图 `levels/avg_japan.bin`，B 点沿用游戏原生区域中心和约63米半径。
- 三档都严格为每方16辆地面载具，防空计入总数，全部开局部署；无额外增援。玩家飞机不占地面16辆名额。
- 入门：友15辆M1A1＋1辆M247；敌15辆T-80U＋1辆原版ZSU-23-4高炮。
- 标准：友15辆M1A1＋1辆M247；敌15辆T-80U＋1辆Tor-M1。
- 压力：友14辆M1A1＋2辆M247；敌14辆T-80U＋1辆Tor-M1与1辆原版ZSU-23-4。
- 坦克沿两方原生出生锚点向B推进。每单位独立阶段，停驻候选4/7/13/25/40秒；这是参考录像分位数选择的设计值，不是精确拟合概率或瞄准时间。
- 现有录像地面Y与原生任务高度不符，不使用它。只用已知原生起终点XYZ；实际通行路线由原生navmesh决定，不宣称逐点重放真人走廊、验证沿途掩体或掌握地形表面高度。
- 暂时只在出发阶段安排停驻，随后导航到B；没有虚构未验证高度的中途路线节点。
- 当前实际地面单位决定自定义占领：连续120秒独占B获胜，争夺或空区重置计时。飞机不参与。此规则不是已验证的原生AI占点。
- 一方全部16辆地面载具（含防空）被击毁也会结束任务。不复活已击毁单位，不无限刷兵。
- 坦克使用正常配置、原生可见性与碰撞约束。Tor-M1显式配置8枚9M331，不使用参考作品的100枚增强配置；高炮使用原生默认武器配置。当前客户端实际弹药载入及雷达/制导仍待验证。
- 不加推力、不设无敌、不取消炮塔运动限制、不自动补弹。补给/重置通过机库重新出击、重新开房完成；没有绑定未验证快捷键。

## 首次试用

复制所需难度的原始任务URL → 自定义战斗 → 创建房间 → 通过URL添加任务。选择历史模式，允许空队伍，关闭房间自动添加的机器人；任务自身已有AI。放开所需科技树/等级，加入A队星形一方，选择空中出生。

- 入门：`https://render.mrtreasure.cc/war-thunder-trees/cas-training/cas-japan-introduction.blk.712738d4ab498196.txt`
- 标准：`https://render.mrtreasure.cc/war-thunder-trees/cas-training/cas-japan-standard.blk.956e54009ab91ab7.txt`
- 压力：`https://render.mrtreasure.cc/war-thunder-trees/cas-training/cas-japan-pressure.blk.70e46cecbfb790ae.txt`

只有客户端确认通过后，才可声称机库选择、出生、寻路、实际交火、雷达/制导和占领胜负运行正常。`.txt`直链内容等同BLK，但当前游戏对该扩展和托管响应的兼容仍待验证。ZIP中的BLK仍是同一个URL房间任务，不是固定机型本地单人版。

## 静态检查与来源

`check.mjs` 独立读取生成文件，检查BLK语法、重复ID、单位/区域/变量/触发器引用、只让地面单位占点、每队16辆（含防空）的实体数量、完整损失判定、独立原生出生点、原生地面锚点范围、禁止无敌/推力增强，以及BLK/TXT字节完全相同。它不模拟游戏引擎，不证明动作被引擎接受。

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
