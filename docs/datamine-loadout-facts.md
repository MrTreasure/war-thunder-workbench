# 挂载候选事实 schema 1

固定 commit `5359b9a676cdc6ac6b055a26423a4291d198210b`，游戏版本 `2.62.0.27`，解析器 `datamine-loadouts-v1`。仅生成候选；不修改 canonical 详情、正式指针、账号或方案。

## 接入字段（当前实现）

```ts
interface Output {
 schemaVersion: 1;
 commit: string; gameVersion: string; checkedAt: string; parserVersion: string;
 sourceKind: 'datamine';
 candidate: true;
 weaponDefinitions: Record<string,{sourcePath:string;sourceSha256:string;raw:object}>;
 sources: Record<string, Proof>; // key = repo path
 vehicles: Record<string, Facts>;
 unresolved: Array<{vehicleId: string; kind: string; [key: string]: unknown}>;
 summary: Record<string, unknown>;
}
interface Proof {
 repository: string; commit: string; path: string; url: string;
 checkedAt: string; // actual original acquisition time, preserved on cache reuse
 readAt: string; // actual verified cache read time in this run
 bytes: number; sha256: string; parserVersion: string;
}
interface Facts {
 sourceKind: 'datamine'; source: string; sourceSha256: string | null;
 sources: string[]; // keys into Output.sources
 legacy: object | null; // migration summary only; no old parameter payloads
 status: 'parsed' | 'source-unavailable';
 hardpoints: Hardpoint[]; presets: Preset[];
 weaponFacts: Record<string, {sourcePath:string;sourceSha256:string;massFields:Rule[]}>; // raw in Output.weaponDefinitions[path]
 limits: Record<string, {value:number;unit:'kg';sourcePath:string;sourcePointer:string} | null>;
 customPresets: {sourcePath:string;sourcePointer:string;raw:object} | null;
 commonWeapons: {sourcePath:string;sourcePointer:string;raw:object} | null;
 migration: {options:object[];hardpoints:object[];presets:object[];differences:object[]};
 issues: object[];
}
interface Hardpoint {
 slotId: number | null; // explicit WeaponSlot.index, including internal common slot
 displayNumber: string | number | null; // only explicit label/number, never container offset/index/tier/order
 tier: number | null; order: number | null; side: 'left'|'right'|'center'|null;
 builtIn: boolean; // no economy custom slot and no explicit tier
 sourcePath:string; sourcePointer:string; raw:object;
 options: Array<{
  id:string; // dm1:<vehicle>:<explicit-slot-index>:<preset-name>
  name:string; sourcePath:string; sourcePointer:string;
  weapons:Array<{sourcePath:string;sourcePointer:string;blk:string|null;path:string|null;trigger:string|null;count:number|null;countBasis:string|null;raw:object}>;
  composition:Array<{key:string;count:number;countBasis:string}> | null;
  compositionSource:{sourcePath:string;sourcePointer:string} | null;
  dependencies:Rule[]; exclusions:Rule[]; raw:object;
 }>;
}
interface Rule {sourcePointer:string;key:string;value:unknown}
interface Preset {
 id:string; name:string; sourcePath:string|null; sourcePointer:string;
 referenceSourcePath?:string; slots:unknown|null;
 composition:Array<{key:string;count:number;countBasis:string}>|null;
 compositionSource:{sourcePath:string;sourcePointer:string}|null;
 raw:object|null; status:'parsed'|'source-unavailable'|'economy-only'; reference:object|null;
}
```

`sourceSha256` 为对应 `source` 原件的 SHA-256，禁止放入 `htmlSha256`。`htmlSha256` 只存在 `legacy` 历史来源。所有 path 的证明见顶层 `sources`；`sourcePointer` 是原件 JSON pointer，单值/数组差异按原件保留。预设的 `sourcePointer` 指向 flightmodel 引用，实际预设内容为该 `sourcePath` 的根节点；economy-only 则直接指向 wpcost 项。

## 计数、编号和规则

- `WeaponSlot.index` 是显式配置槽身份；`tier`、`order` 独立保存，不当作显示编号或翼侧。缺少 label/number/side 时保持 null。
- `Weapon.bullets` 是弹药数量。`composition` 仅记录 wpcost 的显式条目数量；容器数量不等于容器内弹数，机炮弹数不等于吊舱数量。
- `raw` 保留配置，依赖和互斥按显式键提取，未知执行语义仍需主集成器核验；不得从单侧、序号或图标推导对称关系。
- `weaponFacts.massFields` 仅列出原件明确质量字段；挂架/容器质量不冒充弹体质量。未读到武器原件时缺少对应 weaponFacts 项。
- `limits` 保留原字段名和来源，只输出显式数值；空值不是零。

