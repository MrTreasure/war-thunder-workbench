# 导弹游戏配置补充

固定来源：`gszabi99/War-Thunder-Datamine`，完整提交 `bf3b1a0a0a8b2cd3023f9db3185e0f6b86060669`，游戏版本 `2.61.0.58`。资料只补充挂载详情与导弹对比，不修改 Wiki 参数、挂载内容身份、保存方案或分享身份。

## 覆盖与映射

首批 20 个精确改型，覆盖当前本地 145 辆载具的至少一种挂载选项。共 21 条来源路径：20 个武器文件加同一提交的根目录 `version`。每型输出 9 项配置参数，其中 8 项直接解析原始字段，导引头类型由两个导引头结构判定。所有武器文件都在 `aces.vromfs.bin_u/gamedata/weapons/rocketguns/` 下，扩展名为 `.blkx`。以下对应关系均已从固定提交逐文件读取并核对 `rocket.bulletName`，它必须与文件基础名及资料 ID 相同。

| 本地精确型号（省略统一的 air-to-air missiles 后缀） | Wiki weaponId | 文件基础名 |
| --- | --- | --- |
| R-77 | r_77 | su_r_77 |
| R-77-1 | r_77 | su_r_77_1 |
| R-73 / R-73E | r73 | su_r_73 / su_r_73e |
| R-27R / R-27R1 | r27 | su_r_27r / su_r_27r1 |
| R-27ER / R-27ER1 | r27 | su_r_27er / su_r_27er1 |
| R-27T / R-27T1 | r27 | su_r_27t / su_r_27t1 |
| R-27ET / R-27ET1 | r27 | su_r_27et / su_r_27et1 |
| AIM-120A AMRAAM | aim120_amraam | us_aim_120a |
| AIM-120B AMRAAM | aim120_amraam | us_aim_120b |
| AIM-120C-5 AMRAAM | aim120_amraam | us_aim_120c_5 |
| AIM-120D AMRAAM | aim120_amraam | us_aim_120d |
| PL-12 / PL-12A | pl_12 | cn_pl12 / cn_pl12a |
| AIM-9L Sidewinder | aim9l_sidewinder | us_aim9l_sidewinder |
| AIM-9M Sidewinder | aim9m_sidewinder | us_aim9m_sidewinder |

匹配同时要求 `weaponId` 与完整规范化名称相同。规范化仅处理 Unicode、空白和开头的挂架数量（如 `2 ×`）。不按子串匹配，不通过家族共用 Wiki ID 推断改型。BOL 混合挂载、其他改型、缺失 ID 均不补配。首批没有别名映射；每条 `mappingEvidence` 保存本地真实选项、来源日期与哈希、对应载具清单以及配置弹体名称。PL-15 尚未在当前本地选项中找到精确身份，未纳入。

## 参数含义

| 字段 | 原始路径 | 解释 |
| --- | --- | --- |
| guidanceType | rocket.guidanceType | 原始制导类别；radar 为雷达，optical 为光学，不进一步推断红外类别 |
| seekerKind | rocket.guidance.radarSeeker / opticalSeeker | 存在对应结构时记录配置类型；结构存在不代表主动雷达 |
| radarActive | rocket.guidance.radarSeeker.active | 仅显式布尔值有效，缺失为未知；不因雷达结构存在而写 true，也不将缺失写 false |
| datalink | rocket.guidance.inertialGuidance.datalink | 仅记录显式数据链配置 |
| inertialNavigation | rocket.guidance.inertialNavigation | 仅记录显式惯性导航配置 |
| lockAfterLaunch | rocket.guidance.lockAfterLaunch | 配置开关，不承诺任意交战条件下的能力 |
| motorDurationSeconds | rocket.timeFire | 第一发动机阶段，秒 |
| sustainDurationSeconds | rocket.timeFire1 | 后续发动机阶段，秒；缺失不填零、不推断总时长 |
| lockDistanceMetres | rocket.guidance.lockDistance | 原始锁定距离配置，米；与 Wiki 发射距离分行展示 |

不生成有效射程、不可逃逸区或综合评分。数值只接受有限非负数；显式 0 与缺失 null 分开，显式 false 显示“否”。采集来源的完整 commit、路径、URL、实际 checkedAt、字节数、SHA256 与解析版本逐文件保存。私有原件按共享采集器复用并验证，避免重复下载。页面分别给出 Wiki 来源和配置来源、版本及采集日期。

## 采集与检查

```sh
node scripts/collect-datamine-weapons.mjs --commit bf3b1a0a0a8b2cd3023f9db3185e0f6b86060669 --proxy http://127.0.0.1:7897
node scripts/collect-datamine-weapons.mjs --commit bf3b1a0a0a8b2cd3023f9db3185e0f6b86060669 --offline
node --experimental-strip-types scripts/check-datamine-weapons.mjs
node --experimental-strip-types scripts/check-datamine-weapons.mjs --verify-source-cache
node --experimental-strip-types scripts/check-loadouts.mjs
```

CLI 必须给完整 `--commit`，可用 `--cache-dir` 指定私有缓存，默认 `artifacts/private-datamine-cache`；武器远程文件使用共享 `fetchDatamineJSON`，根目录 `version` 使用共享 `fetchDatamineSource`。游戏版本始终从同一 commit 的 `version` 文件解析，根字段 `versionSource` 保存完整来源元数据；可选 `--game-version` 只用于断言预期版本，不符即失败，不能重标版本。对比候选使用 `--output <独立候选路径>`，不会主动发布。`--help` / `-h` 在读取目录或请求来源之前返回。导出 `collectWeapons(options)` 可供主流程调用。未知或新增型号需先人工添加精确映射，采集器不扫描全部武器。

武器来源 404 将该型号记为 unknown，参数为 null；版本文件缺失、403、429 及其他错误终止且不替换现有输出。全部完成后才原子替换候选文件。

默认检查仅依赖源码中的正式数据，适用于不含 `artifacts` 的源码上传和 CI；验证数据结构、来源元数据格式、精确本地映射、合成解析回归、改型隔离、组合挂载拒绝、false/0/null、对比快照隔离、同弹不同挂架去重及最多六型。默认不读取私有缓存、不访问网络，也不宣称已重新核验原始字节。

只有显式 `--verify-source-cache` 才逐文件离线读取私有原件，核对字节数、哈希、元数据、版本及重新解析结果；可用 `--source-cache-dir <私有目录>` 指定缓存。原始武器和版本输入保留供此检查及 `collect-datamine-weapons.mjs --offline` 重建，缺少原件时该显式检查失败，不自动联网。原字段名保留在上述来源表，页面使用中文名称，不推断有效射程。

对比时将配置连同 provenance 深拷贝到 `ComparedMissile.datamine`；后续加载、资料更新和移除操作不会回写原方案。Wiki 比较行继续使用原快照，配置比较行独立追加。未覆盖的型号在混合对比中显示“未知”。
