# Gaijin 账号与个人研发资料（PC）

维护日期：2026-12-08。

## 来源与入口

本次按独立小程序仓库 `war-thunder-heybox-miniapp` 的现行 Gaijin 链路迁移，
基于提交 `3268658`，同时核对当时工作区的账号、最近对战及结算明细更新。
私有核对记录只保留源文件哈希，不包含用户资料或登录凭据。

- 右上角账号菜单 → 账号关联 → Gaijin：登录、二次验证、同步车库与研发、断开连接。
- 战绩查询页 → 搜索玩家旁的「最近对战」，独立地址 `#/stats/battles`。
- 科技树和研发计划：已购标记、剩余研发点、研发完成但待购买的银狮价格。
- 对战页：轮次胜负与收益、每小时研发估算、单局结算、载具和配件研发投入、加成卡。

继续使用现有工作台登录和后端功能开放策略。Gaijin 登录是可选关联，普通 UID
车库和原战绩／录像入口继续可用。

## 实现关系

| 内容 | 入口 |
| --- | --- |
| 功能开放策略、账号作用域 | `GaijinFeatureSwitches.tsx`、`feature-access.ts` |
| 登录与二次验证表单 | `GaijinLogin.tsx`、`gaijin-login-input.ts` |
| 连接状态、研发缓存与并发隔离 | `GaijinContext.tsx`、`gaijin-profile-cache.ts` |
| 读取等待与取消 | `gaijin-request.ts` |
| 精确拥有与普通车库优先级 | `owned-vehicle-source.ts`、`AccountWorkspace.tsx` |
| 当前个人研发展示与计算 | `vehicle-research-display.ts`、`VehicleTile.tsx`、`VehicleCalculator.tsx`、`planner.ts` |
| 对局校验、按轮次累计、缓存 | `recent-battles-model.ts`、`recent-battles-cache.ts` |
| 结算、事件、加成卡 | `battle-details-model.ts`、`battle-settlement.ts`、`battle-boosters.ts` |

纯模型优先与小程序保持相同规则；PC 保留自己的共享账号头部、Modal、VehicleTile、
路由和资料仓库。对局页只加载实际涉及的国家资料，不在页面初始化时加载十国资料。
未载入或资料库尚未收录的载具／配件保持未知，不用内部 ID 代替中文名称。

## 必须保留的语义

- 登录和验证码失败不自动重试。密码、验证码不写入本地存储、日志或静态资源。
- 研发缓存按工作台用户隔离，并验证当前已连接 Gaijin UID；对局内存缓存还包含登录身份版本。
  换号和退出后旧响应不可显示；断开连接立即撤销当前研发状态，延迟响应不能恢复它。
- 先恢复本人研发显示缓存，再读取服务端缓存；按服务端下发的到期时间决定是否更新。
  读取失败保留已确认的内容，缓存恢复不意味着官方查询成功。
- 最近对战不触发额外研发查询，不轮询对局接口。状态确认已连接后即可读取对局，
  无须等待研发读取完成。状态未知显示加载，状态读取失败显示错误与重试。
- Gaijin 精确已购列表优先；研发资料尚未就绪时，只能回退到相同 UID 的普通车库。
  断开 Gaijin 后回到普通车库来源。
- 已研发完成与已购买分别展示。前者不自动计入已购数或解锁等级，不填造未知价格。
- 自动研发投入仅用于当前计算，不覆盖手填草稿、已保存计划、购物车快照及原存储键。
- 战斗收益使用该局投入快照，不混入当前研发进度条或待研发数量。

## 游戏界面核对（2026-12-08）

按用户 2026-12-08 确认，已研发未购买卡片使用与已拥有相同的底色、边框和顶边，
只不显示已拥有黑桃；联队沿用其已拥有绿色配色。颜色读取自固定游戏版本的 owned
调色板，这项展示规则由用户指定，不将已研发记为已购买。来源和校验证据记在
`data/vehicle-card-theme.json` 的 `researchStateProvenance`。

