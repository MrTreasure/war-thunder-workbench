# 防护分析预览

独立预览路径：`/war-thunder-trees/protection-analysis/`。该页面独立加载模型与分析资料，不加载国家载具包，不修改账号或方案数据。

当前目标为豹 2A4 的原始导出构型，包含推土铲，炮塔朝前。支持旋转、缩放、点击取点、键盘 Enter 分析画面中心，以及 DM13、DM23 和 10～2000 米距离选择。DM12 保留为禁用选项。

结果来自本地游戏碰撞网格、材质与弹药配置，以及重建的数值计算分支。距离穿深、默认弹道、斜角查表、薄板／实体阻力、剩余穿深反查具有隔离原生指令数值对照；这不等于整套客户端命中验证。

每次分析使用未受损目标。逐层路径以不发生跳弹为条件，跳弹概率另列；路径穿透不表示乘员死亡、组件损毁或车辆被击毁。重叠装甲组合尚未完成还原时返回待核对，不将其简单累加。碰撞 SOLID 标志用于实体路径，仍需结合真实客户端命中样本继续验证整条调用链。

## 数据与构建

`data/protection-analysis-profile.json` 保存车型与展示配置，`data/protection-analysis.json` 保存规范化碰撞、材料、弹药与来源摘要。原生程序、反汇编、隔离运行工具和原始证据留在被忽略的本地资料目录，不包含在发布输入中。

```sh
pnpm run check:protection
pnpm run build:protection -- /path/to/private-model-source /path/to/private-built-output
```

构建需要 Python 3、FFmpeg 和项目锁定的 Three.js、esbuild。模型输入为已经导出的 `leopard_2a4.gltf`、其几何缓冲和贴图。构建输出哈希资源、ZIP 与 HTML；数据仅嵌入模型 ZIP，不发布独立 JSON 文件。构建清单保存在输出目录旁，记录 Git 版本、规范数据哈希和每个发布文件。

预览发布先完成项目规定的 `check`、`build` 和本页面检查，创建 Git 版本，再从干净工作区构建。用 `scripts/protection/stage.mjs` 将清单内资源按资源先于 HTML 的顺序写入既有 Render 输入目录；该脚本保留旧哈希并核对父页面未变。

最后调用共享发布项目的 `pnpm run publish:render --skip-edge-verification`。只核对部署状态与必要入口／资源，不进行浏览器截图或全量边缘验收。正式站发布须另行授权。
