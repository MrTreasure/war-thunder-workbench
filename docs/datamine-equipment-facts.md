# Datamine 设备候选事实

固定 commit：`5359b9a676cdc6ac6b055a26423a4291d198210b`；游戏版本：`2.62.0.27`。所有输出为候选，无发布或指针切换。

## 集成契约（schemaVersion 1）

- 顶层：`schemaVersion`, `status: "candidate"`, `commit`, `gameVersion`, `checkedAt`, `parserVersion`, `sourceKind: "datamine"`, `sources`, `directoryProof`, `localization`, `equipment`, `coverage`, `unresolved`。
- `sources[path]`：`repository`, `commit`, `path`, `url`, `checkedAt`（本轮 Git 对象实际读取时间）, `readAt`（此次校验读取时间）, `bytes`, `sha256`, `gitBlobSha1`, `verification: "git-object-blob"`, `parserVersion`。
- `localization.weaponry` / `localization.modifications`：完整 CSV 逐 ID 索引；值为 `{names: {zh,en,ru,ja},sourcePath,row}`。空译文为 null，原文不替换为自拟翻译。
- `equipment[id]`：完整游戏文件 ID（不含 `.blkx`），字段 `id`, `names: {zh,en,ru,ja}`, `nameKeys: string[]`, `kind`, `massKg: number|null`, `sourceKind: "datamine"`, `sourcePath`, `sourceSha256`, `sources: string[]`, `parameters: Parameter[]`, `sensors: Sensor[]`, `vehicleBindings: Binding[]`。
- `Parameter`：`{id,label,value,sourcePath,jsonPath,sourceSha256,sourceKind:"datamine",sources:string[]}`；value 保留原始类型，可附 `unit`, `conditions`, `note`。
- `Sensor`：`{path,names,kind,sourceKind:"datamine",sourceSha256,sources:string[],parameters: Parameter[]}`。
- `Binding`：`{vehicleId,sourcePath,jsonPath,sensorPaths:string[],parameters:Parameter[]}`，对应同一挂载块内明确设备关联，机型参数不提升为全局吊舱参数。
- `sourceSha256` 指对应原始 JSON 字节；不生成 `htmlSha256`。`sources` 中每个路径均引用顶层来源证明。

## 语义限制

光学 tracker 即使 `type=radar` 也按 `targetSignatureType=optic` / camera 明确证据分类。`range` / `rangeMax` 仅为参考/配置距离；保留 transiver 的 RCS / PRF 等条件，不当作有效探测保证。光学转角、夜视分辨率仅通过机型内明确吊舱、相机及 nvIndex 关联保存；缺少关联保持未知。同名设备以机型内真实路径区分，覆盖表 equipmentIds 是名称候选集合，精确机型匹配使用 coverage.currentLoadouts[].vehicleMatches；不得按通用同名跨机型合并。`*_fov` 是光学配置，不能当作独立实物设备称重。

## 运行

```sh
node scripts/reconcile-datamine-equipment.mjs --repository /path/to/War-Thunder-Datamine
node scripts/reconcile-datamine-equipment.mjs --repository /path/to/War-Thunder-Datamine --check
node --test scripts/datamine-equipment-check.mjs
WT_DATAMINE_REPOSITORY=/path/to/War-Thunder-Datamine node --test scripts/datamine-equipment-check.mjs
```

通过 `--repository` 或 `WT_DATAMINE_REPOSITORY` 指定完整 Git 仓库。固定完整 commit；使用公共 helper 读取 Git 对象与设备目录 tree，`directoryProof` 单独保留目录 tree ID、条目数及实际读取时间，设备目录不再依赖 `_directory/equipment.json` API 缓存。精确路径区分大小写，不用当前工作树字节代替 pin。

读取无网络操作，不写重复原件缓存；不接受旧 snapshot/cache/fetch 参数。`--offline` 保留为兼容参数。只有 tree 证实路径不存在才记录 `SOURCE_ABSENT`；缺少 commit、损坏对象及未知错误停止。真实缺失单列 `sourceAbsent`，不冒充 HTTP 404。clone / fetch + merge 仅由主同步入口负责，本解析器不选 latest、不更新仓库。canonical 和旧 Wiki 记录仅用于覆盖/差异，不提升为解包事实。

## 检查