## 旧方案身份与迁移

旧 `compatibility[].identity` 严格复现 `src/loadouts.ts` 的 `optionKey`（NFKC、空格规范化、原始 count/source/weight/image 组合，`o1:` SHA-256）。旧 `presets[].identity` 复现 `presetKey`，原 hardpoint ID 保留。

`migration.options[]` 包含 `legacyIdentity,legacyOptionId,legacyWeaponId,status,verifiedTargets,candidateTargets,requiresReview`。名称 token 相等仅为 `identifier-candidates`，不自动迁移；无证据为 `unmatched`。旧表编号与游戏槽未证实对应时 `migration.hardpoints[].verifiedSlotId=null`。这保证 Mercury 不会被改名并套用 HOD 参数。

## 运行

```sh
node scripts/reconcile-datamine-loadouts.mjs # 默认只读已验证本地缓存
node scripts/reconcile-datamine-loadouts.mjs --offline
node scripts/reconcile-datamine-loadouts.mjs --snapshot <已验证快照根目录>
node scripts/reconcile-datamine-loadouts.mjs --source-cache <显式原件导入目录>
node scripts/reconcile-datamine-loadouts.mjs --offline --check
node scripts/datamine-loadout-check.mjs
```

公共原件缓存统一 `artifacts/private-datamine-cache/<commit>/`。先验证已有文件字节数、SHA-256、commit、path、URL、时间；本机既有 wpcost envelope 只读校验后复制到公共缓存。本解析器无网络请求入口；读取历史状态时保持真实 404 与本地缺失有别。脚本不探测 master、不抓 Wiki、不写业务存储、不发布。

## 本地优先与镜像校验入口

默认离线，只读取共享缓存。`--source-cache <dir>` 仅在缺少 wpcost 时显式导入该目录的 `costs.json` envelope，公开脚本无 NAS 后端硬编码路径。解析器已移除逐文件远程采集入口；`--allow-network` 会报错。未来更新同样先由主同步器更新 snapshot，再离线消费。

`--snapshot <dir>` / `WT_DATAMINE_SNAPSHOT` 为备用本地入口：根目录直接包含仓库路径及 `metadata/` 官方完整树；可用 `--snapshot-tree-dir` 指定其它官方树位置。helper 核对 Git `blob <bytes>\0<body>` SHA-1 和 SHA-256/字节数，拒绝未经验证的镜像字节。主 agent 若已将验证结果导入共享 cache，则无需额外参数。更新检查的 archive 同步由主 agent 负责；本解析器不自行选新版。

采集尚未完成时也可以生成部分离线候选；`unresolved` 必须区分 `*-source-404`、`*-network-error`、`*-offline-missing`，不能将本地缺失称为远程 404。预设缺失同时记录 `failureKind`。`status:parsed` 仅表示该飞行模型已解析，完整覆盖须结合 `summary` 和 `unresolved` 判断。

## 去重与大小

候选 JSON 使用紧凑编码，不作为国家运行包直接发布。顶层 `weaponDefinitions[path].raw` 每个武器原件只存一次；各机 `weaponFacts[path]` 提供来源及质量字段。`legacy` 只保留旧来源/hash/status、hardpoints/limits、选项 identity/name/count/weight/stations/weaponId/optionId 和预设的 identity/id/label/基础 items，不复制旧武器参数。核对身份时以原 canonical 文件重算，不从裁剪后的摘要重建旧 identity。

完全相同的重复同名配置选项合并，额外位置保留 `additionalSourcePointers`；同槽同名但内容冲突的配置追加原始内容哈希后缀，标记 `identityConflict:true` 并登记问题。后缀不依赖数组位置。

`summary.sourceCoverage` 单独列出 complete、source404、offlineMissing、networkErrors。结构问题单独保留，不混为网络失败。

## 本地化核对

`weapons[].localization` 为可选 `{key,nameEn,nameZhCN,sourcePath,sourceRow}`，来自同 commit 的 `units_weaponry.csv`。sourceRow 是包含表头的 CSV 记录号。使用载具协调脚本已导出的纯 `parseCsv`，不引用后端。

