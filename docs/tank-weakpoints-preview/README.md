# 坦克弱点页面

页面通过工作台 `#/weakpoints` 访问，资料沿用现有服务端账号权限校验。公开页面壳只包含界面、经过核验的图片引用与条件摘要；车型证据载荷由父页面取得后通过校验来源的消息传入，不嵌入公开静态脚本。

## 当前资料入口

| 资料 | 维护位置 |
| --- | --- |
| 精确车型、来源、测试条件、文字与标注 | `data/tank-weakpoints-samples.json` |
| 原始证据绿色区域的审核状态 | `data/tank-weakpoint-green-coverage.json` |
| 基础车型关系与来源证明 | `data/tank-weakpoint-base-proofs.json` |
| 页面重建图与正面／斜前方视图 | `data/weakpoint-site-captures.json` |
| 已核验的游戏原图与来源条件 | `data/weakpoint-game-captures.json` |
| 禁止以重建图替代原图的车型规则 | `data/weakpoint-portrait-policy.json` |

来源视频、原件哈希、时间范围及分析结论继续按现有资料库登记。采集查重、截图用途与原件生命周期遵循仓库 `AGENTS.md`；本目录不再重复维护历史采集流水与已替代的批次数量。

## 展示规则

- 原游戏截图、来源视频帧、作者示意、单点预测与网页重建图分别展示，保留各自的车型、条件与来源。
- 重建图使用固定正面射击条件；斜前方视图仅改变摄影机位置。红、绿和阈值过渡色的说明来自实际截图范围，不将其升级为游戏实测证据。
- 仅有外观的车型不补造分布数据；炮管与履带保留原材质。单点预测和局部绿色区域不代表整面可穿。
- 同站图片使用内容哈希 URL，每图不超过 2,000,000 字节。回退源必须对应相同字节；切换车型取消旧图片超时。
- 基础车型参考使用已核对关系，目标车型继续保留自己的缺图与证据状态，不复制另一改型的测试条件或完成数量。

## 构建与发布

`buildWeakpointShell(project, out)` 从完整注册表生成独立页面及 `src/generated/weakpoint-shell/` 中的共享嵌入壳。缺少注册表或覆盖不完整时构建失败。

新的截图批次先运行 `scripts/stage-weakpoint-recaptures.mjs --prepare`，再通过 `--stage` 校验并暂存全部图片。截图生成、条件复用与资源先于 HTML 的发布顺序，统一见[截图更新工作流](../protection-portrait-workflow.md)。原始游戏 PNG 和完整求解清单保持私有，线上旧哈希图片按既有规则保留。

必要检查包括：

```sh
node docs/tank-weakpoints-preview/check-base-references.mjs
node --test docs/tank-weakpoints-preview/*.test.mjs scripts/stage-weakpoint-recaptures.test.mjs
pnpm run check
pnpm run build
```

完成检查后仅发布独立 Render 预览供人工确认，正式站按原有授权流程发布。
