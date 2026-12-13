# Datamine 1.x 历史媒体调查

2026-12-09：已完成一次有界的本地 Git 历史调查、来源登记与清理。全部读取固定 commit；未新增远程请求、查询 Wiki、修改同步器/consumer 或更新已发布资料。

## 实际覆盖范围

调查基线：`5359b9a676cdc6ac6b055a26423a4291d198210b`。完整 master 祖先链共 **4,171 个提交**；通过实际 `version` 或早期 `aces.vromfs.bin_u/version` 内容识别出 **360 个 1.x 提交、351 个不同版本号**。未用提交标题代替版本原件。

| 边界 | 完整 commit | 提交时间 UTC | 内容 |
| --- | --- | --- | --- |
| 空根 | `707d4a472a3017740b3fca0304750d624e41181d` | 2020-03-09 22:05:15 | 无 parent，仅 `.gitattributes` |
| 最早资料 | `b3b024502ad686e69d1f93e92c69ea303230186b` | 2020-03-09 22:43:50 | `1.95.1.7` |
| 最后一个已识别 1.x 提交 | `90ca358deb75531a03a7ace0fa0aa31ba7dec55d` | 2020-11-15 09:48:22 | `1.101.2.67` |

本仓历史没有覆盖 1.41 等更早客户端。原来的 2.62 tar/snapshot 只含单版文件树；本次通过完整 Git 对象库调查历史，不是重新解压 tar。

具体工作量：

- 枚举全部 360 个 1.x 提交的 regular/blob 路径、对象 ID，以及相邻 1.x 状态的新增/删除路径；为每版树清单记录字节数及 SHA-256。
- 枚举 **10,692 个图片路径、46,100 个去重图片 blob**。此处图片按 PNG/JPEG/TGA/DDS/WebP/BMP/TIFF/AVIF 扩展名计数，不包含 SVG 图标；只枚举元数据，没有解码全部图片。
- 按目录、文件类型和 GUI 引用选择并核对 **1,387 个去重候选文本 blob**，其中 **802 个本地化 CSV blob**；其中 67 个文本对象含相关 GUI 引用线索。
- 通过单位名称 key 建立 **2,292 个不同载具 ID**，去掉可选 `units/` 前缀和 `_0` 名称后缀，再检查实际 GUI 所引用的 `encyclopedia/<id>/desc`：**精确车型正文匹配 0**。
- 全部 CSV 路径均纳入，包括 `lang.vromfs.bin_u`、`regional.vromfs.bin_u` 及历史 regional 临时目录，不只检查当前语言目录。
- `aces.vromfs.bin_u/lang/` 在这些提交中出现 19 个路径，文件名为 credits、EULA、NDA 类；没有载具介绍 CSV。未发现 `oldlang` 路径。不能据此推断未入库的客户端文件也不存在介绍。

祖先链中有 48 个提交在上述两个版本路径下均无原件：1 个空根和 47 个 2025 年提交；没有缺失版本原件的早期 1.x 标题提交。两个版本路径同时存在时也未发现内容冲突。