默认检查执行本地 Git fixture 和 CSV fixture；完整候选分类、质量、机型隔离及参数指针检查需显式提供仓库。Git fixture 覆盖历史 pin、HEAD/dirty 字节隔离、精确路径大小写、目录枚举、证明字段、真实缺失、坏 commit、损坏对象和解析错误停止。

`--check` 离线复算完整事实与稳定来源身份（repository、commit、path、URL、bytes、SHA-256、parserVersion）；读取时间和验证机制的差异单独处理，旧目录 API 证明不参与参数比较。每次读取重新核验 Git blob。下面统计是历史候选结果，当前 Git 来源专项检查结果见文末。

<!-- GENERATED COVERAGE -->

## 覆盖统计

| 字段 | 数量 |
|---|---:|
| source404s | 0 |
| sourceAbsent | 0 |
| networkGaps | 0 |
| directoryFiles | 78 |
| equipmentRecords | 49 |
| opticsConfigurations | 29 |
| parsedEquipmentFiles | 78 |
| weaponryNames | 7821 |
| modificationNames | 4314 |
| flightmodels | 132 |
| sensorFiles | 166 |
| withMass | 49 |
| withLocalizedNames | 49 |
| withSensors | 21 |
| vehicleBindings | 161 |
| currentLoadoutNames | 39 |
| matchedCurrentLoadoutNames | 39 |

## 当前设备覆盖/结构差异

匹配只接受四语名称规范化后相等；未匹配保留人工身份核对项。重量箭头左侧是历史记录，仅供差异核对，不是本版事实；右侧为本版 payload.mass。分母为旧记录机型数，分子为已在本版该机型配置中明确关联的数量。

| 旧名称 | 本版装备 ID | 机型明确关联 | 历史 → 本版质量 kg |
|---|---|---:|---|
| AN/AAS-38 optical pod | an_aas_38 | 1/1 | 158 → 158 |
| AN/AAS-38A targeting pod | an_aas_38a | 1/1 | 158 → 158 |
| AN/AAS-38B targeting pod | an_aas_38b | 2/2 | 158 → 158 |
| AN/ASQ-213 R5 HARM targeting pod | us_an_asq_213 | 4/4 | 41 → 41 |
| APK-9 targeting pod | su_apk_9 | 7/7 | 20 → 20 |
| ASELPOD targeting pod | tr_aselpod | 1/1 | 240 → 240 |
| ASW-55 targeting pod | is_asw_55_pod | 7/7 | 55 → 55 |
| ATFLIR targeting pod | an_asq_228_pod | 4/4 | 192 → 192 |
| ATLIS II targeting pod | uk_atlis2_targeting_pod | 6/6 | 120 → 120 |
| CIRCM pod | us_ah_64_ircm | 1/1 | 12 → 12 |
| CLDP targeting pod | it_cldp_targeting_pod, it_pdlct_s_pod_targeting_pod | 3/3 | 230 → 230, 120 |
| DAMOCLES targeting pod | fr_damocles_pod_targeting_pod | 5/5 | 265 → 265 |
| Data link pod | ch_kd88_datalink_pod, uk_data_lin_pod | 1/1 | 239 → 100, 239.0432 |
| Data Link pod | ch_kd88_datalink_pod, uk_data_lin_pod | 3/3 | 100 → 100, 239.0432 |
| Delta-NG targeting pod | su_delta_ng_station | 14/14 | 20 → 20 |
| J/AAQ-2 targeting pod | jp_i_aaq2_targeting_pod | 1/1 | 145 → 145 |
| K/ADC03A targeting pod | cn_k_adc03a_targeting_pod | 6/6 | 227 → 227 |
| K/PZS-01 targeting pod | cn_k_pzs_01_targeting_pod | 1/1 | 20 → 20 |
| Kopyo-25 radar pod | rls_kopio_25 | 1/1 | 90 → 90 |
| L-066 "Viuga" targeting pod | su_l_066_viuga | 2/2 | 200 → 200 |
| L-080 A' "Fantasmagoria-A" targeting pod | su_l_080_a | 1/1 | 250 → 250 |
| L-081 B "Fantasmagoria-B" targeting pod | su_l_081_b | 1/1 | 250 → 250 |
| L-081 C "Fantasmagoria-B" targeting pod | su_l_081_c | 1/1 | 250 → 250 |
| L-086 "Viuga-17" targeting pod | su_l_086_viuga_17 | 5/5 | 200 → 200 |
| LANA Flir Navigation Pod | us_lana_flir_pod | 4/4 | 322.1 → 322.051 |
| LANTIRN targeting pod | an_aaq_25_lantirn | 6/6 | 211.5 → 211.5 |
| LITENING II targeting pod | gr_litening_pod_targeting_pod | 23/23 | 208 → 208 |
| LITENING III targeting pod | gr_litening_iii_targeting_pod | 13/13 | 208 → 208 |
| Mercury targeting pod | ntps_mercury | 1/2 | 211.5 → 211.5 |
| Pave Spike targeting pod | us_pave_spike_targeting_pod | 2/2 | 209 → 209 |
| Pave Tack targeting pod | us_pave_tack_targeting_pod | 2/2 | 209 → 209 |
| Projector-1 targeting pod | su_projector_1 | 1/1 | 20 → 20 |
| Sniper targeting pod | us_sniper_atp_targeting_pod | 10/10 | 202 → 202 |
| Spike NLOS targeting pod | spike_nlos_saraph_targeting_pod, spike_nlos_targeting_pod_aw_159, spike_nlos_targeting_pod | 7/7 | 15 → 15, 15, 15 |
| T220 targeting pod | su_t_220_targeting_pod | 3/3 | 265 → 265 |
| TALIOS targeting pod | fr_talios_pod_targeting_pod | 1/1 | 265 → 265 |
| Targeting pod | us_agm_12b_station | 1/1 | 20 → 20 |
| TIALD targeting pod | uk_tiald_targeting_pod | 4/4 | 120 → 120 |
| YINGS-III targeting pod | cn_yings_3a_targeting_pod | 2/2 | 227 → 227 |

