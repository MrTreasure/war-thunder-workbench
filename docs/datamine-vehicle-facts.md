# 固定版本载具事实候选

只生成补充资料，供主生成器明确合并。此脚本不写 trees/research、用户方案、资料指针或前端，不联网、不抓 Wiki、不发布。

## 运行

```sh
node scripts/reconcile-datamine-vehicles.mjs --repository /path/to/War-Thunder-Datamine
node scripts/reconcile-datamine-vehicles.mjs --self-test
node scripts/reconcile-datamine-vehicles.mjs --repository /path/to/War-Thunder-Datamine --check
```

版本严格固定 `5359b9a676cdc6ac6b055a26423a4291d198210b` / `2.62.0.27`；无 master 查询或自动升级。输入是本地 trees.json、research.json、datamine-vehicle-preview.json，以及同 commit 的 version、wpcost、shop、unittags、rank、units.csv 六份原件。

通过 `--repository <完整 Git 仓库>` 或 `WT_DATAMINE_REPOSITORY` 显式指定来源。仅由公共 `datamine-git-source.mjs` 读取固定 commit 的 Git blob，不读取可变工作树。保留路径大小写；真实路径不存在才返回 `SOURCE_ABSENT`，缺少 commit、损坏对象或未知读取错误停止。没有网络、snapshot、source-cache 或 raw 缓存回退，不读取 NAS 私有后端。仓库的 clone / fetch + merge 由主同步入口负责，解析器不选择 latest、不更新仓库。

## 输出协议（schemaVersion 1）

`data/generated/datamine-vehicle-facts.json` 为单一输出：

```ts
interface Facts {
  schemaVersion: 1;
  commit: string; // 完整 40 位
  gameVersion: '2.62.0.27';
  checkedAt: string; // 本轮生成/实际读取时间，ISO UTC
  parserVersion: 'datamine-vehicle-facts-v1';
  sourceKind: 'datamine';
  candidate: true;
  sources: Record<string, SourceProof>; // key 为仓库内原件路径
  inputProofs: Record<string, { bytes: number; sha256: string }>;
  acquisition: { mode: 'verified-local-sources'; networkRequests: 0; networkGaps: []; http404: []; missingLocalSources: [] };
  rules: Record<string, unknown>;
  vehicles: Record<string, VehicleFact>; // key 为确切游戏 ID，大小写原样
  changes: Array<{ id: string; type: string; baseline?: string; fields?: object }>;
  unresolved: Array<{ id: string; type: string; [detail: string]: unknown }>;
  coverage: object;
}
interface SourceProof {
  repository: 'gszabi99/War-Thunder-Datamine';
  commit: string;
  path: string;
  url: string; // 完整 commit raw URL
  checkedAt: string; // 本轮 Git 对象实际读取/校验时间
  readAt: string; // 本轮实际读取并校验时间
  bytes: number;
  sha256: string;
  gitBlobSha1: string;
  verification: "git-object-blob";
  parserVersion: string;
}
interface VehicleFact {
  id: string;
  country: string | null; // country_ 前缀移除，非 operatorCountry
  category: 'ground' | 'aviation' | 'helicopters' | 'ships' | 'boats' | null;
  rank: number | null; // 数字，不是罗马数字
  unitClass: string | null;
  unitMoveType: string | null;
  typeTags: string[]; // unittags 中值为 true 的原始 type_* key
  br: { ab: number|null; rb: number|null; sb: number|null; trb: number|null; tsb: number|null };
  rp: number | null;
  silverCost: number | null;
  prerequisite: {
    id: string | null;
    status: 'exact' | 'explicit-none' | 'unknown' | 'conflict';
    wpcostReqAir: string | null;
    shopReqAir: string | string[] | null;
  };
  names: { zhCN: string|null; en: string|null; ru: string|null; ja: string|null };
  nameKey: string | null;
  shopPositions: Array<{
    country: string; category: string;
    column: number; order: number; // 从 0 开始，原始 range 列及其条目顺序
    group: string | null; memberOrder: number | null;
    rank: number | null; reqAir: string | null;
    flags: Record<string, unknown>; // 此 shop 叶除 rank/reqAir 外的原始字段
  }>;
  releaseDate: string | null;
  visibility: {
    wpcost: Record<string, unknown>;
    shop: Array<Record<string, unknown>>;
    hideBrForVehicle: boolean | null;
  };
  inWpcost: boolean;
  inShop: boolean;
  inUnittags: boolean;
  sourceKind: 'datamine';
  sourceSha256: string | null; // 此 ID 的 wpcost 原件 SHA；无记录时 null
  sources: string[]; // 仓库路径引用，连接顶层 sources，不是已解析正文
}
```

