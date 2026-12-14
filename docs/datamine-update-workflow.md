# Datamine 固定版本比较与候选更新

## 入口与边界

本流程读取公开仓库 `gszabi99/War-Thunder-Datamine`，无需 GitHub API key、登录态或 Cookie。当前已授权核对的提交为 `bf3b1a0a0a8b2cd3023f9db3185e0f6b86060669`，游戏版本 `2.61.0.58`。这是社区保存的客户端资料，不是官方服务接口。

比较必须明确给出基线和候选的完整 40 位提交，不能使用 `master`、`HEAD`、日期或“今天更新”代替。基线应是待审字段实际使用的来源版本。旧素材、地图、中文名、费用、BR 可能来自不同提交，不将全部旧素材强制改成候选版本。每一类来源可以分别运行比较，报告逐文件保留两个版本的 URL、路径、实际采集时间、SHA-256、字节数和解析版本。

`scripts/datamine-update.mjs` 只生成私有候选报告，不改 `data/*.json`、正式资料指针、图床或站点。它不发现全仓库变化，不遍历 Wiki，不新增定时任务，不自动调用地图／武器采集器。仅执行 `--help` 或不带参数时不读取来源、不联网。

## 比较命令

以下命令从工作台根目录运行。`--baseline` 是显式选择的历史客户端资料提交；示例使用现有 `2.61.0.9` 挂载 BR 与费用资料的提交，不代表所有现行字段都来自该提交。

```sh
node scripts/datamine-update.mjs --help

node scripts/datamine-update.mjs \
  --baseline 7897e5c17bfb66ed6582772f4bba3ab1db1de9f3 \
  --candidate bf3b1a0a0a8b2cd3023f9db3185e0f6b86060669 \
  --network --proxy http://127.0.0.1:7897 \
  --subset version --subset rank-gates \
  --path aces.vromfs.bin_u/levels/avg_american_valley.blkx \
  --path aces.vromfs.bin_u/gamedata/weapons/rocketguns/su_r_77.blkx \
  --output artifacts/private-datamine-updates/map-missile-2.61.0.9-to-2.61.0.58
```

这是初次实证核对的小范围示例，读取两个提交的版本标记、等级门槛、美国·沙漠之城 level 配置与 R-77 导弹参数四个路径，不读取大型 `wpcost` 或全仓库。需要费用时另行显式使用 `--subset costs-br`，不要因示例提交相同就把所有字段认作同一次来源更新。

2026-12-03 已实际执行该四路径比较，私有结果位于 `artifacts/private-datamine-updates/20261203-initial/report.json` 与 `report.md`：`complete: true` 仅针对所选四个路径；版本标记变化，等级门槛、美国·沙漠之城配置和 R-77 参数三份来源字节均未变化，无新增、移除或不可用项。

另一次地图投影核对比较的是本地 canonical 边界与 Datamine 配置，在 `0.001 m` 容差下为 53 份匹配、美国·沙漠之城 1 份存在有效差异。美国·沙漠之城配置在上述 `.9 → .58` 两个提交间未变化，因此本地边界差异不能归因于这次版本更新。配置核对也不代表 PNG 对齐已经验收。

只有显式 `--network` 才允许联网；`--offline` 只读取本机已验证的来源。两者必须且只能选一个。代理也可以通过 `WT_DATAMINE_PROXY` 指定。默认私有原件目录是 `artifacts/private-datamine-cache`；`--cache-dir <目录>` 可选择另一份已有的验证缓存。有效缓存按哈希复用，沿用原来的采集时间，不为刷新时间重复下载。403／429 立即终止，不换入口或重试绕过。

`--subset` 可重复，ID 在 `data/datamine-update-sources.json` 中定义：

