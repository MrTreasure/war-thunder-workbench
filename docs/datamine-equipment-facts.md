# Datamine 设备候选事实

固定 commit：`5359b9a676cdc6ac6b055a26423a4291d198210b`；游戏版本：`2.62.0.27`。所有输出为候选，无发布或指针切换。

## 集成契约（schemaVersion 1）

- 顶层：`schemaVersion`, `status: "candidate"`, `commit`, `gameVersion`, `checkedAt`, `parserVersion`, `sourceKind: "datamine"`, `sources`, `localization`, `equipment`, `coverage`, `unresolved`。
- `sources[path]`：`repository`, `commit`, `path`, `url`, `checkedAt`（原件实际获取时间）, `readAt`（此次校验读取时间）, `bytes`, `sha256`, `parserVersion`。
- `localization.weaponry` / `localization.modifications`：完整 CSV 逐 ID 索引；值为 `{names: {zh,en,ru,ja},sourcePath,row}`。空译文为 null，原文不替换为自拟翻译。
- `equipment[id]`：完整游戏文件 ID（不含 `.blkx`），字段 `id`, `names: {zh,en,ru,ja}`, `nameKeys: string[]`, `kind`, `massKg: number|null`, `sourceKind: "datamine"`, `sourcePath`, `sourceSha256`, `sources: string[]`, `parameters: Parameter[]`, `sensors: Sensor[]`, `vehicleBindings: Binding[]`。
- `Parameter`：`{id,label,value,sourcePath,jsonPath,sourceSha256,sourceKind:"datamine",sources:string[]}`；value 保留原始类型，可附 `unit`, `conditions`, `note`。
- `Sensor`：`{path,names,kind,sourceKind:"datamine",sourceSha256,sources:string[],parameters: Parameter[]}`。
- `Binding`：`{vehicleId,sourcePath,jsonPath,sensorPaths:string[],parameters:Parameter[]}`，对应同一挂载块内明确设备关联，机型参数不提升为全局吊舱参数。
- `sourceSha256` 指对应原始 JSON 字节；不生成 `htmlSha256`。`sources` 中每个路径均引用顶层来源证明。

## 语义限制

光学 tracker 即使 `type=radar` 也按 `targetSignatureType=optic` / camera 明确证据分类。`range` / `rangeMax` 仅为参考/配置距离；保留 transiver 的 RCS / PRF 等条件，不当作有效探测保证。光学转角、夜视分辨率仅通过机型内明确吊舱、相机及 nvIndex 关联保存；缺少关联保持未知。同名设备以机型内真实路径区分，覆盖表 equipmentIds 是名称候选集合，精确机型匹配使用 coverage.currentLoadouts[].vehicleMatches；不得按通用同名跨机型合并。`*_fov` 是光学配置，不能当作独立实物设备称重。

## 运行

`node scripts/reconcile-datamine-equipment.mjs` 默认仅离线读取；由主同步入口先同步固定 commit 的解包快照并核验官方 Git 树，再调用本脚本。`--offline` 继续兼容；`--check` 离线核对输出与原件，不写文件。公共缓存位于 `artifacts/private-datamine-cache/<commit>/`。可传 `--snapshot-cache <已核验缓存根目录>` / `WT_DATAMINE_SNAPSHOT_CACHE`，优先于 `--cache-dir <目录>` / `WT_DATAMINE_CACHE_DIR` 和默认公共缓存。snapshot 入口要求相同 `<commit>/<path>` 加 `.source.json` 证明布局，必须由主同步入口先验官方 Git 树导入；没有来源 sidecar 的镜像原件不读取。若 sidecar 提供 `gitBlobSha1`，也重新核对 Git blob 哈希。缺失或损坏停止，不自行切镜像。只有独立采集工具明确传 `--fetch-missing` 才允许逐件公共读取。403/429 立即停止。当前 canonical 和旧 Wiki 记录只用于确定覆盖/差异，不提升为解包事实。

## 检查

`node scripts/reconcile-datamine-equipment.mjs --check` 离线复算对比（忽略读取时间）；`node --test scripts/datamine-equipment-check.mjs` 检查分类、质量、机型隔离、CSV、来源指针和拒绝未验证本地镜像。已通过 6 项验证，3,737 个参数指针对应 221 份来源 JSON。

<!-- GENERATED COVERAGE -->

## 覆盖统计

| 字段 | 数量 |
|---|---:|
| source404s | 0 |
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