与 `WikiReferenceSource` 接入时保留 `sourceKind:'datamine'`；将 paths 按顶层 sources 展开成所需证据结构。不要把 JSON 哈希放入 `htmlSha256`。`sources` 是核对过的文件集合，不表示每个文件都有该 ID；是否存在见 inWpcost/inShop/inUnittags。字段精确来源：

| 字段 | 原件字段 |
| --- | --- |
| country | wpcost.country、shop 的 country_* 键及 rank.country.c 范围内 unittags 国家标签；冲突保持 null |
| category | shop 军种键；army → ground；缺席 shop 不借用旧分类 |
| rank | wpcost.rank 与 shop 叶 rank；冲突保持 null |
| unitClass / unitMoveType | wpcost 同名原字段 |
| typeTags | unittags[id].tags.type_* |
| br.ab/rb/sb | wpcost.economicRankArcade/Historical/Simulation |
| br.trb/tsb | wpcost.economicRankTankHistorical/TankSimulation |
| rp / silverCost | wpcost.reqExp / value |
| prerequisite | wpcost.reqAir 与 shop 叶 reqAir |
| names | units.csv 精确 `<id>_shop` 行的 Chinese/English/Russian/Japanese 列 |
| releaseDate | unittags[id].releaseDate 原字符串 |
| 最近新载具天数 | rank.recentlyReleasedUnitConsideredNewDays，位于 rules |

## 合并边界

- BR 是**整数步数**，与工作台原有 br 存储口径一致，不是直接显示的 42.0；调用既有显示换算。未将 wpcost.economicRank 通用经济分组冒充分模式 BR。
- 缺失 reqExp 保持 null，包括起始载具；不因 value=0 推断 RP=0。value 仅为原始银狮基础费，不等于当前账号待支付，不从 costGold、训练费用或 gift 推断单车人民币、金鹰价或获取类别。
- `explicit-none` 仅由实际空串 reqAir 产生；未提供 reqAir 为 unknown，不从列顺序/同组成员前后推断。双方明确值不一致为 conflict；目标缺失、跨国链接、自环及环路会列入 unresolved。
- `_shop` 译名缺失不回退其他载具/改型，不根据名称相似匹配 ID，不剥离译名中的原始格式或零宽字符。
- shop 原始列与旧 Wiki special 一侧列不是同一坐标系，这类差异独立标为 `column-coordinate-system-difference`，不声称结构移动。可比的国家/分类/等级/研究列/分组差异列为 structure-difference；原始 order 和 memberOrder 仍保留供主生成器处理。
- `absent-from-pinned-wpcost/shop` 只代表确切 ID 本版缺席，`removedConfirmed:false`；可能是旧 ID、重命名或历史资料差异，不自动改名或删车。
- `new-shop-vehicle` 表示相对三个输入新增的 shop ID。`new-wpcost-only-candidate` 还可能含 killstreak、步兵武器和活动内部单位；没有 shop 分类时 category=null，不能据此直接展示为可研发载具。
- 未来 releaseDate 是客户端候选日期，不是已确认实装时间；隐藏条件保留原字段，不压缩成不可靠的单个 hidden 布尔值。
- changes 的 baseline 指 trees/research/preview 来源，数量为差异记录数，不是去重载具数；输入快照由 inputProofs 固定。全部是候选，不修改报价、分享码或保存方案。

