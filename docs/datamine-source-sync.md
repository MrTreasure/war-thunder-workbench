# 本地 Datamine 完整 Git 同步

公共入口：`scripts/sync-datamine-source.mjs`。读源及固定版本 diff：`scripts/datamine-git-source.mjs`。仅依赖已有 Node.js、Git、curl，不安装组件，不操作工作台业务分支、正式资料指针或定时任务。

## CLI

```sh
node scripts/sync-datamine-source.mjs \
  --commit <官方master完整40位SHA> \
  --root <资料根目录> \
  --mirror https://ghfast.top
```

- `--commit` 必填；必须同时等于本次官方 GitHub `commits/master` 响应和镜像 `refs/heads/master`。不自动升级传入 pin，不接受镜像滞后的旧 pin。
- root：`--root` → `WT_DATAMINE_ROOT` → 当前目录 `artifacts/private-datamine-source`。
- 默认工作树 `<root>/repository`；`--repository <路径>` 可指定一个独立非 bare 工作树。相对 CLI 路径按 cwd 解析，current 中仓库路径按 root 解析。
- `--mirror` 接受 HTTPS origin，或该 origin 下固定的 `/https://github.com/gszabi99/War-Thunder-Datamine.git`。不允许其它仓库、账号口令、查询参数或任意路径。默认 `ghfast.top`；可显式选择 `https://gh-proxy.com`，没有自动换站、重试或绕过验证。
- `--metadata-proxy http://127.0.0.1:<端口>` 只作用于 GitHub 官方 API。默认元数据也直连；请求不携带 token。HTTP 非 200 停止，不跟随重定向，403/429 不绕过。
- 已移除旧 `--archive` / `--tree-dir` tar 路径，传入即失败，不静默沿用快照。

探测可以单独导入 `probeMirror(mirror)`；只执行固定公开 URL 的 `git ls-remote`，不 clone、不 fetch 对象。探测成功只证明引用广告可读取，不代表大仓库 clone 已验证。

clone/fetch 显式传入 `--progress`，即使 stderr 被重定向也会生成 Git 原生进度；helper 实时转发 stderr，并保留最后 4,000 字符用于失败报告。stdout 保留给完成后的 JSON。需要保存进度时可用 `2> <日志路径>`，在另一终端 `tail -f <日志路径>`；进度中的回车来自 Git。

## 顺序与失败行为

1. 取得 root 与 repository 两把排他目录锁，核对已有工作树干净且 master 无本地提交/分叉。
2. 匿名读取官方 master commit 及 tree SHA，保存响应 bytes、SHA-256、URL 和实际读取时间；镜像 master 必须完全一致。
3. 首次普通 `git clone --branch master`：无 depth、filter、sparse、single-branch、共享对象或 bare 模式，完整历史保留在同一工作树。`--no-local` 使本地 fixture 同样走对象传输而非硬链接。
4. 后续从显式镜像 URL fetch 全部分支到 origin tracking refs，随后核对目标 master、官方 tree、HEAD 祖先关系、对象连通性，再次核对镜像 master 未移动。已有同 commit 只探测引用及检查本地，不执行 clone/fetch。
5. **先对本地 Datamine master 执行 `merge --ff-only refs/remotes/origin/master`，然后固定 commit 做本地 diff、读取版本与原件。** 不生成 merge commit，不合并工作台业务分支。
6. 完成验证后原子替换 `current.json`。变更清单由本地 Git 对象比较，不下载每 commit 全量 snapshot。

- dirty（含 staged、untracked、ignored 文件）、隐藏 index 标志、detached HEAD、非 master、浅仓库、partial/sparse/shared 仓库及危险本地 Git 配置均拒绝。已有本地配置采用允许列表，拒绝 URL rewrite、credentials、include、filters、hooks 等配置。
- 镜像滞后、pin 不符、对象/版本验证失败、分叉、超时或 HTTP 拒绝，均保留旧 current。fetch 后失败可能留下新的 tracking refs/对象；下次允许本地 master 落后于 tracking，仍拒绝本地领先或分叉。
- merge 后的本地读取/写 current 若失败，checkout 可能已快进；旧 current 固定的历史 commit 仍可读取。失败不执行 reset、删旧对象或改业务资料指针。
- 首次 clone 未验证成功时清理本轮创建的工作树；验证完成而 current 写入失败时保留完整仓库，供下次重试。已有仓库失败不删除。
- 锁包含 owner PID、commit、开始时间。不抢锁；异常终止后先确认 owner 已退出，再人工清理残留锁。不同 root 指向同一 repository 也互斥。

## 镜像公共访问隔离

