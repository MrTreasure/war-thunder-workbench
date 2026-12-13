# 文档索引

维护日期：2026-12-08。这里列出当前有效的说明；旧方案和逐次发布回执不再作为操作指南。

## 使用与接入

[本轮产品优化与使用方式](product-improvements.md)：我的工作台、更新提示、统一操作、用途比较和大厅质量排序。

[个人研发效率与耗时预测方案](personal-research-planning.md)：基于 CLOG、官方对局和车库预测研发耗时，已记录、待实施。

| 文档                                                                                                 | 读者与用途                                                    |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| [项目介绍](../README.md)                                                                             | 功能入口、截图、来源与版权                                    |
| [使用说明](usage.zh-CN.md) · [English](usage.en.md) · [Русский](usage.ru.md) · [日本語](usage.ja.md) | 玩家操作说明                                                  |
| [移动端操作](mobile.md)                                                                              | 网页响应式行为与人工检查要点                                  |
| [战绩与个人战报](player-stats.md)                                                                    | 当前能力、数据含义、查询及导出限制                            |
| [战绩与地图回放](battle-replays.md) | 浏览器 Worker／WASM 主链路、操作流程、事件边界与缓存 |
| [模拟挂载](loadouts.md)                                                                             | 挂点编辑、武器反查、方案保存分享与来源边界                    |
| [载具对比](vehicle-comparison.md) | 完全体对比、装甲与弹药、同军种限制及资料来源 |
| [弹药原理动图](shell-animations.md) | 详情内 AVIF、弹种匹配、原件与兼容回退 |

[Gaijin 账号与个人研发资料（PC）](gaijin-pc.md)：小程序链路迁移、个人车库与研发、最近对战及后续同步验证。

## 开发与发布

[前端与资料构建分离](catalog-build-workflow.md)：轻量页面构建、固定静态资料版本、维护输入恢复及发布顺序。

[解包核对结果](datamine-reconciliation.md) · [本地镜像同步](datamine-source-sync.md) · [载具](datamine-vehicle-facts.md) · [挂载](datamine-loadout-facts.md) · [设备](datamine-equipment-facts.md)：固定版本来源、离线维护入口、覆盖范围及待核对差异。

[陆战射界字段](ground-fire-arcs.md)：国家包 `vehicle.groundFireArcs` 的结构、基础限位、分方向表、改装配置和来源证明。

| 文档                                                   | 维护范围                                                |
| ------------------------------------------------------ | ------------------------------------------------------- |
| [开发与贡献](contributing.md)                          | 本地启动、检查、数据更新与存储边界                      |
| [项目约束](../AGENTS.md)                               | 用户确认的实施与交付规则，维护 Agent 的唯一项目指令入口 |
| [视觉与组件规范](../style.md)                          | 共享组件、地图和移动端界面规则                          |
| [防护分析与损伤重建](protection-analysis.md) | 当前能力、通用求解器、参数更新与隔离预览工作流 |
| [游戏防护图绘制核对](protection-game-map-rendering.md) | 客户端配置、原生代码证据边界与表面过滤约束 |
| [防护页面截图更新](protection-portrait-workflow.md) | 共享着色器、固定条件双视图、截图复用和预览发布 |
| [入口空间与串联装甲](protection-entry-space.md) | 默认 T-80UD 跳色复现、空间重建与完整路径的区别 |
| [毁伤参数编译契约](protection-damage-parameters.md) | 原始字段、缺项、来源与弹药／目标补参 |
| [防护分析页面对比](protection-wtwiki-comparison.md) | WTWIKI 的交付格式、渐进采样与本地防护分析差异 |
| [穿甲与毁伤专项对照](protection-wtwiki-damage-comparison.md) | 精确车弹能力、破片与模块伤害、起火殉爆及回放差异 |
| [射击结果呈现审计](protection-shot-presentation-audit.md) | 本地发射准入、损伤着色、破片时序及现有测试证据 |
| [发布说明](../deploy/README.md)                        | 预览、QMuse、国际站与发布顺序                           |
| [SEO 与站点分析](deployment-seo.md)                    | 多语言静态介绍、canonical 与统计边界                    |
| [黑盒工坊子应用](../apps/war-thunder-heybox/README.md) | 独立构建、SDK、账号与原生能力边界                       |

## 资料维护

| 主题            | 文档                                                                                                                                                      |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 国家包与缓存    | [国家载具资料加载](vehicle-catalog-loading.md)、[科技树资料资源](catalog-resources.md)、[直升机](helicopters.md)                                          |
| Git 与 CDN 限制 | [GitHub／jsDelivr 限制与回退机制](git-cdn-limits.md)                                                                                                      |
| Wiki 采集       | [性能与挂载采集](wiki-collection-next-run.md)，保留手动采集与发布门控                                                                                     |
| 游戏配置更新    | [Datamine 更新工作流](datamine-update-workflow.md)、[地图坐标核验](datamine-map-projection.md)、[武器配置补充](datamine-weapons.md) |
| 地图与攻略      | [地图维护](ground-maps.md)、[压缩与等高线数据化](map-image-compression.md)、[攻略来源与提取](route-guides.md)、[采集停点](guide-collection-checkpoint.md) |
| 战绩            | [效率评分说明](player-stats-efficiency.md)、[近期记录限制](player-stats-recent-matches.md)、[勋章](player-medals.md)                                      |
| 折扣            | [日历维护](sales-calendar.md)、[价格与购物车](sale-price-history.md)                                                                                      |
| 素材            | [图片缓存](image-cache.md)、[壁纸目录](wallpaper-catalog.md)、[导出水印](export-watermark.md)                                                             |
| 人工检查        | [账号检查](account-acceptance.md)、[截图来源](screenshots/README.md)                                                                                      |
| 暂缓功能        | [贴花查询](decal-query.md)，当前入口关闭                                                                                                                  |

## 维护约定

- 对外接入文档和 Agent Prompt 只在本机私有目录维护，按需单独交付，不建立公开入口；实现说明放在对应主题文档。
- 发布地址、命令和权限以发布说明及项目约束为准。隔离预览通过不表示正式站已更新。
- 来源核对时间、文档修订时间和版本发布时间分别记录。截图保留真实来源与原拍摄时间，不随文档整理刷新日期。
- 过期方案已从当前文档树移除，必要原件经哈希校验后在本机保留。私有研究、后端实施细节和验收原件不建立公开归档，也不随前端上传。
- 文档修改检查相对链接、命令和约束一致性；应用代码变更再执行常规检查、构建与预览交付。文档整理不触发游戏采集、正式发布或自动调度。
