# 客户端毁伤参数编译契约

2026-12-03。仅使用本机已验证客户端 `aces.vromfs.bin`，未下载第三方参数包。编译源码为 `scripts/protection/compile-damage-parameters.mjs`；编译参数不代表客户端毁伤算法已完整复现。

## 共用入口

```js
import {
  compileShellDamage, compileFragmentPreview, augmentTargetDamage,
} from './scripts/protection/compile-damage-parameters.mjs';
const model = compileShellDamage(nativeBullet, nativeDamageModel, source);
const augmented = augmentTargetDamage(data, nativeUnit, nativeDamageModel, nativeDamageTypes);
```

`augmentTargetDamage` 是纯函数，不读取文件、不下载、不提取碰撞、不修改原输入。已有目标补参使用其原 `parts.material`（含材质类与节点覆盖合并结果）；无需再次提取模型。只返回补充后的目标，封装、加密、registry 与发布由调用方处理。

## 弹药字段

`damageModel` 固定形状：

```js
{
  mechanism: 'kinetic' | 'kinetic-body-only' | 'unsupported',
  energyTable: [[energyJ, damage], /* ... */] | null,
  subcaliberMassTable: [[ratio, multiplier], /* ... */] | null,
  caliber, damageCaliber, ballisticCaliber, // 米；保持源值，未取整
  mass, // 千克
  damageType, // 弹体 damage.kinetic.damageType，缺省取原件 defaultKineticDamageProps
  fragments: {
    preset,
    sections: [{angles: [innerDegrees, outerDegrees], shatter: {/* 原生全部字段 */}}],
    remainingPenetration: {
      count: [[x,y], [x,y]] | null,
      penetration: [[x,y], [x,y]] | null,
      damage: [[x,y], [x,y]] | null,
    },
    caliberThickness: [[ratio,multiplier], [ratio,multiplier]] | null,
    minShatterAngle: 15, // 度；取全局 minSecondaryShatterAngleFromArmor，缺参为 null
    sourcePaths: {remainingPenetration: {count, penetration, damage}, caliberThickness},
    parameters: {/* 完整原始 preset，包含四元曲线、质量模型等 */},
    source: {path, minShatterAngle},
  } | null,
  missing: [], source: {/* 原件哈希与路径 */}, nativeDamageVerified: false,
}
```

四元组按实际 schema `[x0,x1,y0,y1]` 转换为 `[[x0,y0],[x1,y1]]`。残余穿深曲线横轴是 mm，口径/厚度曲线横轴为无量纲比值；编译器不决定引擎使用哪个口径求比值。分区 `shatter.distance` 为米，`penetration` 为起止 mm，`damage` 为起止伤害，数量为参考条数；`size`、`aggregateDamage`、`onHitChanceMult*` 及其他字段原样保留。并不把参考条数之和当作每次实际生成数量。

`energyTable` 来自 `kineticEnergyToDamage`；`subcaliberMassTable` 来自 `subcaliberDamageMass`。没有加入固定 1.43 残速指数。未写每颗弹独立算法，也未把动能资料存在等同完整毁伤准入。球形阻力等其他弹道模型的准入仍由引擎检查。

APHE、APHEBC 或其他显式正爆炸质量动能弹为 `kinetic-body-only`，并标记 `explosive-aftereffect-not-simulated`。缺少 preset 不回退猜测 `default`。`countPortion` 与质量驱动 preset 原样保留，但未编译为固定数量，列出 `fragment-sections-fixed-count` 等缺项；调用方不能忽略缺项宣称破片完整支持。

旧 `fragmentPreview` 保持 `{preset,basis,sourcePath,sections,nativeDamageVerified:false}`，只取有整数 `shatter.count` 的原生分区，仍属于几何说明。

## 目标字段

- `baseHp: number|null`、`hpSource: string|null`：按精确 `DamageParts` 节点祖先链取最近显式 `hp`。使用现有 `propertyPaths` 对候选链消歧；未知、重复或不匹配为未知，不默认 100。
- `secondaryShatter`：使用既有 `materialForDamageType`，按原件 `defaultSecondaryShatterDamageProps.damageType` 独立解析。形状与现有 `kinetic` 相同，包括 `thickness/armorQuality/typeQuality/effectiveMax/equivalentMax/minSolidThickness/ignoreSolidDimension/armorThrough/allowRicochet/propertyKeys`。具体配置路径仍保存在 `part.material.sources`；不复用动能质量与厚度上限。
- `damageParameterMissing: string[]`：节点消歧、HP 与专用材料缺项。
- `ammoStorage: {fatalExplosion:boolean|null,source:string|null,configurationPath?:string,missing?:string[]}`：只按 `ammoStowages` 中精确部件键关联，再沿其祖先链取最近显式布尔值；保留 false。无映射、歧义或缺失均为 null，不凭“尾舱”等名称推断泄压。

效果结构：

```js
part.damageEffects = {
  hits: [{
    ...originalOnHit,
    damageType: ['generic', 'genericLongRod'] | null,
    notDamageType: ['fire'] | null,
    damage: number | null,
    // fire / expl / full_expl 如存在则为原始值；缺失不补零
    source: 'DamageEffects/part/0/onHit/0',
  }],
  kills: [/* 同一 shape；通常无 damage，此时明确为 null */],
  source: ['DamageEffects/part/0'], missing: [],
  thresholdField: 'damage', probabilityFields: ['fire','expl','full_expl'],
};
```

