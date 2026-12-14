# 前端构建与资料生产

2026-12-07：页面构建与国家资料生产分离。游戏事实仍以固定版本的 Datamine 为首选，历史字段保留原来源；本流程不触发 Wiki 抓取。

## 普通前端开发

```sh
pnpm install --frozen-lockfile
pnpm run dev
pnpm run build
```

`dev` / `build` 只执行 `prepare-frontend.mjs`，读取 `data/catalog-baseline.json` 的已发布版本，生成轻量 `src/generated/frontend-catalog.json`。不下载或编译原始载具资料，不生成、打包十国完整模块。构建仍包含 TypeScript、SEO 和产物检查。

浏览器选择国家后优先读取现有公开资料指针；指针失败时使用固定基线。国家包优先从 Cloudflare 静态镜像取得，保留既有 jsDelivr / GitHub 固定提交地址。校验传输及 CSV 字节数、SHA-256、国家和 schema 后写入 IndexedDB；缓存不可用时保留原有内存与 HTTP 缓存降级。远程 JS 仅解析固定 JSON 字面量，不执行。

首次离线且没有国家缓存时不能凭空提供资料；已有缓存仍可打开。初始渲染不加载国家包。

## 数据维护与完整检查

已核验的官方商城上架关系放在 `data/store-vehicle-offers.json`，报价仍独立保存在 `data/store-prices.json`。资料生产对常规科技树与解包候选共用礼包合并规则；官方商品标题明确预购时展示“预购礼包”，不将预购等同于游戏内已实装。图片继续使用既有官方渲染图来源与施工中回退，不使用商品宣传图。

```sh
pnpm run catalog:hydrate  # 仅恢复缺少的原始输入，不覆盖本地候选修改
pnpm run catalog:build   # 原始资料 → 十国 CSV JS → 完整数据校验
pnpm run check          # 保留原有完整检查，check:data 会按需恢复输入
pnpm run catalog:clean  # 检查完成后清理已发布、未修改的维护输入和生成物
```

8 份原始输入为 trees、research、purchases、localization、modifications、modification-presentation、modification-tiers、vehicle-details。它们继续以 JSON 为 canonical 格式，但不再纳入前端 Git / QMuse 源码包。锁定记录在 `data/catalog-build-source.json`，资源在现有 Cloudflare 静态域名的 `war-thunder/catalog-build/v1/`。资源按内容哈希命名，恢复前校验压缩资源和每个文件的字节数、SHA-256，严格限制文件名和解压大小。

恢复的 JSON、`data/generated/`、完整国家模块及资源缓存均被 Git 忽略；它们是维护输入或生成物，不能作为前端交付内容。共享码注册表、展示规则和当前代码直接引用的配置继续留在 `data/`。

## 发布新的资料版本

仅预览候选资料时，使用 `VITE_WT_RESEARCH_CATALOG_SOURCE=preview pnpm run build`，再执行 `node scripts/build-preview-catalog.mjs`，将候选指针和全十国 CSV JS 一起发布至独立 Render。该变量只切换科技树资料，不切换挂载、榜单或报价 API；构建检查继续核对候选清单、原始国家传输包的哈希和字节数。正式资料仍须走下列网页与小程序同步发布流程。

1. 从锁定资源恢复维护输入，生成并校验候选。未知字段保持未知，保留来源、读取时间及哈希。
2. 沿用图床发布、全十国小程序镜像、公开哈希核对流程，准备候选 pointer。
3. 执行 `node scripts/catalog-source.mjs export <完整源码提交>`，将候选原始输入生成固定 JS 字面量封装的压缩维护资源。输出在 `artifacts/catalog-source-upload/`。
4. 使用现有 `cloudflare-sites/scripts/assets.mjs war-thunder <输出目录>` 发布并验证该资源。失败不提交新锁、不切换现行 pointer。
5. 执行 `pnpm run catalog:pin <候选pointer文件>`，再运行 `node scripts/prepare-frontend.mjs`。只更新轻量基线、源输入锁、bootstrap 和索引；不把原始 JSON 和完整国家模块重新加入前端 Git。
6. 沿用服务端的并发检查、事务日志、指针切换与读回。普通前端构建不切换共享资料指针。

后台 Datamine 执行器对含新锁的快照先恢复维护输入，并在数据提交前发布维护资源、更新基线；旧格式快照继续使用原流程。部署执行器的新代码与切换前端正式版本是独立步骤。两小时调度、人工入口、网页与小程序资源发布顺序不变，链路无 AI。

## 验证边界

- `pnpm run build` 可在 8 份 canonical JSON 和整个 `data/generated/` 不存在时完成。
- `pnpm run check:data` / 完整 `check` 继续核对原始资料和完整国家包。
- `scripts/check-build.mjs` 阻止前端产物重新包含整国模块或独立 JSON / CSV。
- `node --test scripts/catalog-source.test.mjs` 核对损坏资源、越界文件名、逐文件哈希、候选保护和离线缓存恢复。
- 此次结构调整不表示双站或小程序已切换版本；默认只交付独立预览。

`catalog:clean` 在删除前检查全部输入哈希；任何未导出的候选修改都会阻止清理，避免误删。仅清理 catalog.json 和国家包生成目录，保留防护分析等其他功能的生成资料。旧页面使用的已发布国家 JS 哈希继续保留。
