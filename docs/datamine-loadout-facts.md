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
 checkedAt: string; // actual Git object read/verification time
 readAt: string; // actual verified Git object read time in this run
 bytes: number; sha256: string; gitBlobSha1: string;
 verification: "git-object-blob"; parserVersion: string;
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
node scripts/reconcile-datamine-loadouts.mjs --repository /path/to/War-Thunder-Datamine
node scripts/reconcile-datamine-loadouts.mjs --repository /path/to/War-Thunder-Datamine --check
node scripts/datamine-loadout-check.mjs # 结构 fixture，无共享缓存依赖
node scripts/datamine-loadout-check.mjs --repository /path/to/War-Thunder-Datamine # 全量原件核验
node --test scripts/datamine-equipment-check.mjs # 本地 Git fixture 同时检查挂载读取器
```

也可设置 `WT_DATAMINE_REPOSITORY`。仓库必须具有固定完整 commit 的本地 Git 对象；不读取 HEAD 工作树字节，不自动选择 latest。clone、fetch + merge 由主同步入口负责。所有原件通过公共 Git helper 读取并记录 commit、精确大小写路径、来源 URL、实际读取时间、字节数、SHA-256 和 Git blob ID。

不再接受 snapshot、source-cache 或网络参数，没有旧 raw 缓存回退或重复落盘。`--offline` 仅兼容既有调用，读取始终离线。只有 Git tree 证实路径不存在才记录 `SOURCE_ABSENT`；缺少 commit、损坏对象、解析失败和未知错误立即停止，不能生成为部分候选中的网络缺口。真实源缺失仍可形成带 `*-source-absent` 的候选；不伪造 HTTP 404。

`--check` 不写候选，比较所有事实及稳定来源身份（repository、commit、path、URL、bytes、SHA-256、parserVersion）；实际时间及验证机制的迁移不构成事实变化。每次 Git 读取独立核验 blob ID，新生成审计保留完整 Git 证明。历史候选仍保留历史来源，不将旧采集时间改称 Git 读取时间。

## 去重与大小

候选 JSON 使用紧凑编码，不作为国家运行包直接发布。顶层 `weaponDefinitions[path].raw` 每个武器原件只存一次；各机 `weaponFacts[path]` 提供来源及质量字段。`legacy` 只保留旧来源/hash/status、hardpoints/limits、选项 identity/name/count/weight/stations/weaponId/optionId 和预设的 identity/id/label/基础 items，不复制旧武器参数。核对身份时以原 canonical 文件重算，不从裁剪后的摘要重建旧 identity。

完全相同的重复同名配置选项合并，额外位置保留 `additionalSourcePointers`；同槽同名但内容冲突的配置追加原始内容哈希后缀，标记 `identityConflict:true` 并登记问题。后缀不依赖数组位置。

`summary.sourceCoverage` 单独列出 complete、source404、offlineMissing、networkErrors。结构问题单独保留，不混为网络失败。

## 本地化核对

`weapons[].localization` 为可选 `{key,nameEn,nameZhCN,sourcePath,sourceRow}`，来自同 commit 的 `units_weaponry.csv`。sourceRow 是包含表头的 CSV 记录号。使用载具协调脚本已导出的纯 `parseCsv`，不引用后端。

迁移候选现在也纳入旧选项名称（仅移除显式数量前缀）与游戏英文全称完全相等的情况；`candidateTargets[].basis` 标明 `exact-game-localization-label; quantity-and-station-unverified`。名称对应不证明数量、挂架质量或挂点编号，仍需审核，verifiedTargets 不自动填充。

## 维护产物边界

完整 facts 固定写入被忽略的 `data/generated/datamine-loadout-facts.json`，不进入 Git、公开源码包或运行国家包。Git 仅保留生成/检查脚本、schema 文档和精简统计；集成器按需读取维护产物生成现有正式结构。旧根目录 facts 为本 agent 临时创建，已移除。`--check` 全量离线重放并比对已生成候选（稳定来源字段和完整事实比较），不写文件。

## 最终离线核对摘要（2026-12-09）

固定 `5359b9a676cdc6ac6b055a26423a4291d198210b` / `2.62.0.27`。历史候选由已验证 snapshot 补齐后，全量来源无缺口；此段是此前结果；当前 Git 实测见文末。供主 agent 合入 `data/datamine-reconciliation.json` 的小统计：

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

历史 snapshot 核对记录（非本轮 Git 验证）：来源字节数/SHA-256、身份重算、编号/数量不推断、禁配/依赖及 Mercury/HOD 回归专项检查、脚本 oxlint/oxfmt 与当时的完整 `--offline --check` 通过。本轮 Git 验证范围及重复 replay 中止情况见文末。

路径规范化只处理配置文件引用的大小写、重复斜杠、`.blk` → `.blkx` 和无扩展名引用的 `.blkx` 查找；保留原始 blk 字符串，最终字节仍须由同 commit 的完整官方树核验，不作改型或武器身份猜测。

当前读取入口仅为完整 Git 仓库，旧 snapshot / cache 不再作为解析输入。

完整仓库保护由 consumer 公共模块 `scripts/datamine-facts-git.mjs` 执行：拒绝 shallow 和 partial/promisor 仓库，防止缺对象时 Git 隐式联网取件。该模块调用既有公共 Git helper，不修改同步 CLI。

## 完整 Git 仓库实测（2026-12-09）

固定 `5359b9a676cdc6ac6b055a26423a4291d198210b` / `2.62.0.27`。完整仓库工作树干净、非 shallow；该 pin 根 tree 为 `4119ac2a9e8a28024b2f1ce47f2235f0746922a8`（58,531 个 blob，合计 4,461,906,476 字节，为该版本文件总量，不是历史仓库磁盘占用）。三份候选均已从真实本地 Git 对象完整生成，来源含 Git blob ID、字节数、SHA-256、精确路径、URL 与本轮读取时间，没有读取旧 snapshot/cache 或联网补采。

独立语义指纹比较确认：载具、挂载、设备及本地化/武器定义均未变化，共同来源字节数和 SHA-256 零差异。8 份 canonical 与 3 份展示配置哈希保持不变，没有更新 UI 或展示时间。差异仅为 Git 审计证明、载具 inputProofs 对应的新 canonical 输入，以及设备 `sourceAbsent: 0` 与目录 tree 证明。

主线基于已完成的等价性验证，用精确 PID 停止了冗余的挂载重复 `--check`。该 replay 未完成，停止前未出现断言失败，不记为通过。本轮首次完整 Git 生成、独立语义比较及生成物/来源专项门槛均通过；不宣称整轮完整 `--check` 全部通过。完整候选仍在被忽略的 `data/generated/`；精简统计和哈希见 `data/datamine-reconciliation.json`。

挂载候选生成耗时 465.309 秒：1,592 架模型、9,078 份独立预设文件、2,295 个显式武器引用；共 12,968 份来源、6,323 个配置槽、36,708 个选项、11,973 个逐机预设，来源缺口为零。

`node scripts/datamine-loadout-check.mjs --artifact-only` 通过（9.074 秒）：核对全部 12,968 份 Git 证明、来源引用/武器定义关联、1,592 架与 36,708 个选项、旧身份重算、禁配/依赖、Mercury/HOD 隔离及汇总一致性。该模式明确不重读原件字节，须结合本次真实完整生成与独立语义比较使用；不冒充第二次全量重放。

原有 13 条重复配置和 5,510 个未知编号/翼侧保持原状；名称候选仍不自动迁移用户方案。