战斗记录沿用游戏原始日志模板的图标、消息和时间横排、选中条目向下展开、
项目／次数／银狮／研发点四列结算。PC 是 Web 适配，单局详情支持再次点击收起，窄屏使用现有 Modal 展示结算；
保留轮次累计，默认展开最新轮次。桌面展开区直接显示明细，复用日志行的标题与单局收益；
研发投入仅在具体载具／配件下展示，去除小节合计和战斗事件入口。该实现不代表游戏客户端逐像素复刻。

核对来源固定为社区客户端资料的完整提交 `ea96f3af75afe1d858f80ac13f212db218bc69ca`：

| 路径 | 字节数 | SHA-256 | 实际读取时间（UTC） |
| --- | --- | --- | --- |
| [gui.vromfs.bin_u/gui/userlog/userlogrow.tpl](https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/ea96f3af75afe1d858f80ac13f212db218bc69ca/gui.vromfs.bin_u/gui/userlog/userlogrow.tpl) | 2839 | `d0fb1e8fbd3a8e6367964929b0cd748540b5f75b88830145a5bd4e2b47328ed1` | 2026-12-08T01:57:25.822930+00:00 |
| [gui.vromfs.bin_u/gui/userlog/userlogbattlerewardstable.tpl](https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/ea96f3af75afe1d858f80ac13f212db218bc69ca/gui.vromfs.bin_u/gui/userlog/userlogbattlerewardstable.tpl) | 1406 | `1cfd49b161bdf94fc8d9727d5ae50c57550a38578bb208c62043b12785bb4c06` | 2026-12-08T01:57:25.954562+00:00 |

### 礼包折叠组（2026-12-08）

报价位于卡片外侧；组首报价与展开按钮分别占位，末尾报价保留完整底部空间。
`TreeCanvas.tsx` 的 `treeFolderGeometry` 同时提供行高计算和 CSS 参数，防止展开后
报价被动画裁剪或与下一行重叠。该参数与小程序已修正的折叠组布局保持一致。
礼包组展开栏及组内连接背景复用 `vehicle-card-theme.json` 的礼包色，已购组头跟随
已购礼包色；文件夹顶部折角继承实际卡片背景与顶边色。

`pnpm run check:tree-layout` 检查两、三、六辆折叠组展开／收起的报价边界、后续行和
画布范围；继续保留已有折叠动画与关闭时的 inert 状态。

### 战绩入口与布局（2026-12-08）

个人最近对战入口位于战绩查询的搜索玩家按钮旁，按既有 Gaijin 开放策略显示，
账号菜单不重复放入口。玩家详情的公开录像页显示名为「对战回放」，路由 `view=recent`
保持兼容。桌面轮次列表采用日期、场次／胜负、银狮、研发点、研发效率的对齐列；
列表高度跟随内容，沿用共享页面滚动。跨日轮次显示结束日期。

单局详情再次点击可收起，显式关闭后不回退自动打开首局；切换账号继续按作用域隔离。

## 后续同步与验证

先对比小程序上述模型和账号上下文的新改动，再迁移 PC 适配层；勿直接搬入 SDK、
小程序 DetailPage 或另一套账号登录状态。保留 PC 既有权限、数据加载和部署边界。
不因本次账号迁移增加普通车库的付费自动同步任务。

执行 `pnpm run check:gaijin`，再执行既有 `pnpm run check` 和 `pnpm run build`。
Gaijin 回归覆盖读取与登录重试边界、服务端缓存到期、账号切换／断开后的延迟响应、
精确拥有、研发与购买区别、逐车扣除研发投入、未知收益和开放策略。
这些是本地合成数据的代码检查，不能代替真实账号二次验证、官方访问限制、
线上权限和真实收益数据的人工确认。

发布沿用[发布说明](../deploy/README.md)：先交付独立预览；正式 QMuse 和国际站需按现行流程授权。