| ID | 来源 | 复用的既有用途 |
| --- | --- | --- |
| `version` | `version` | 版本标记；缺失保持未知 |
| `costs-br` | `char.vromfs.bin_u/config/wpcost.blkx` | 客户端费用、分模式及条件 BR；与现有费用／挂载 BR 来源一致 |
| `rank-gates` | `char.vromfs.bin_u/config/rank.blkx` | 现有 `scripts/planning.py` 的等级购买门槛 |
| `units` | `lang.vromfs.bin_u/lang/units.csv` | 现有载具本地化 |
| `modifications` | `lang.vromfs.bin_u/lang/units_modifications.csv` | 现有配件本地化 |
| `weaponry` | `lang.vromfs.bin_u/lang/units_weaponry.csv` | 现有武器本地化 |
| `menu` | `lang.vromfs.bin_u/lang/menu.csv` | 现有 `mainmenu/*` 分类中文名 |

不带筛选时读取上表七个路径，不下载整个仓库。科技树结构继续以现有五类 Wiki 科技树、`data/trees.json`、车型唯一 ID 和来源审计为依据；客户端配置差异不能直接替代国家目录或确认新增车型。

`--path` 接收精确的仓库路径，可重复。只有 `--path` 时只比较这些文件；与 `--subset` 同用时是两者并集。最多 32 个文件，不支持通配符、目录递归或模糊文件名推断。先从已有来源登记确认连字符、下划线与精确改型：

```sh
node scripts/datamine-update.mjs \
  --baseline 7897e5c17bfb66ed6582772f4bba3ab1db1de9f3 \
  --candidate bf3b1a0a0a8b2cd3023f9db3185e0f6b86060669 \
  --offline \
  --path aces.vromfs.bin_u/levels/avg_vietnam_hills.blkx \
  --output artifacts/private-datamine-updates/vietnam-offline
```

离线缺少任一提交原件时报告 `unavailable`，不能把历史路径当成文件仍在的证明。原件布局为 `<cache-dir>/<commit>/<仓库路径>`，同目录的 `<仓库路径>.source.json` 保存校验来源，格式沿用共享 `datamine-source.mjs`。保留原始字节，不用重新序列化的 JSON 冒充原件。缺少原件的公开 404 只在本次联网报告中构成缺失证据；共享缓存不保存负缓存，后续纯离线重跑不会凭空重现该 404。

## 报告和完整性

输出是新建目录内的 `report.json` 与 `report.md`。路径必须位于仓库 `artifacts/` 内，目录已存在则失败，不覆盖旧报告。内容含私有来源和完整差异，不上传到应用静态资源、公开文档或 QMuse。

| 标签 | 含义 |
| --- | --- |
| `added` | 基线收到 404，候选存在且可解析 |
| `changed` | 两边原始字节哈希不同；另列语义变化 |
| `removed` | 基线存在，候选收到 404 |
| `unavailable` | 缓存缺少／损坏、解析失败、非 404 读取失败，或两边均 404 |
| `unchanged` | 两边字节哈希相同 |

JSON 按键递归比较，字段使用 JSON Pointer；数组作为整体保存，避免把数组行号冒充内容身份。CSV 按来源键和完整语言列比较，支持分号、引号转义及多行字段，重复键和不完整行视为解析失败。文本文件按完整文本比较。只有格式或对象键顺序变化时可以出现 `changed` 但语义变化为空。

每个语义变化分别记录 `before/after.present` 与 `value`，区分字段不存在、显式 `null`、`false` 和数字 `0`。不能把未知补成零。每文件默认最多保存 10,000 个语义变化；`--max-changes <1..100000>` 可调整，达到截断条件会标记 `semantic.truncated` 并将报告判为不完整。

两个提交的元信息通过固定 SHA 的 GitHub commit API 读取，记录提交时间、树 SHA、消息、来源哈希与字节数；消息内的版本号标为 `versionInMessage`，不是已验证的线上版本。选择 `version` 时同时记录原始版本标记。元信息验证缓存位于 `<cache-dir>/_commit-metadata/<commit>.json` 及其 `.source.json`；离线缺失会使报告不完整。缓存采集时间与提交时间分开保存。元信息已有文件不覆盖，缓存损坏需要先明确处理，不能默默重置来源。