[最早资料提交](https://github.com/gszabi99/War-Thunder-Datamine/commit/b3b024502ad686e69d1f93e92c69ea303230186b)、[最早 version](https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/b3b024502ad686e69d1f93e92c69ea303230186b/aces.vromfs.bin_u/version)、[最后 1.x version](https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/90ca358deb75531a03a7ace0fa0aa31ba7dec55d/aces.vromfs.bin_u/version)。

## 采集结论

### 真实历史照片：确证 0 张

目录变更及 GUI 引用没有给出可确认为历史照片的新增线索。共检查 4 张有目录/车型线索的原件，均排除：

| 固定版本与路径 | 结论 |
| --- | --- |
| `1.101.2.67`：`tex.vromfs.bin_u/aircrafts/p-26a_34.png` | 做旧相框游戏渲染卡 |
| `1.101.2.67`：`images.vromfs.bin_u/chapters/honolulu.png` | 战役场景游戏渲染图 |
| `1.97.1.53`：`tex.vromfs.bin_u/aircrafts/p-36a_rasmussen.png` | 最早 tex 目录版本的做旧渲染卡 |
| `1.97.1.53`：`tex.vromfs.bin_u/tanks/germ_pzkpfw_vi_ausf_h1_tiger.png` | 最早 tex 目录版本的做旧渲染卡 |

两张 1.97 样本固定于 `d9648ceaf2ed58a0f9a4f6b9d3d48a46eb6ce7af`。4 张均保留来源 URL、读取时间、bytes、SHA-256 与 Git blob；**原渲染副本已删除**，不计入用户要求的历史照片、不上传、不充当前端图片回退。完整 Git 的旧 blob 仍可重读。

**0 张是本次有界核对的确证数量，不是对 46,100 个图片 blob 全部内容的否定证明。** 未无界扫描/解码所有二进制，也未扩大到其它仓库。

### 历史短注：保留 1 条，精确关联 Rasmussen 的 P-36A

- 原件：`lang.vromfs.bin_u/lang/shop.csv`。
- 精确字段：`charServer/entitlement/wop_steam_pack_pacific_p36_gift/desc`。
- 内容：客户端礼包短注记述 Philip Rasmussen 驾驶 P-36A 参与 1941 年 12 月 7 日珍珠港事件；属于人物座机短注，不是完整载具沿革文章。
- 精确游戏 ID：`p-36a_rasmussen`。同版 `units.csv` 的 `p-36a_rasmussen_0` 明确命名 Rasmussen 的 P-36A Hawk；同版 `char.vromfs.bin_u/config/shop.blkx` 的 `/country_usa/aviation/6/range/p-36a_rasmussen` 列出该 ID。
- 初始登记版本保留 `90ca358deb75531a03a7ace0fa0aa31ba7dec55d` / `1.101.2.67`。本地调查进一步确认该文本已见于 `b79126066bfb6840b1eb95b29f9120ae69fa773b` / `1.97.0.44`，并记录不同 shop blob 中的出现情况。
- 保留 `<English>`、`<Russian>`、`<Chinese>` 三列原文、字节数和哈希；不静默清洗中文原始 `\t` 等转义。完整短注仅存忽略目录 `p-36a_rasmussen-history-note.json`。
- 人工核对具体机型与专名飞行员，不按相似图片文件名跨改型关联；不由旧礼包文字推断现行获取方式，也不声称独立核实了真实历史事件。

[固定 shop.csv](https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/90ca358deb75531a03a7ace0fa0aa31ba7dec55d/lang.vromfs.bin_u/lang/shop.csv)、[同版单位名称](https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/90ca358deb75531a03a7ace0fa0aa31ba7dec55d/lang.vromfs.bin_u/lang/units.csv)、[同版目录](https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/90ca358deb75531a03a7ace0fa0aa31ba7dec55d/char.vromfs.bin_u/config/shop.blkx)。

### 其它线索的范围

- GUI `airinfo.nut` 确实检查 `encyclopedia/<unit.name>/desc`，但对应 `unitcontextmenu.nut` 的信息动作已转向 Wiki 链接，未因此抓取 Wiki。
- `encyclopedia.nut` 引用 `ui/slides/encyclopedia/<imageName>.jpg`；全部 1.x 树中未找到对应目录，不能把代码引用当作已保存照片。
- 百科中的 `history` 主要是战役史，另有飞行动作和游戏帮助；未把战役段落关联到某一具体改型。
- 涂装本地化中另有部队、年代、飞行员等 caption 候选。它们不是上述精确载具沿革正文，本次只记录候选统计，未自动跨车型关联或批量复制为历史介绍。
- 本仓未保存的本地化、GUI 图像或更早客户端内容仍未知。“本仓未找到正文”不等于“游戏从来没有历史介绍”。

## 可复用代码与交付文件

- `scripts/collect-datamine-history-media.mjs`：包含本地版本普查、完整路径/差异枚举、按 blob 去重的文本筛选与精确 key 比对；沿用公共 `readGitSource`，对固定 commit 原件核对 Git blob、SHA-256、bytes 与实际读取时间。
- `data/datamine-history-media.json`：精简来源登记、确证数量、采集范围、排除样本证明和限制；没有原图或整篇本地化文件，不被现有应用导入。
- `artifacts/datamine-history-1x/`：忽略目录，仅保留历史短注、版本清单、树与目录核对摘要、语言/GUI 来源摘要、远程元数据摘要和清理结果。

复现本地调查：

```sh
node scripts/collect-datamine-history-media.mjs \
  --local true --repository /vol1/1000/appdata/war-thunder-datamine/repository
```

`--finalize true --repository <仓库>` 用于本轮已完成扫描的登记/收尾，需要扫描中间件和本轮样本分类证据；收尾删除这些可再生文件后不单独重复执行。

原有远程 API/raw 单样本接口仍在独立脚本中，仅供显式维护使用；此次本地调查没有调用它们。网络访问遇 403/429 或验证页会停止该 host，禁止自动换站绕过。

## 清理与当前状态

本轮清理 **69 个文件、43,122,715 字节**：包括远程原始响应/CSV 缓存、4 张排除渲染副本及可从完整 Git 再生的完整路径/文本分析中间件。保留精简范围和 provenance 摘要、确证需交付的 P-36 短注。Git 工作树及完整旧对象不受影响；没有创建 per-commit snapshot。

已完成本次范围调查，后续没有自动扩采、外部仓库任务或待发布图片。正式资料指针、已发布 106 参数资料、账号状态及定时任务均未由本任务修改。


## 2015—2016 同期客户端记录扩查（2026-12-09）

用户补充记忆指向国服初期约2015—2016。此次查到的是海外同期官方更新记录，不能当作腾讯国服当时的构建号或已保存的完整客户端：

| 日期 | 官方记录 | 原始链接 |
| --- | --- | --- |
| 2015-04-29 | 1.70.1945 / Weapons of Victory | https://warthunder.com/en/game/changelog/current/439 |
| 2015-07-23 | 1.51.8.35 | https://warthunder.com/en/game/changelog/current/478 |
| 2015-12-03 | 1.53.8.42 | https://warthunder.com/en/game/changelog/current/515 |
| 2016-04-20 | 1.57.2.143 | https://warthunder.com/en/game/changelog/current/565 |

另找到作者维护的[旧Steam构建下载工具](https://github.com/WoodFrame-Games/wt-old-build/blob/b92fe7fbecdda8642d2d18af85852ab24a126996/README.md)，固定commit为`b92fe7fbecdda8642d2d18af85852ab24a126996`。仓库本身没有保存完整旧客户端；README列出内容depot236391与Windows启动器depot236394，提供按manifest选择历史内容的路线。仅读取README和manifests.json，未运行工具、登录Steam或下载游戏包。

README给出的2013-08-15样例manifest为`3264770838696250786`；同commit实际manifests.json内置的是`1292793806612715241`，日期为空。两者不一致，因此样例日期与下载可用性均未独立验证，不把它记录为已取得的2013客户端，更不能据此认定已找到2015/2016资源。GitHub小文件经镜像直连读取，逐文件匹配官方API给出的Git blob SHA1，保存字节数、SHA256与读取时间。

排除Internet Archive的`war-thunder_202109`：元数据虽写2012，正文却写2.7.0.229，文件清单为启动器；另`warthunder_202601`描述的是2013杂志光盘中的开放测试启动器，未证明包含完整游戏数据。未下载这些启动器或光盘。

本次腾讯旧站`wt.qq.com`及main.shtml无法取得正文；同期Wayback索引返回503，SteamDB的236391 manifests页面返回403，搜索入口出现验证或429后停止。未绕过访问限制。没有取得可验证的腾讯同期构建号、2015/2016 manifest ID、完整旧客户端、历史照片或完整说明正文。照片/说明结论仍未解决；后续需要可验证的同期安装包或manifest，再核对实际版本文件、lang文本与百科图片目录。没有更新正式资料。

必要来源证明与范围摘要保存在忽略目录`artifacts/datamine-history-2015-2016/summary.json`，未保留搜索HTML、启动器或无关仓库副本。


## Wiki/GitHub 原介绍恢复发现（2026-12-09）

用户明确允许此次历史介绍调查使用Wiki，范围仅为旧介绍/媒体，不恢复现行性能、费用等字段的Wiki补采。

已在`natgo/wt-wiki-scraper`固定commit `6855fbc65f4fa29ada33a65388ffeb2cf35a995c` 的`wikitext-transpiled`找到正文。对应页面明确标注“Archive of the in-game description”，说明保存的是1.55 Royal Armour之前的游戏内历史介绍。核对了三份独立正文（并非标题/占位符）：

- [P-26A-34](https://github.com/natgo/wt-wiki-scraper/blob/6855fbc65f4fa29ada33a65388ffeb2cf35a995c/wikitext-transpiled/aircraft/P-26A-34.md)，原Wiki载具ID `p-26a_34`，介绍段落1,985字节。
- [I-15 M-22](https://github.com/natgo/wt-wiki-scraper/blob/6855fbc65f4fa29ada33a65388ffeb2cf35a995c/wikitext-transpiled/aircraft/I-15%2520M-22.md)，原Wiki载具ID `i-15_1935`，介绍段落2,511字节。
- [Tiger H1](https://github.com/natgo/wt-wiki-scraper/blob/6855fbc65f4fa29ada33a65388ffeb2cf35a995c/wikitext-transpiled/ground/Tiger%2520H1.md)，原Wiki载具ID `germ_pzkpfw_VI_ausf_h1_tiger`，保留原大小写，介绍段落1,710字节。

仅读取这三份小文件，没有克隆2.5GB仓库。使用GitHub镜像直连，文件字节数和Git blob SHA1与官方Git tree一致，并记录SHA256、实际读取时间和段落哈希。`wikitext`目录本身的JSON样本只有title/pageid，正文实际在`wikitext-transpiled/*.md`，不能把元数据文件误认为全文。三个精确旧介绍与来源证明保存在忽略目录`artifacts/datamine-history-wiki-originals/`。

另已实际下载、按Internet Archive元数据SHA1验证并解开两份早期备份：

| 备份 | 验证结果 |
| --- | --- |
| [2014-11-30](https://archive.org/details/wiki-wikiwarthundercom) | history.xml.7z为480,708字节；987页、3,215个修订，时间范围2014-03-28至2014-11-30 |
| [2015-05-13](https://archive.org/details/wikiwarthundercom-20150513-history.xml.7z) | history.xml.7z为904,483字节；1,498页、6,669个修订，时间范围2014-03-28至2015-05-13 |

两份XML的siteinfo均指向当时的`wiki.warthunder.com`。部分老页面的简介仍是`@var:description`动态占位符：例如I-15 M-22修订1509（2014-04-18）及P-26A-34 Peashooter修订4060（2014-12-26）；不能把只有占位符的XML称为旧客户端介绍原文。2015快照中Tiger H1已有社区撰写的历史段落；它与后来标为旧游戏内介绍的存档分别记录，不互相冒充。

目前确认能够恢复Wiki保存的旧游戏内介绍英文正文。尚未比对原客户端逐字一致性、无法证明是最早一次发布的措辞，也未确认腾讯国服最初中文译文或同版历史配图。I-15页面引用了一张被缴获飞机的照片文件，原图及其与旧客户端的关系尚未核对，不计入确证历史照片。

这次正文发现补充此前“Datamine仓库未找到”的结论；两者来源不同。未修改正式载具资料、采集器调度或发布指针。解压XML、整页分析副本和压缩包核验完成后已清理，保留精确介绍段落及精简来源/修订证据。


## Wiki 图片恢复结果（2026-12-09）

本次恢复并核对两张真实历史照片：

- **I-15**：`I-15_Chaika_Captured_by_German_Army.jpg`，99,373字节。GitHub固定旧Wiki的I-15 M-22页面有明确图片引用；2023-12-16图片索引记录该文件SHA1为`18dd52f853c412b78f03233c4ece3a934f33df32`、Wiki上传时间2019-05-28。已从独立Archive图片包取回原件，SHA1完全一致，SHA256为`02af1647af26c4c3a7154e8419089eead49ab00a88410a75eb8f30d4dbe4f173`。图片只能独立确认到I-15家族，不能由所在M-22页面推断照片本身是该具体改型。
- **Me 262**：2014-11-30备份的`images/Bundesarchiv Bild 141-2497 Flugzeug Me 262A auf Flugplatz.jpg`，36,401字节，SHA256为`3d5fcac8ee2a7df6a1f4520d5ade65bfe944dc13f0b4333cc476fa452269ff21`，署名Bundesarchiv Bild 141-2497。同一备份的Me 262 A-1a修订2687（2014-09-16）明确引用了该文件，可确认当年Wiki实际使用了这张图；不据此推断国服客户端关系。

2023图片包总长14,757,888,134字节，本次只按公开HTTP Range读取4段、合计3,375,238字节，利用libarchive按目录提取确切I-15文件，没有下载整个图片包。2014图片包实际下载35,759,465字节并匹配Archive记录SHA1 `69c4f55637f5fb0ccd89a314e5bba66112724a06`；清单527项、259张图片，按已知名称未发现P-26或Tiger H1的历史配图。P-26旧Wiki样本无历史照片引用，Tiger H1样本引用的是装甲/弹药示意图，不能替代历史照片。

旧Wiki照片原图及证明保存于忽略目录`artifacts/datamine-history-wiki-images/`。已检查原图内容，并保留来源、字节数、图片哈希、索引/修订时间及Archive来源；没有截图验收或生图。原始压缩包、完整图片索引、临时HTML与一次性提取脚本分析完成后已清理，保留两张原件和精简核验证据。

**确证的是Wiki文章配图关系，尚未确证任何一张是1.55之前或2015/2016腾讯国服客户端原配图片。** Wiki上传时间不等于拍摄日期。未上传图床或加入正式载具资料；此前Datamine 1.x范围内确证历史照片为0的记录不改标，来源范围独立。

## 坦克中文与图片专项续查（2026-12-09）

按用户要求转向坦克，仍固定 `natgo/wt-wiki-scraper` commit `6855fbc65f4fa29ada33a65388ffeb2cf35a995c`。新增确认 T-34（1940）、T-34-85、KV-1（L-11）、M4A1、黑豹 D、虎 E、四号 C 七份英文正文，页面明确标为1.55之前的游戏内介绍；连同此前虎 H1 共 **8 辆坦克**。固定树的 Git blob 与实际读取文件匹配，介绍段落另记字节数和 SHA256。T-34E STZ、M4A4（中国）仅核对到普通 Wiki 历史正文，不计入这8辆。

已实际取回 **3 张坦克历史照片**，字节数、SHA1全部匹配独立2023-12-16 Wiki图片备份索引，并与固定文章的图片引用对应：

| 文章关联 | 图片 | 字节数 | SHA1 |
| --- | --- | --- | --- |
| `ussr_kv_1_l_11` | `KV-1_M1939.jpg` | 62,796 | `7a07fcdd74e120f0beae112dedf83203fa731f6a` |
| `germ_pzkpfw_iv_ausf_c` | `Pz.IV_C_(Bundesarchiv_Bild_183-J08365).jpg` | 233,175 | `90dbb0d9c124bd95fec570972d8d04ee6deb804d` |
| `cn_m4a4_sherman` | `M4A4_Sherman_crossed_Namtu_River_in_Burma_in_1945.jpg` | 236,114 | `49bded6af34172ed2372e1c302586ae99bcc66a5` |

KV-1和四号C原件SHA1也匹配Commons文件；前者标为公共领域，后者署名 `Bundesarchiv, Bild 183-J08365 / Schwahn / CC-BY-SA 3.0`。M4A4最初摄影者和授权尚未确证，不作为已核准的公开发布资源。文章、图注和分类的型号关联已登记，不冒充对实车具体构型的独立鉴定，也不把中国M4A4照片配给M4A1或特定付费改型。三张仍均未证明为旧客户端原配图。

图片采用公开HTTP Range与libarchive提取，未下载14.76GB整包。首次多目标读取在取得KV-1后出现顺序读取，主动终止并改为每个后续目标独立打开；四号C、M4A4各读取3,375,238字节即取得完整原件。首次未完成的多目标尝试不算通过；最终三个文件均有独立索引哈希核验。

本轮可验证的同期国服中文原译文仍为 **0 条**。公开GitHub候选 `HiFIi/WarThunderWiki-Translations` 是现代ThunderDex应用翻译项目，不能据此确认早期坦克正文。未取得腾讯旧站正文，没有重试受限入口。为便于用户看内容，另整理8辆现代中文摘要，明确标记不是腾讯原译文；未默默校订旧介绍的历史陈述或将其参数写入事实资料。

三张原件、中文摘要交付页及精简来源在忽略目录 `artifacts/datamine-history-tanks/README.md`、`verification-summary.json`；中文检索边界在 `artifacts/datamine-history-tank-chinese/README.md`。原始树清单、整页历史中间件、候选索引与一次性提取脚本已清理。未改变正式资料、调度或部署状态。

## 用户认可样本后的坦克扩充（2026-12-09）

用户确认上述样本符合需求，继续沿用固定Wiki存档、原件照片和现代中文摘要的标准。又核对同一完整commit的56个不同载具页面，新增 **40份** 明示pre1.55的游戏内英文介绍，累计 **48辆**；新增介绍均完成中文摘要，标明不是同期国服原译文。涵盖BT、T-26/T-28/T-35、KV、IS、SU、三号突击炮、追猎者、猎虎、虎王、黑豹、四号、M10/M18/M24、谢尔曼、潘兴、巴顿及T-34-85E。其余16个页面未核对到该种旧介绍，普通历史文章单列。

图片另外取回12个候选，逐张在独立单车型会话中核对来源类别：**11张真实摄影，1张排除**。排除的`T-28_(1936).jpg`虽文件名有年代，实际是带War Thunder标识的游戏渲染图；只保留哈希与排除证据，删除图片副本。新照片累计后，坦克历史照片总数由3张增至 **14张**。

新增照片覆盖Chi-Ha、Chi-Nu、M10、T-34E STZ、M18、M24、StuG III家族、T-34-85E、中国部队Chi-Ha Kai、Matilda II家族、中国部队T-26。7张在固定文章有图片/画廊引用；另外4张（M10、M18、M24、StuG III）以独立备份、家族或Commons/联邦档案馆来源登记，不能声称已经确认固定主页面的配图关系。Matilda III文章图片仅确认到Matilda II家族，StuG照片不硬配A/G具体改型，中国部队照片不按文件名认定具体车号。

12个候选全部核对独立索引字节数、SHA1及提取文件SHA256；56份来源Git blob与固定树匹配，40份新增旧介绍的段落哈希通过。图片包仍未整包下载，两轮Range总读取20,381,964字节。工作目录`artifacts/datamine-history-tanks-more/`内`README.md`提供新增11张图库，`descriptions.zh.md`提供累计48辆中文摘要与固定链接，`verification-summary.json`保存分类和关联边界。完整索引、树清单、合并中间件、一次性提取脚本和排除渲染图共3,401,848字节已清理。

这批扩充没有更改正式载具资料、版本、同步任务或站点部署。用户认可样本不改写原始来源性质；同期国服原译文和旧客户端配图关系仍未独立确证。


## 德、苏、美三系照片续查与预览扩充（2026-12-09）

用户要求继续查找三系早期载具图片。本轮复用已有介绍证据，读取英文2023图片索引，并找到俄文2023、BWIKI2023和中文Fandom2026的独立图片索引；俄文索引有28,677项，比此前英文索引提供更多德苏坦克历史照片线索。2015备份仍仅有历史XML；没有确证2016/2017独立媒体包。中文Fandom最早修订虽到2014年，本次未检出坦克条目，不能据此恢复国服原译文。

英文图片包14,757,888,134字节、俄文包51,109,622,524字节，均未整包下载。通过公开HTTP Range分别读取12,812,422与14,611,196字节，合计27,423,618字节，取得17个候选原件，字节数/SHA1全部匹配对应备份索引，另核对SHA256。每张在独立单车型会话中核对来源类别，最终保留14张真实历史照片，排除2张现代实车照（KV-1、KV-2）和1张游戏渲染图（四号F2与半履带车）。

新增德国5张（虎I、虎王H来源标注、早期炮塔虎王、黑豹A来源标注、猎虎生产场景）、苏联5张（IS-2、L-11来源标注T-34、T-34-85、缴获黑豹T-V、苏军M4A2）、美国4张（M4A1家族、M26、M46、犀牛切割器谢尔曼家族）。具体构型未经独立鉴定的保留家族/来源标注，不从文件名推断年份、部队或地点。M26图片虽在M46沿革文章中出现，仍按原图注明确关联M26；苏军M4A2不配给美系75毫米改型。Commons补署名遇429即停止，没有绕过或编造授权。

图库累计28张，德7、苏8、美7、其它国家6；48条现代中文摘要保持原样。公开资料在`data/vehicle-history-preview.json`与`docs/tank-history-preview/photos/`，构建按`reviewedCounts`独立核对数量及原件哈希，增加PNG原件支持；仍只输出哈希静态资源，不公开原始研究索引或源JSON。渲染顺序优先德、苏、美。来源摘要、17张单图分类、范围/哈希证明和排除项在忽略目录`artifacts/tank-history-three-nations/`。

早期客户端原配关系仍未独立确证；用户记忆不能代替文件来源核验。此次仍为历史媒体补充，不恢复现行性能、费用或挂载Wiki抓取，不改变正式资料版本与发布指针。


## 继续补齐缺图型号与原图注（2026-12-09）

本轮从同一俄文2023索引提取22个候选：保留19张真实历史照片，排除T-28三视图、现代T-28陈列照和现代M47实车照。新增德6、苏9、美4，图库累计47张（德13、苏17、美11、其它6），48条现代中文摘要不变。新增覆盖BT-5/BT-7/T-26/T-35、IS-1/IS-3、SU-85/SU-100/SU-152、黄鼠狼III、追猎者、三号J、四号H、三号突击炮A、M60、M3A1、M4A3两型及德军M47家族。

四个独立选择任务合计读取图片包范围37,473,264字节；并读取16,782,040字节的俄文历史XML zstd备份，匹配Archive元数据SHA1并记录SHA256。逐记录解码1,146,308,684字节XML、检查69,784个page记录和101,339条修订；重复页按完整page ID与最新修订合并。没有写出解码XML或构建全量Python字符串/DOM；原生zstd仍需要有界解码窗口。

所选第一批21图有21个文件/正文来源记录，其中20图有正文引用；IS-1仅找到文件记录，维持家族身份。新增德军M47来自已解析M47页面中的完整画廊文件引用。照片和车体构型、年份/地点的独立确认分开，不由文件名推断。新关联在公开史料JSON保留所属页面、修订和原文引用，不修改现行科技树身份、性能、费用与发布版本。

此次发现并修复两项来源解析问题：默认zstd窗口不足时报`Frame requires too much memory for decoding`，改为1.5GB有界窗口及3GB可用内存门控；短文件名`Т-28.jpg`不能匹配`Экипаж Т-28.jpg`等乘员/武器图，改为完整Wiki文件名匹配，排除注释和nowiki，增加4项最小回归。图库手动工具为`scripts/extract-history-photos.py`、`scripts/collect-history-photo-references.py`，不增加定时任务或新包。

原始选择、逐图分类、压缩源哈希、解码摘要和排除项在忽略目录`artifacts/tank-history-fourth-batch/`。原件保留在Git构建输入`docs/tank-history-preview/photos/`；采集完成后清理压缩XML、完整索引、重复图片和中间件。此轮仍未证明最早客户端原配关系，亦未恢复当前游戏数据的Wiki采集。


## 按缺图车型反查画廊（2026-12-09）

为避免只靠文件名漏检，本轮先从显式页面标题/解包载具代码定位35个旧Wiki条目，再查看图片/画廊引用。采集器增加可选`--pages-from`，仍流式解析同一经SHA256验证的俄文2023历史XML，不导入现行性能、费用或当前科技树事实。

通过公开Range读取29,222,392字节，取回18个指定原件，大小及SHA1全部匹配独立图片索引，另记SHA256；未下载51,109,622,524字节整包。18图均有完整文件名正文引用，其中17个原图候选在独立单车型会话核对，保留14张历史照片，排除SU-122/M3 Lee游戏渲染与M36现代陈列照；KV-2备用图只核对引用和字节，未核对图像类别，也未发布。

新增德7、苏6、美1，图库累计61张（德20、苏23、美12、其它6）+48条现代中文摘要。新增T-28工厂装配照（原图注1935年基洛夫工厂）、KV-2铁路运输、T-50/T-60/T-70、KV-220、猎豹、斐迪南牵引试验局部、二号C、四号F1/F2、黑豹D/G及美军T34重型坦克。上述图注与改型仍是来源归属，未确认同期国服客户端原配或原译。

四号F1按图注关联，不能因所属文章为F2而改为F2；斐迪南文件名与保时捷虎指挥型所属文章分别保留，局部牵引照片不证明游戏量产构型；KV-2不套用1939型中文摘要。公开史料元数据保留原文件名、原址、实际读取时间、索引SHA1、原件SHA256和所属文章修订；私有核对记录在`artifacts/tank-history-fifth-batch/`，构建只发布允许字段与哈希图片。


## 苏德美早期陆空补图与同期范围（2026-12-09）

用户明确将目标扩为2015—2016年前后苏、德、美科技树，含空军。取得2015-05-13 Wiki XML（904,483字节，SHA256 `1631694d29be2a9446f3390b32156629fc75f84675bc9dede957a3c59f477a17`）的407条三系树链接/分类证据，但美国陆军目录明确写有“and many more”，不是完整客户端名单；文章、树链接和实际实装分别记录，不公布完成率。另经官方Steam公告接口读取2014年末至2016年末的同期公告，确认1.65于2016-12-20发布，新增、替换和模型更新不混为新增。精简证据在`artifacts/vehicle-history-early/`。

首批补入34张空军照片（德9、苏13、美12），包括复用已核验的I-15及2014年Me 262原件。图库累计95张，陆军61、空军34，48条中文摘要保持原内容。新前端只增加军种组合筛选；科技树、正式资料及版本指针未变。PBY与La-5各一张人物肖像排除；P-51原图注声称D型原型机，但影像座舱有疑点，仅按P-51家族收录，不写成D-5照片。SBD-1、B-17F等跨型号引用按原图注，不能由所属文章改成SBD-3或B-17E/L。Ho 229与XP-80A明确为原型机史料。

英文独立历史XML压缩26,588,489字节，SHA256 `181bb18ada8b92f0f41f7ac21de0f8daa8b716d13d8ed32a4b54335325f37618`；逐记录解码2,131,695,179字节、检查135,560个page记录及176,588条修订，未落盘解码XML。初次默认1.5GB窗口失败，显式2.2GB窗口又被系统libzstd拒绝；最终分别设置2.2GB输出上限与2GiB原生窗口，并检查内存余量，成功解析。首次具体错误及最终证明均保留，不安装新库或无限制解码。全局索引与文件记录仍在续查，尚未声称全部早期载具或具体改型已有照片。
