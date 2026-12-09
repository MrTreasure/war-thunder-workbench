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
