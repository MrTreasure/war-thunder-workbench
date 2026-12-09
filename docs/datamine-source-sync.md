# 本地 Datamine snapshot 同步

公共工具：`scripts/sync-datamine-source.mjs`；安全流式提取：`scripts/datamine-safe-extract.py`。只依赖 Node.js、curl 和 Python 3 标准库，不读取私有后端实现，不包含 NAS 默认路径，不触及 UI、canonical、账号、发布服务或现有缓存。

## CLI

```sh
node scripts/sync-datamine-source.mjs \
  --commit <完整40位SHA> \
  --root <本地资料根目录> \
  --archive <已下载的tar.gz或tar.gz.part> \
  --tree-dir <官方树JSON目录>
```

- `--commit` 必填，绝不自动查询或升级 master。
- root 优先级：`--root` → `WT_DATAMINE_ROOT` → 当前目录 `artifacts/private-datamine-source`。
- `--archive` 表示只读复用；不存在立即失败，不重新下载。以 gzip 内容读取，不依赖扩展名；用户提供的包始终保留。
- `--tree-dir` 表示已有离线官方树证据，须包含 root.json 和三个子树各自的 `.json`；缺失立即失败，不补下载。
- 未给 tree-dir 时，元数据缓存于 `<root>/trees/<commit>/`，缺失才请求 GitHub 官方 API。
- 未给 archive 时，下载到 `<root>/archives/<commit>.tar.gz`，默认镜像 URL 为 `https://gh-proxy.com/https://github.com/gszabi99/War-Thunder-Datamine/archive/<commit>.tar.gz`。`--mirror` 可显式配置 HTTPS 镜像基址。成功发布本地 current 后删除工具管理的压缩包，保留其 SHA-256/bytes 证明；失败保留已有完整包供重试。用户显式 archive 不自动删除。
- `--metadata-proxy http://127.0.0.1:7897` 仅作用于官方 API；不继承系统代理。镜像请求即使传入 proxy 参数，也强制 `curl -q --proxy '' --noproxy '*'`，并删除子进程环境中的全部 proxy 变量。元数据默认也直连。
- curl 禁止非 HTTPS 跳转；无自动重试。HTTP 非 200 立即失败，403/429 不绕过；404 单列 `source-http-404`，本地/校验失败不冒充 HTTP 404。归档上限 8,589,934,592 字节，元数据上限 40,000,000 字节。

## 验证及发布

初次：计算归档 SHA-256 → 官方元数据绑定 → 重新计算三份递归清单的所有 Git tree SHA1 → 流式读取整个 gzip/tar，只提取 `aces.vromfs.bin_u`、`char.vromfs.bin_u`、`lang.vromfs.bin_u` 和 `version` → 每文件长度、Git blob SHA1 比对 → 写 SHA-256 与兼容 sidecar → 检查全集无缺失和 gzip CRC → 原子重命名 snapshot → 原子更新 current。

metadata 的 gitTreeSha1 保存 API 原 sha；root 响应的 sha 可能是请求 commit 引用，不将此值称作重算的 root 内容哈希；子树内容 SHA1 已实际重算验证。

此版本使用 GitHub `git/trees/<commit>` 返回的请求引用 `sha/url` 绑定 root.json；子树必须与 root 指向的 tree SHA 一致。复用本轮真实官方响应约定，不新增 commit API 请求。完整 root 及子树原件保留在 snapshot/metadata 下。

禁止路径穿越、绝对路径、反斜线、控制字符、符号/硬链接及特殊 tar 成员（包括不提取的范围）；禁止重复/未列出的选中文件。采用手动流式写入，不调用 tar.extract/extractall，不继承归档权限，文件 0644，目录 0755。未验证文件只存在于独立 staging；任一失败清理本轮 staging，保持旧 current。已就绪的 snapshot 不覆盖；每根目录使用 `.sync.lock` 排除并发。异常终止留下的锁须先确认 owner.json 对应进程已退出，再由操作人清理，工具不擅自抢锁。

同 commit 再次执行：复用 ready snapshot，验证 current 所记 manifest SHA-256/bytes（若 current 指向同版）、官方元数据证明及完整 manifest inventory，并复核 version、wpcost、shop、rank、unittags、units/weaponry/modifications 等关键原件和 sidecar。不会重新下载、归档哈希或整包扫描。此快速复用不重新读取全部 aces 内容，不应称为新一轮全文件验证。

## 路径和 schema

```text
<root>/current.json
<root>/snapshots/<commit>/manifest.json
<root>/snapshots/<commit>/version
<root>/snapshots/<commit>/version.source.json
<root>/snapshots/<commit>/<仓库原路径>
<root>/snapshots/<commit>/<仓库原路径>.source.json
<root>/snapshots/<commit>/metadata/{root,<三个子树>}.json
```

既有 `fetchDatamineSource(path,{commit,cacheDir,offline:true})` 的 cacheDir 可直接设为 `<root>/snapshots`。

`current.json`（本地资料就绪指针，不是线上 research-catalog 发布指针）：

```ts
{
  schemaVersion: 1,
  repository: 'gszabi99/War-Thunder-Datamine',
  commit: string,
  gameVersion: string,
  checkedAt: string,
  snapshotPath: 'snapshots/<commit>',
  manifest: { path: 'snapshots/<commit>/manifest.json', bytes: number, sha256: string }
}
```

`manifest.json`：

```ts
{
  schemaVersion: 1, state: 'ready', repository: string,
  commit: string, gameVersion: string, checkedAt: string,
  parserVersion: 'sync-datamine-source-v1',
  scope: ['aces.vromfs.bin_u','char.vromfs.bin_u','lang.vromfs.bin_u','version'],
  fileCount: number, bytes: number,
  archive: { bytes: number, sha256: string, mode: 'provided-local'|'mirror-cache', mirrorUrl: string },
  metadata: { [relativePath: string]: { bytes: number, sha256: string, gitTreeSha1: string } },
  files: { [repositoryPath: string]: { bytes: number, sha256: string, gitBlobSha1: string, checkedAt: string } }
}
```

`.source.json`：`{repository,commit,path,url,checkedAt,bytes,sha256,gitBlobSha1,sourceKind:'datamine',parserVersion}`。url 是固定完整 commit 的官方 raw URL，checkedAt 是本轮读取/验证时间，不把本地导入时间伪称首次下载时间。Git blob SHA1 计算包含 `blob <bytes>\0` 头；JSON SHA 不写 htmlSha256。

## 本轮交付

- commit：`5359b9a676cdc6ac6b055a26423a4291d198210b`；版本 `2.62.0.27`。
- 全部 26,745 文件，903,863,511 字节，逐 blob SHA1 匹配；本轮使用现有包和四份树 JSON，零网络请求。
- version blob：`252fbbeda4b436d2b0a94e29d978b5e38adf1046`。
- manifest：8,283,225 字节，SHA-256 `5809312f93b2ef361534fc3828e53b2928645cac7062566da502baf28c5f3214`。
- 同 commit 再次运行实测约 0.6 秒，进入 reused-ready 分支。
- 最小回归：`python3 scripts/check-datamine-sync.py`。覆盖 .part gzip、ready 复用时归档已删除、错误 blob、越界路径、链接、截断树、缺失离线树、manifest 篡改、工具管理归档成功后清理和 curl 代理/大小上限约束。
