# 陆战载具射界字段

共用国家包的完整载具对象使用 **`vehicle.groundFireArcs`**，与 `wikiDetails` 分开。普通科技树位于 `trees.ground.ranks[].research/special[].members[]`；解包预览位于 `previewVehicles[].unit`。基础检索索引、车库摘要和旧离线缓存不保证有该字段；先通过现有 vehicleStore 加载对应国家完整资料，不新增逐车请求。

## 字段契约

类型见 `src/models.ts` 的 `GroundFireArcs` / `GroundFireArcWeapon`，同步到小程序 `shared/src/models.ts`。

- `schemaVersion: 1`、`sourceKind: "datamine"`、`vehicleId`、完整 `commit`、`gameVersion`、`checkedAt`。
- `status` / `baseStatus`：`available`、`not_provided`、`source_absent`。缺失保持未知，不填零。
- `source`：模型原件 `path/url/bytes/sha256/gitBlobSha1/checkedAt`；确认该模型路径缺失时为 null，并给出 `expectedSourcePath`。
- `weapons[]`：基础配置中的武器/观瞄控制项，带 `id/configIndex/trigger/triggerGroup/weaponPath/turret`、`defaultYaw/defaultPitch`、`limits`、`limitsTable`、`sourcePointer`。
- `limits.yaw` / `limits.pitch`：两个数构成的原始范围，缺失为 null；不排序、不强制扩展成整圈、不把未知当作 `[0,0]`。
- `limitsTable[]`：原件每个显式四元组转成 `{id,yaw:[a,b],pitch:[c,d]}`。原件未提供时为空数组；未知格式保留在 `unparsedLimitsTable`。
- `variants[]`：`{modificationId,sourcePointer,weapons}`，仅表示原件中的改装效果配置，不代表玩家已解锁/启用，也不自动覆盖基础配置。
- `isDummy` 标记明确引用 `gamedata/weapons/dummy_weapon.blk` 的控制项，避免把车长观瞄当成火炮。不能仅靠数组行号确定主炮；应按 `trigger/triggerGroup/weaponPath` 关联对应武器。

## 数值含义

`angleUnit: "degrees"`，`coordinateBasis: "source-node-local"`，`runtimeComposition: "not-resolved"`。数值属于源模型节点配置。炮塔/炮管父子节点、改装状态、车体姿态及引擎对基础限位与分段表的合成尚未解算；同轴机枪 `[0,0]` 不代表相对于整个车体不能转动。

基础 `limits` 和分段 `limitsTable` **分别返回**。不自行交集、插值或覆盖，避免把配置推断成完整运行时射界。

同一固定版本 `2.62.0.27` / `5359b9a676cdc6ac6b055a26423a4291d198210b` 的例子：

| 载具 | 基础水平 | 基础俯仰 | 分段表 |
|---|---|---|---|
| `ussr_t_80ud` | `[-180,180]` | `[-5,15]` | 正面 `[-150,150] → [-5,14]`；两侧后段 `[-4,16]` |
| `cn_ztz_96b` | `[-180,180]` | `[-6,13]` | 正面 `[-140,140] → [-6,14]`；两侧后段 `[-4,14]` |
| `us_m18_hellcat` | `[-180,180]` | `[-10,20]` | 正面 `[-140,140] → [-10,20]`；两侧后段 `[-5,20]` |

## 采集、保存与发布

`scripts/collect-ground-fire-arcs.mjs --repository <完整Git仓库> --commit <完整SHA> --output <候选文件>`：仅从本地固定 Git 对象批量读取，核对对象 ID、长度与 SHA-256。按现有陆战目录和有效解包预览筛选，不把内部模型自动上架。

本次正式资料覆盖 1,247 个载具 ID，均找到源模型和显式限位；795 个包含基础配置分方向表。

源记录并入现有 `vehicle-details.json` 的独立 `groundFireArcs` 属性。它属于既有八份维护输入的静态源资源，不随应用源码打包。生成国家包时拆到载具根字段，不混入/复制到 `wikiDetails`。沿用 CSV JS schema 4 的无损扩展能力，不发布 standalone JSON。

自动更新在本地 Git 快进后重新核对射界；射界变化按普通参数累计，不冒充新增/移除/移动载具事件。本次人工补发沿用全十国镜像、公共字节校验和 expected-pointer CAS。

## 已发布验证（2026-12-09）

网页与小程序共用资料 commit `6e1ecc4fe09ed018003f02c1b7cfb02d6ea51f75`，游戏版本仍为 `2.62.0.27`。十国文件均已同步小程序镜像并切换共用指针；另从公开中国、苏联、美国包核对传输与 CSV 字节数/SHA-256，确认 96B、T-80UD、M18 的根字段及分段表。

[小程序公开资料索引](https://assets.mrtreasure.cc/war-thunder/github/MrTreasure/oss-files/6e1ecc4fe09ed018003f02c1b7cfb02d6ea51f75/war-thunder/catalog/manifest.js)。小程序本地共享类型已同步；旧缓存需按索引哈希更新，不需要新增逐车查询。