只匹配 `DamageEffects.part.name` 的精确成员，字符串及数组都规范化；保留同一部件所有命中记录和原顺序。`damageType/notDamageType` 是运行时包含/排除筛选，不在编译时展开或抹除；伤害类型继承由求解器读取客户端类型表处理。`damage` 是单次伤害阈值；null 表示原件未设置。编译器不执行比较，不把阈值改写为累计 HP、不将严格 `>` 变为 `>=`。

`fire/expl/full_expl` 各自保留，不相加，不重新归一化；不生成效果 ID，不声称它们已经等价于 native 编译效果序列。其他原生 `action`、`fHitCritical` 等字段完整保留，运行时若未实现需报告限制。找不到精确效果记录返回空数组；整个 `DamageEffects` 缺失则同时标记未知。这里没有动态装弹量、破口传播或持续燃烧模拟。

## 本次输入与覆盖

- 官方原件归档 SHA-256：`0ed24a1c1d0b0dd3dfb57aeb8aa4f2cf19430e9305cd6db6ccdb00e8e59d376a`。
- `config/damagemodel.blk` 解码并以 `JSON.stringify` 序列化后 SHA-256：`1f310db84166d269f278ed11e72cddb275817ad666404cd627bd969441a7f690`。该哈希不是原始 BLK 二进制哈希。
- 重生成前校验归档字节数与本机官方 manifest SHA-1；每个弹药模型记录归档、解码伤害配置哈希和武器路径/preset。
- 共 231 辆攻击载具，151 个精确弹药变体（包括同名不同武器参数/穿深来源），136 个纯动能、15 个仅动能弹体。采集失败 0。
- 151 个模型均有原生 preset、能量表与口径；142 个具备本编译契约的固定分区数量及动态曲线。另 9 个（`apcr` 2 个、`apds` 7 个）preset 使用质量/countPortion schema：保留原始参数并明确缺固定数量及相应曲线，不捏造转换。
- preset 分布：`ap` 15，`apcr` 2，`apds_fs_long` 113，`apds_fs` 14，`apds` 7。
- 3BM60 当前有 4 个参数身份，真实 preset 为 `apds_fs_long`。三个参考分区为 10/45/50，半角 0–5°、7.5–14.5°、5–50°，动态数量倍率约 0.6–1.5，最小角度 15°；不是固定生成 105 条。
- 当前 registry 实际登记 **231 个目标**。目录的 **463 个 JSON 文件**为 231 个目标参数、231 个 `.audit.json` 和 1 个 manifest，不是 463 辆注册目标。本次只补齐 231 个注册目标，audit 原样保留，目录 manifest 仅同步目标 SHA；未修改任何未注册历史目标。
- 注册目标合计 50,345 个部件，HP 与 secondaryShatter 专用材质全部有值，HP 迁移差异 0；26,362 个部件有配置效果记录，效果配置未知 0。
- 13,369 个部件关联显式弹药库配置：`fatalExplosion=true` 11,684 个、`false` 1,685 个。其余 36,976 个部件没有精确弹药库关联，保留 null，不按名称推断。
- 基准 `protection-analysis.json` 另行补齐 212 个部件及 3 个弹药；HP 差异 0，collision 未修改。补参时保留旧 parameterResource，加密重封装由主 agent 完成，本任务未运行加密或发布。
- 所有目标和基准均增加 `damageModel.damageTypes`（原生 20 类注册表）及 `stoppedDamageThreshold=1.100000023841858`；类型继承供运行时处理。`provenance.damageParameters` 保存原件、配置、unit、编译器完整哈希与 manifest 真实版本 2.61.0.33。
- 原始 SHA/来源守卫通过后写入；随后只读重复生成得到 `changedTargets=0`、`analysisChanged=false`。正式交付证据：`artifacts/releases/protection-generic-20261203/parameters.json`。

## 校验

```sh
# 常规回归不需要 CLI、私有归档或网络；不会 skip 原件缺失。
node --test scripts/protection/compile-damage-parameters.test.mjs
# 显式原件校验；归档或 CLI 缺失、任一哈希/字段不符均报错失败。
WT_UNPACK=<本机 wt-unpack 可执行文件> node scripts/protection/verify-damage-parameter-fixture.mjs --verify-source
node scripts/protection/check-data.mjs
pnpm exec oxlint scripts/protection/compile-damage-parameters.mjs scripts/protection/compile-damage-parameters.test.mjs scripts/protection/prepare-ammunition.mjs scripts/protection/prepare.mjs scripts/protection/verify-damage-parameter-fixture.mjs scripts/protection/augment-target-damage.mjs --deny-warnings
```

常规测试读取 `scripts/protection/fixtures/damage-parameters.json`（18,582 字节、35 个摘录），包含 3BM60 所需弹体字段、引用 preset/能量表、一个替代分区 schema 的必要字段、4 个伤害类型，以及精确目标的 3 个 DamageParts 空叶节点、HP 祖先、少量效果与弹药库字段。没有完整精确目标 unit 或完整 DamageModel。

每个摘录保留 `sourceId/sourcePath/targetPath/sha256/value`；`sources` 保存完整解码对象的 SHA-256 与字节数，`archive` 保存完整归档 SHA-256/SHA-1、字节数及版本。`targetPath` 仅用于重建最小测试输入，不冒充原始路径。常规测试校验摘录哈希，显式 `--verify-source` 再比对完整归档、四份完整解码来源哈希及全部 35 个原件字段。实际原件验证结果已写入上述交付证据。

7 项常规测试在 `WT_UNPACK=/does-not-exist WT_AMMO_ARCHIVE=/does-not-exist` 下全部通过，零失败、零跳过；缺参、false、zero、排除筛选及歧义案例在摘录的实际 schema 副本上变更。未抓取第三方参数包，未执行浏览器、模型全量提取或部署，没有自建磁盘临时文件。
