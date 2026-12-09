# 坦克历史档案预览

独立史料展页：`https://render.mrtreasure.cc/war-thunder-trees/tank-history/`。

使用 `data/vehicle-history-preview.json` 中经核对的48条现代中文摘要、28张历史照片及公开来源。中文摘要不是同期国服原译文；原照片关联按文章或家族注明。照片原件为此独立展页明确授权的历史媒体，不替换科技树官方载具图片。

```sh
pnpm run build:history-preview
```

构建检查条数、身份、照片字节数和SHA256、JPEG签名、引用和来源，输出到忽略的`artifacts/tank-history-preview/dist/`。仅输出一个HTML入口和哈希JS/CSS/JPEG/PNG；不发布源JSON、研究文件、英文全文或服务端代码。

预览仅补充现有Render应用的`tank-history/`与同级`assets/`内的新哈希资源，资源先于HTML，现有工作台入口保持相同字节。通过既有`cloudflare-sites`发布器的`--skip-edge-verification`路径发布；检查公开新入口及必要资源后交用户人工查看，不运行浏览器截图或全量边缘验收。

2026-12-09续补：俄文与英文旧Wiki备份新增14张历史照片，德5、苏5、美4。当前德7、苏8、美7；其它国家6，共28张。使用`reviewedCounts`核对采集数量，按原件签名支持JPEG和PNG。现代实车照、游戏渲染图不混入历史图库；具体改型仅按来源标注或保留家族。