## 缺口

- no-explicit-preset-sensor-reference: 28
- no-explicit-binding-in-current-loadout-aircraft: 7
- legacy-equipment-not-present-in-current-vehicle-presets: 1

完整明细见 JSON 的 unresolved。未有传感器的设备保留原始质量、类型及挂载配置，不推断能力。

## 完整 Git 仓库实测（2026-12-09）

固定 `5359b9a676cdc6ac6b055a26423a4291d198210b` / `2.62.0.27`。完整仓库工作树干净、非 shallow；该 pin 根 tree 为 `4119ac2a9e8a28024b2f1ce47f2235f0746922a8`（58,531 个 blob，合计 4,461,906,476 字节，为该版本文件总量，不是历史仓库磁盘占用）。三份候选均已从真实本地 Git 对象完整生成，来源含 Git blob ID、字节数、SHA-256、精确路径、URL 与本轮读取时间，没有读取旧 snapshot/cache 或联网补采。

独立语义指纹比较确认：载具、挂载、设备及本地化/武器定义均未变化，共同来源字节数和 SHA-256 零差异。8 份 canonical 与 3 份展示配置哈希保持不变，没有更新 UI 或展示时间。差异仅为 Git 审计证明、载具 inputProofs 对应的新 canonical 输入，以及设备 `sourceAbsent: 0` 与目录 tree 证明。

主线基于已完成的等价性验证，用精确 PID 停止了冗余的挂载重复 `--check`。该 replay 未完成，停止前未出现断言失败，不记为通过。本轮首次完整 Git 生成、独立语义比较及生成物/来源专项门槛均通过；不宣称整轮完整 `--check` 全部通过。完整候选仍在被忽略的 `data/generated/`；精简统计和哈希见 `data/datamine-reconciliation.json`。

设备候选生成耗时 9.081 秒，379 份文件来源均带 Git 对象证明，另存设备目录 tree 证明。78 份设备配置全部解析，49 件设备与 29 份光学配置覆盖统计未变化，真实来源缺口为零。

`WT_DATAMINE_REPOSITORY=<repo> node --test scripts/datamine-equipment-check.mjs` 实测 7/7 通过、无跳过（4.825 秒）；3,737 个参数指针逐一对应 221 份真实 Git JSON 原件。同时通过光学/radar 分类、明确质量、机型隔离、CSV、历史 pin/dirty 工作树、大小写、真实缺失、坏对象及拒绝 partial/shallow 仓库的 fixture。