退出码：`0` 为所选路径与提交元信息完整，`2` 为已生成不完整报告，`1` 为参数错误、403／429 或写入失败。`complete: true` **只表示所选路径完整**，`scope.repositoryWide` 始终为 `false`。本工具不用递归 tree 或 compare API，因此不会把递归树截断当作全量差异；未列入范围的新文件与重命名目标仍未知。若将来增加全仓库发现，必须检测 `truncated` 并分区列子树，或将有界 compare 的缺项明确记为不完整，不能直接放宽此结论。

## 地图与武器候选

以下使用两个现有采集器的实际参数，显式把输出写到独立目录，避免它们的默认 canonical 输出路径。先创建新目录；检查目录名未被使用。它们读取各自已登记的小范围目录，不通过比较工具启动全仓采集。

```sh
node --experimental-strip-types scripts/collect-datamine-maps.mjs --help
node scripts/collect-datamine-weapons.mjs --help

mkdir artifacts/private-datamine-candidate-2.61.0.58

node --experimental-strip-types scripts/collect-datamine-maps.mjs \
  --commit bf3b1a0a0a8b2cd3023f9db3185e0f6b86060669 \
  --cache-dir artifacts/private-datamine-cache \
  --proxy http://127.0.0.1:7897 \
  --output artifacts/private-datamine-candidate-2.61.0.58/map-datamine-projections.json

node scripts/collect-datamine-weapons.mjs \
  --commit bf3b1a0a0a8b2cd3023f9db3185e0f6b86060669 \
  --game-version 2.61.0.58 \
  --cache-dir artifacts/private-datamine-cache \
  --proxy http://127.0.0.1:7897 \
  --output artifacts/private-datamine-candidate-2.61.0.58/datamine-weapons.json
```

复用原件时将 `--proxy http://127.0.0.1:7897` 替换为 `--offline`，使用另一份全新输出目录。地图采集器导入 TypeScript 模块，命令显式携带 `--experimental-strip-types`。地图范围来自 `data/map-heatmaps.json`，路径为 `aces.vromfs.bin_u/levels/<mapId>.blkx`；武器精确路径、名称与本机挂载身份取自 `data/datamine-weapons.json`。

两个采集器都支持安全的 `--help`，仅显示帮助，不读取或请求来源。采集参数包括 `--commit`、`--cache-dir`、`--proxy`、`--offline`、`--output`。武器采集器从同一提交的 `version` 文件读取游戏版本并保存来源；可选的 `--game-version` 仅断言预期值，值不一致会失败，不能替来源重新标注版本。它们没有比较工具的 `--subset`、`--path` 或 `--network` 参数。

地图只核对配置投影范围及坐标关系；配置一致不等于旧热图 PNG 的游戏版本、内容和对齐已经核验。未知 PNG 世界边界与版本继续未知，不自动修改地图原图、用户标注和既有来源提交。武器参数保留精确型号、参数路径和来源条件；燃烧时间、寿命、锁定距离不能推导为有效射程，弹体质量不能用整个挂载组重量替代。读取失败或 404 不覆盖现行已核验记录，先审候选。

## 从差异到资料更新

1. 阅读官方完整更新公告，登记已实装／计划、公告日期与版本，再与本次明确的提交区间核对。旧差异不能自动归为当天更新。
2. 逐字段核对身份与口径：基础／挂载条件 BR，AB／RB／SB／TRB／TSB 分别保存；挂载增量按既有规则保留触发条件与最低可选档，不累加成统一 BR。客户端原始配件费用、默认已解锁状态和账号待研发 RP 分开；客户端费用不用于推断人民币礼包报价。
3. 不从标称厚度推算等效装甲，不推断未知距离、解锁、挂载互斥或现金价。CNY 继续来自已核实官方整包价格，以整数分存储。
4. 需要 Wiki 补证时先读 [下一次 Wiki 采集约束](wiki-collection-next-run.md)，用现有入口及已验证原件，只补明确缺口。`scripts/prepare-collected-vehicle-reference.py --collection <已验证采集目录> --staging-only` 只生成待审候选。不自动重新采集全 Wiki。
5. 审核后由整合者将批准字段写入对应 `data/*.json`，逐字段保留旧／新来源版本和实际采集时间，不内联进 JSX，不改无关既有脏文件。比较工具自身不执行此步骤。

