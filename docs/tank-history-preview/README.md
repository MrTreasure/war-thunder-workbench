# 坦克历史档案预览

独立史料展页：`https://render.mrtreasure.cc/war-thunder-trees/tank-history/`。

使用 `data/vehicle-history-preview.json` 中经核对的48条现代中文摘要、61张历史照片及公开来源。中文摘要不是同期国服原译文；原照片关联按文章或家族注明。照片原件为此独立展页明确授权的历史媒体，不替换科技树官方载具图片。

```sh
pnpm run build:history-preview
```

构建检查条数、身份、照片字节数和SHA256、JPEG签名、引用和来源，输出到忽略的`artifacts/tank-history-preview/dist/`。仅输出一个HTML入口和哈希JS/CSS/JPEG/PNG；不发布源JSON、研究文件、英文全文或服务端代码。

预览仅补充现有Render应用的`tank-history/`与同级`assets/`内的新哈希资源，资源先于HTML，现有工作台入口保持相同字节。通过既有`cloudflare-sites`发布器的`--skip-edge-verification`路径发布；检查公开新入口及必要资源后交用户人工查看，不运行浏览器截图或全量边缘验收。

2026-12-09上一批：俄文与英文旧Wiki备份新增14张历史照片，德5、苏5、美4。当时德7、苏8、美7；其它国家6，共28张。使用`reviewedCounts`核对采集数量，按原件签名支持JPEG和PNG。现代实车照、游戏渲染图不混入历史图库；具体改型仅按来源标注或保留家族。


2026-12-09再次扩充：22个候选中保留19张历史照片（德6、苏9、美4），累计47张；当前德13、苏17、美11、其它6。T-28线图与现代陈列照、现代M47实车照排除。48条中文摘要仍不增加。

后续采集复用两项手动工具，不接入自动资料发布：

- `python3 scripts/extract-history-photos.py <job.json> --proxy http://127.0.0.1:7897`：只读取公开Archive.org图片包的指定范围；job给出包URL/总字节数、目标名称/大小/SHA1和独立输出/报告目录。逐图打开包，避免跨目标顺序解码；已验证的本地原件可复用。无整包下载、无旧可执行文件、无新增依赖。
- `python3 scripts/collect-history-photo-references.py --source <history.xml.zst> --source-proof <source.json> --images-from <job.json> --report <private-report.json>`：验证压缩源SHA256后逐记录解析，核对完整文件名，合并重复页面并保留最新修订。只提图注、文件记录与来源，不导入当前性能/费用。解码窗口上限1.5GB且检查可用内存；不在磁盘保存1GB解码XML，不构建全量Python字符串或DOM。
- `python3 scripts/check-history-photo-references.py`：照片短文件名不匹配乘员/武器图、下划线与Unicode画廊、注释/nowiki排除、相似谢尔曼型号隔离四项回归。

图片文件记录、车辆正文引用和实车构型鉴定分别记录；文件存在不代表车辆文章引用已核对。M47画廊里的德军照片不配给美军具体车型。手动采集输入及报告只放忽略的`artifacts/`，构建始终只发布经核对的元数据和照片原件。


2026-12-09本批补缺：17个原图候选逐车型核对，保留14张（德7、苏6、美1），累计61张（德20、苏23、美12、其它6），48条中文摘要不变。补入T-28工厂装配、KV-2铁路运输、T-50/T-60/T-70、KV-220、猎豹、斐迪南牵引试验、二号C、四号F1/F2、黑豹D/G和美军T34重型坦克。排除SU-122与M3 Lee游戏画面、M36现代陈列照；另取回的KV-2备用图未做图像核对，也未发布。

本批先从明确缺图车型页面查画廊，再按完整文件名取图；新增可选`--pages-from <selectors.json>`，只接受显式`titles`和`vehicleCodes`（合计上限200），不扩展为整站采集。已核对35个目标页面、18图的正文引用。四号F1照片虽出现在F2历史段落，仍按图注归F1；KV-2照片来自1940型条目，不复用1939型摘要；美军T34不与苏联T-34混合。图注年份、地点及具体改型仅记录来源，不能作为独立实车鉴定。