Git 子进程删除全部 proxy 和传入 `GIT_*` 环境变量，固定 `GIT_TERMINAL_PROMPT=0`，显式 `git -c http.proxy= -c https.proxy=`；忽略 system/global Git 配置、URL rewrite 和 credential helper。子进程使用空 home，防止 libcurl 读取用户 `.netrc`；不改变调用者 home 或凭据文件。禁用 askpass、hooks、fsmonitor、自定义 attributes、重定向、自动 maintenance/gc 和非 HTTPS 协议。首次 clone 禁用自定义 template。元数据代理不会传给 Git。

`sync(options, dependencies)` 的第二参数仅供本地 fixture 注入 origin 和官方元数据；CLI 不暴露本地协议、任意 repo 或官方结果替换选项。

## current schema 2 与 reader

```ts
{
  schemaVersion: 2,
  mode: 'git',
  sourceKind: 'datamine-git',
  repository: 'gszabi99/War-Thunder-Datamine',
  repositoryPath: 'repository', // 相对 root；自定义仓库可能为 ../... 路径
  commit: string,              // 完整40位SHA
  version: string,             // 与gameVersion相同
  gameVersion: string,
  checkedAt: string,
  git: { branch: 'master', remoteUrl: string, head: string, fullHistory: true },
  comparison: null | { baseCommit: string, commit: string, changedFiles: number },
  official: { commit: string, tree: string, url: string, checkedAt: string, bytes: number, sha256: string },
  versionSource: Provenance
}
```

`comparison.baseCommit` 是同步开始时本地 master；重试/同版可能没有变化。业务 baseline 应使用自己的已发布 commit 调用固定版本 diff，不以此摘要替代业务发布状态。

```js
import { resolve } from 'node:path';
import { readGitSource, diffGitSources } from './datamine-git-source.mjs';
const repositoryPath = resolve(root, current.repositoryPath);
const { body, provenance } = await readGitSource({
  repositoryPath, commit: current.commit, path: 'version',
});
const changes = await diffGitSources({
  repositoryPath, fromCommit: publishedCommit, toCommit: current.commit,
}); // [{status:'A'|'D'|'M'|'T',path}]
```

reader 也保留 `(path, {repositoryPath, commit})` 调用形式。它先验证 commit 对象存在，通过 `ls-tree` literal exact path 获取 mode/blob ID，拒绝目录和 symlink，再执行 `git show <commit>:<path>`，使用 `git hash-object --stdin` 核对 Git blob ID，同时计算 SHA-256 和 bytes。不读 mutable checkout，不使用 snapshot 或 raw 网络回退。最大单原件 128 MiB，超限明确失败。

`Provenance`：`{repository, commit, path, url, checkedAt, bytes, sha256, gitBlobSha1, sourceKind:'datamine-git', parserVersion:'datamine-git-v2', verification:'git-object-blob'}`。checkedAt 是实际读取/校验时间；不伪称下载时间。源文件缺失仅在存在的 commit 的 exact tree 路径确实不存在时返回 `code: 'SOURCE_ABSENT'`；损坏 Git 对象、缺失 commit、不安全路径、链接等分别作为错误抛出，不冒充真实缺失。

历史 baseline 同样传完整 commit，从完整 Git 对象库读取；无需每个 commit 的磁盘副本。没有旧 `snapshotPath/manifest`，无需逐原件 sidecar；消费方按需保存 provenance JSON。

## 迁移、探测与检查

本轮只落公共 Git 实现和本地 fixture；旧适配器迁移、真实大仓库 clone 与旧资料清理由主线在资料发布完成后执行。本工具不创建旧 archive/snapshot/cache，也不提前删除旧消费者还在读取的输入。完整 clone 就绪并确认当前及历史 pin 原件可读之后，主线按本地资料生命周期清理旧压缩包、snapshots、trees/sourcecache；保留唯一完整 repository 与 current。旧 tar 检查脚本不适用于新的 CLI。

2026-12-09 实际直连 `ls-remote` 探测：`gh-proxy.com` 与 `ghfast.top` 均返回 `5359b9a676cdc6ac6b055a26423a4291d198210b`，与本轮 GitHub 官方 API master 一致，官方 tree 为 `4119ac2a9e8a28024b2f1ce47f2235f0746922a8`。`github.moeyy.xyz` 28 秒超时，未重试。没有实际 clone 公共大仓库。

```sh
node --test scripts/datamine-git-sync.test.mjs
```

fixture 仅使用本地临时 Git origin，结束后清理。覆盖完整历史首次 clone、FF 更新、同 commit 无重复对象传输、先 merge 后 diff、历史 pin 读取及 blob/bytes/SHA-256、dirty/本地提交/分叉、镜像滞后、pin/tree mismatch、远端历史改写、验证失败重试、锁、浅仓库、危险配置、路径/缺失/目录/链接与代理隔离。