## 校验和预览交付

独立离线校验不会访问网络，临时夹具和报告在结束时删除：

```sh
node scripts/check-datamine-update.mjs
node scripts/check-datamine-source.mjs
node --experimental-strip-types scripts/check-datamine-maps.mjs
node --experimental-strip-types scripts/check-datamine-weapons.mjs
```

武器默认检查使用正式数据和内置夹具，自身不依赖私有原件缓存。需要明确重解析保留原件并核对来源时才执行：

```sh
node --experimental-strip-types scripts/check-datamine-weapons.mjs \
  --verify-source-cache --source-cache-dir artifacts/private-datamine-cache
```

地图／武器检查器检查当前整合后的 canonical，不能把它们通过当作任意候选文件已通过。比较校验覆盖真实离线 CLI、双版本元信息、原件哈希与采集时间、零与未知值、分模式差异、CSV、缺项标签、读取限制错误、损坏缓存、语义截断与报告禁止覆盖。

整合者完成必要代码与数据检查后，按当前授权创建 Git 版本并发布独立预览；本次子任务不提交或部署。常规命令：

```sh
pnpm run typecheck
pnpm run lint
pnpm run check:data
pnpm run check:map-editor
pnpm run check:loadouts
pnpm run build
pnpm run deploy:preview
```

发布器所需的完整 `pnpm run check` 门禁按既有流程执行。立即交付 `https://render.mrtreasure.cc/war-thunder-trees/` 给老大人工验收，不主动做浏览器／截图／视觉或全量边缘检查。预览确认前不更新 QMuse、国际站、线上图床索引或后端现行数据；正式站和小程序代码上传发布另需相应授权。

## 后续目录资料正式发布

纯比较报告及地图／武器候选不需要切换科技树资料指针。以后批准的费用、BR、载具、配件、挂载或礼包报价确实进入共用目录时，必须同步网页和小黑盒实际使用的资料：

1. 先校验候选国家资料并上传既有 Git 图床，取得完整 commit 和候选 `research-catalog` 指针文件；此时不激活正式指针。
2. 在小程序仓库执行以下现有命令，将同一 commit 的 `manifest.js` 和十国 CSV JS 全套镜像到既有 `c137-assets-static`。即使只改一个国家或报价，新 commit 前缀下也必须含十国，不以本地文件或后端已更新代替公开资源发布。

```sh
cd ../war-thunder-heybox-miniapp
node scripts/sync-static-assets.mjs \
  --catalog-only --catalog-pointer <候选pointer.json> \
  --download --state <独立记录目录>
node scripts/publish-assets.mjs check --source <镜像文件目录> --state <独立记录目录>
node scripts/publish-assets.mjs publish --source <镜像文件目录> --state <独立记录目录>
```

3. 从小程序实际公开镜像 `https://assets.mrtreasure.cc/war-thunder/` 读取并核对该 commit 的索引与至少一个变更国家的字节数和 SHA-256；保留旧资源及鉴权／凭据隔离。失败则保持旧指针，不先切换再补传。
4. 镜像验证成功后才由既有授权入口切换共用 `research-catalog` 指针并读回同一完整 commit。纯资料更新无需重发网页或小程序安装包；应用代码更新按各自授权流程操作。

详情沿用小程序仓库 `docs/static-resource-hosting.md`、本项目 [目录资源](catalog-resources.md) 和 [发布说明](../deploy/README.md)。本次 `artifacts/private-datamine-cache` 中的有效原件是地图和武器离线重建、校验实际需要的输入，明确保留，不作为已完成过程垃圾清除。完成分析与入库核验后，按本地资料生命周期清理其他不再需要的原始副本、中间文件和旧打包文件；仅保留构建实际读取的证据、必要验证结果、正式数据和仍在进行的任务，不另建备份或周期采集。
