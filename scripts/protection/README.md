# 防护分析工具

## 原始资料与求解

- `export-collision.rs`：供本机 `wt-unpack` 使用的碰撞导出示例，保留节点、变换、行为标记和材质引用。
- `audit.mjs <private-directory>`：核对碰撞、载具、装甲和武器输入的哈希、索引、坐标及引用关系；名称匹配不等于已经验证原生参数继承。
- `prepare.mjs`、`prepare-all-native-targets.mjs`：生成当前载具参数。具体更新顺序与缺项处理见[防护分析说明](../../docs/protection-analysis.md)和[参数编译契约](../../docs/protection-damage-parameters.md)。
- `pnpm run check:protection`：运行求解、材质、显示、Worker 与资料检查。
- `pnpm run build:protection`：构建防护分析页面；预览使用 `WT_PROTECTION_API_PREFIX=gold-preview/protection`，原始资源由 `WT_NATIVE_RESOURCES` 或 `WT_NATIVE_CLIENT` 指定。

原始游戏包、参数访问证明和提取中间件位于被忽略的目录，不随静态页面公开。几何接触、装甲路径判定、后效与游戏原生实现的一致性分别核对。

## 当前截图流程

唯一页面截图流程为：

1. `prepare-capture-field.mjs` 按历史原始攻击条件调用当前共享求解器，生成固定正面的装甲判定与首表面缓冲。
2. `build-distribution-portraits.mjs <历史截图目录> <原始资源目录> <输出目录> [车型ID...]` 使用共享材质与着色器，在浏览器生成正面、斜前方两张图。`WT_DISTRIBUTION_WORKERS` 支持 1～3。
3. `scripts/stage-weakpoint-recaptures.mjs` 校验完整批次、独立游戏原图证明及图片哈希，再更新注册表、暂存公开图片。

细节与发布顺序统一维护在[截图更新工作流](../../docs/protection-portrait-workflow.md)。不再维护旧的绿色斑块、光栅画廊、补图环境变量或独立截图 UV 分支。

已有游戏实拍仍由 `data/weakpoint-game-captures.json` 与 `data/weakpoint-portrait-policy.json` 约束；重新生成的模型图不能覆盖它们，也不能冒称游戏实拍。当前图集注册表必须完整，构建缺少注册表时直接报错。
