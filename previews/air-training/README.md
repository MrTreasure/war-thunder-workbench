# 越南空战训练任务候选

玩家通过多人URL任务加入A队，用自己的机库飞机和合法挂载；选择历史空战规则、允许空队伍、关闭额外自动机器人。B队为任务敌机。当前未游戏试飞，原生感知边界、机库替换、真人在空判断、飞行与净空、导弹发射和雷达/制导均待客户端确认。

## 构建与检查

从仓库根目录运行（Node.js/Python标准库，无新增依赖）：

```sh
node previews/air-training/generate.mjs
node previews/air-training/check.mjs
node --test previews/air-training/state.test.mjs
python3 previews/air-training/package.py
```

生成器支持场景路径和输出目录两个位置参数。正式场景为 `data/air-training-scene.json`；三档参数来自 `data/air-ai-policies.json`。`data/air-training.json` 保存工作台公开目录，打包只更新任务 `url` 与 `zipURL`。教学、标准与压力的实际敌机数量、交战许可时刻和练习时长，由构建清单与正式策略比对后写入包内说明；不在本文重复手写参数表。

复用 `previews/cas-training/blk.mjs` 的AST；空战生成器、独立结构检查和解释器测试位于本目录。解释器只执行状态契约，不模拟飞机、玩家替换、雷达、导弹或地形。

## 状态与武器

所有敌机开局存在，按策略改变交战许可，不延迟生成、传送或无限刷兵。飞行技能统一NORMAL，差异来自敌机数量和许可时刻。Su-30SM2使用原生 `su_30sm2_r77` 有限预设；每架12枚R-77-1来自8个单弹槽与2个双弹槽，不使用脚本弹药覆盖/补充。敌机初始速度只设置一次，不锁速或增加性能。

A队首名实际在空真人开始计时；连续5秒无真人在空结束练习，可由离机、落地或退出等触发，不宣称确认死亡。击毁全部命名敌机或练习超时会结束；超时只表示存活练习完成，不计作成功躲弹。攻击许可只发一次，不每秒重发覆盖原生AI。完整的参数和约束以场景、策略及生成manifest为准。

## 打包与NAS发布输入

`package.py` 是空战轻薄wrapper，调用 `previews/mission-tools/package.py`；不导入带副作用的CAS打包器。通用工具可独立使用以下CLI：

```text
--catalog <catalog.json>
--input <verified-output-directory>
--readme <template.txt>
--public-prefix <https://render.mrtreasure.cc/war-thunder-trees/slug/>
--archive-folder <ZIP-root-name>
--archive-stem <content-addressed-ZIP-stem>
--stage
```

默认读取私有 `air-build/output/build-manifest.json`，校验所有BLK字节、SHA-256与同名 `.blk.txt` 一致性，生成三份 `任务名.<SHA256前16位>.blk` 原始任务与一个哈希ZIP至相邻 `public-files/`。`public-files-manifest.json`、`zip-validation.json` 留在私有构建目录。README模板的 `{{MISSION_URL:introduction}}` 等占位符只替换输出，不改源模板。

ZIP只包含一个目录、三份BLK和中文README。条目排序与时间戳固定，目录0755、文件0644，不继承NAS权限。必须由UID1000在 `/dev/shm` 使用实际unzip解压并读回全部文件、核对哈希和权限；只跑 `unzip -t` 不算通过。构建时间不会写入ZIP。

全部必要项目检查及Git版本完成后，可由负责发布的代理执行：

```sh
python3 previews/air-training/package.py --stage
```

该命令只从已验证的公开资源manifest准备既有NAS内部发布输入 `.../war-thunder-trees/air-training/`，不调用部署、不改HTML。先检查全部资源、清单、目录/文件名、ZIP验证凭证与现有不可变文件，再原子写入四个哈希资源；保留旧哈希。stage不等于已上线。后续独立Render预览遵循项目资源先于HTML及鉴权要求，地址前缀为 `https://render.mrtreasure.cc/war-thunder-trees/air-training/`。任务详情为 `#/training/air/vietnam`；仅在真实发布后交付完整站点链接。

## 来源与证据边界

版本化场景保留净化后的URL、固定commit、SHA-256、原生矩阵及坐标推导。关键证据包括：

- [越南官方空战录像](https://warthunder.com/en/tournament/replay/4162617603897783514)：地图及空战历史模式来源。
- [City官方空战录像](https://warthunder.com/en/tournament/replay/4162617603899975871)：精确Su-30SM2/R-77-1交战组合；不称为越南场内观测。
- [原生越南top-rank区域](https://github.com/gszabi99/War-Thunder-Datamine/blob/ec34510b0e7494101adaef1f71bf30cc5e0bebb1/mis.vromfs.bin_u/gamedata/missions/cta/planes/historical/bfd/air_vietnam_generic/airfields/template_airfields_top_ranks.blkx)：玩家原生锚点与敌机设计基准；敌机点是推导设计位置，不称原始出生点。
- [原生飞机配置](https://github.com/gszabi99/War-Thunder-Datamine/blob/ec34510b0e7494101adaef1f71bf30cc5e0bebb1/aces.vromfs.bin_u/gamedata/flightmodels/su_30sm2.blkx) 与 [原生武器预设](https://github.com/gszabi99/War-Thunder-Datamine/blob/ec34510b0e7494101adaef1f71bf30cc5e0bebb1/aces.vromfs.bin_u/gamedata/flightmodels/weaponpresets/su_30sm2_r77.blkx)：精确飞机/预设/挂槽身份。
- [既有多人空战任务](https://live.warthunder.com/post/1080075/en/)：玩家槽位、出生和攻击结构参考；不复制整份任务或增强参数。
- [官方URL任务说明](https://wiki.warthunder.com/cdk/launch_custom_mission)：开房资格与入口以当前规则为准。

原始录像、匿名研究明细、玩家身份和私有目录不进入公开包；维护技能只保存在本机私有技能目录，不复制到仓库。交付分别报告结构/状态检查、HTTPS字节核对、游戏内验证，互不替代。