迁移候选现在也纳入旧选项名称（仅移除显式数量前缀）与游戏英文全称完全相等的情况；`candidateTargets[].basis` 标明 `exact-game-localization-label; quantity-and-station-unverified`。名称对应不证明数量、挂架质量或挂点编号，仍需审核，verifiedTargets 不自动填充。

## 官方 tree 驱动的 snapshot 导入

快照没有逐文件 `.source.json` 时可显式传：

```sh
node scripts/reconcile-datamine-loadouts.mjs --offline --snapshot <snapshot-root> --snapshot-tree-dir <official-tree-dir>
```

树目录包含 `root.json` 和 `aces.vromfs.bin_u.json`、`char.vromfs.bin_u.json`、`lang.vromfs.bin_u.json` 等官方 API 完整树。验证 root 的固定 commit/官方 URL、子树与根目录 entry SHA、未截断状态，以及每个文件的字节数和 Git blob SHA-1；通过后补记 SHA-256、实际读取时间并导入共享缓存。原件证明增加 `gitBlobSha1,gitTreeSha1,verification:'official-git-tree-blob'`。不请求镜像、不请求 GitHub，下载及整包校验仍由主同步器承担。镜像请求须由主同步器按用户约定直连，强制 `--noproxy '*'`。

## 维护产物边界

完整 facts 固定写入被忽略的 `data/generated/datamine-loadout-facts.json`，不进入 Git、公开源码包或运行国家包。Git 仅保留生成/检查脚本、schema 文档和精简统计；集成器按需读取维护产物生成现有正式结构。旧根目录 facts 为本 agent 临时创建，已移除。`--check` 全量离线重放并比对已生成候选（只忽略实际读取时间），不写文件。

## 最终离线核对摘要（2026-12-09）

固定 `5359b9a676cdc6ac6b055a26423a4291d198210b` / `2.62.0.27`。由已验证 snapshot 补齐后，全量来源无缺口。供主 agent 合入 `data/datamine-reconciliation.json` 的小统计：

```json
{
  "loadouts": {
    "vehicles": 1592,
    "flightmodelsParsed": 1592,
    "legacyVehicles": 1446,
    "vehiclesWithConfigurableSlots": 839,
    "slots": 6323,
    "slotOptions": 36708,
    "presets": 11973,
    "presetSourcesParsed": 11973,
    "unknownDisplayNumbers": 5510,
    "unknownSides": 5510,
    "legacyOptions": 9987,
    "verifiedAutomaticMigrations": 0,
    "legacyUnmatchedOptions": 2207,
    "legacyIdentifierCandidates": 7780,
    "changedLimitFields": 39,
    "sources": 12968,
    "sourceCoverage": {
      "complete": true,
      "sourceAbsent": 0,
      "source404": 0,
      "offlineMissing": 0,
      "networkErrors": 0
    },
    "unresolved": 13,
    "unresolvedByKind": {
      "duplicate-identical-option": 13
    }
  }
}
```

13 条 unresolved 均为源配置的完全重复选项，已按内容合并并保留 additionalSourcePointers，不是采集缺失。5,510 个配置挂点没有显式展示编号及翼侧，保持 null；旧 Wiki 有 7,780 个名称相符候选、2,207 个无名称对应，未自动迁移任何用户方案。39 项载重限制字段与旧 Wiki 不同。Su-39 的 slot 6 明确为 hod/Kopyo，HOD payload.mass=265 kg；旧 Mercury identity 保留且无 HOD 迁移目标，Su-25T Mercury 独立核对。

检查：来源字节数/SHA-256、身份重算、编号/数量不推断、禁配/依赖及 Mercury/HOD 回归专项检查通过；脚本 oxlint 与 oxfmt 检查通过。完整 `--offline --check` 重放一致性检查通过。

路径规范化只处理配置文件引用的大小写、重复斜杠、`.blk` → `.blkx` 和无扩展名引用的 `.blkx` 查找；保留原始 blk 字符串，最终字节仍须由同 commit 的完整官方树核验，不作改型或武器身份猜测。

标准 ready snapshot 自动读取 root 内 `metadata/` 官方树，无需额外树目录参数；`--snapshot-tree-dir` 可覆盖树目录位置。所有来源仍优先复用已验证 cache。