## 本轮覆盖与检查

- 三个输入合计 3,307 个唯一 ID；3,199 个有本版确切 wpcost；108 个同时缺席 wpcost/shop，保留未知。
- 输出 3,624 个 ID；wpcost 3,516、shop 3,380。相对输入新增 shop ID 181 个，另有 wpcost-only 候选 136 个。
- shop 分类：陆军 1,266、空军 1,396、直升机 119、远洋海军 346、近岸海军 253；无 shop 分类 244。
- 66 条可比结构差异；927 个 ID 为 special 列坐标系差异；832 条已有字段差异。
- 未知：RP 190、银狮费 108、至少一种 `_shop` 译名缺失 161、前置未明确 398；缺席 unittags 108、缺席 shop 244。发现 11 个 wpcost/shop 与 unittags 国家标签冲突，country 保持 null 并保留各源原值；无等级/多位置/前置值冲突及前置环路。
- 本轮六份原件均完整验证，零网络请求，networkGaps/http404/missingLocalSources 均为空；Git commit/对象读取失败会停止，不把本地错误称作真实 404。脚本完全离线，缺失来源不会写出部分候选。
- `--check` 重新验证全部原件及三个输入哈希，重算并比较整个输出（来源比较固定 repository、commit、path、URL、bytes、SHA-256 和 parserVersion；Git blob 每次读取另行验证）；不会写输出或 canonical。相同原件和输入可语义重现，本轮实际读取时间与 Git blob 证明保留在输出中。

产物默认位于 Git 忽略的 `data/generated/`，不进入公开源码包；本轮原未跟踪的大 JSON 已搬迁到此处，未修改 canonical。

完整仓库保护由 consumer 公共模块 `scripts/datamine-facts-git.mjs` 执行：拒绝 shallow 和 partial/promisor 仓库，防止缺对象时 Git 隐式联网取件。该模块调用既有公共 Git helper，不修改同步 CLI。

## 完整 Git 仓库实测（2026-12-09）

固定 `5359b9a676cdc6ac6b055a26423a4291d198210b` / `2.62.0.27`。完整仓库工作树干净、非 shallow；该 pin 根 tree 为 `4119ac2a9e8a28024b2f1ce47f2235f0746922a8`（58,531 个 blob，合计 4,461,906,476 字节，为该版本文件总量，不是历史仓库磁盘占用）。三份候选均已从真实本地 Git 对象完整生成，来源含 Git blob ID、字节数、SHA-256、精确路径、URL 与本轮读取时间，没有读取旧 snapshot/cache 或联网补采。

独立语义指纹比较确认：载具、挂载、设备及本地化/武器定义均未变化，共同来源字节数和 SHA-256 零差异。8 份 canonical 与 3 份展示配置哈希保持不变，没有更新 UI 或展示时间。差异仅为 Git 审计证明、载具 inputProofs 对应的新 canonical 输入，以及设备 `sourceAbsent: 0` 与目录 tree 证明。

主线基于已完成的等价性验证，用精确 PID 停止了冗余的挂载重复 `--check`。该 replay 未完成，停止前未出现断言失败，不记为通过。本轮首次完整 Git 生成、独立语义比较及生成物/来源专项门槛均通过；不宣称整轮完整 `--check` 全部通过。完整候选仍在被忽略的 `data/generated/`；精简统计和哈希见 `data/datamine-reconciliation.json`。

载具候选生成耗时 1.327 秒；6 份原件全部带 Git 对象证明。载具完整 `--check` 通过（1.893 秒），3,624 个候选 ID、来源内容及全部原有缺失/冲突统计未变化。原有缺失不补零，国家冲突保持未知。
