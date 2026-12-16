# 官方版本壁纸目录

本目录只保存官方公开链接和来源证据，图片继续使用官方 HTTPS 地址。后台预览完整显示原图，原图尺寸与页面裁切位置分别处理。

## 本轮覆盖

- 核对 50 篇版本公告与官方壁纸库 4 个分页，公告日期覆盖 2016–2026 年。
- 整理 77 张图片，其中 57 张已关联版本、20 张版本待核对。
- 39 篇公告含明确壁纸下载链接；11 篇未找到明确下载链接，保留缺项。该目录不代表全部历史壁纸已收齐。
- 保留已有图片 ID、原地址、来源日期和默认顺序。历年壁纸扩展目录与现有战报导出素材分开，后台会合并供页面背景选择；不会将尚未准备导出素材的壁纸直接加入战报导出列表。

## 手动更新

运行 `pnpm run refresh:wallpapers`，只生成忽略目录 artifacts 中的候选资料。核对后运行 `pnpm run refresh:wallpapers --apply` 写入 `data/wallpaper-catalog.json` 与现有素材目录，不部署、不修改线上设置。

发布已核对的增量时，先将新增图及明确提供的缩略图和分辨率变体按官方原始路径、字节上传到现有 `c137-assets-static`，确认小程序的壁纸地址可读取，再同步后端 `data/report-assets.json` 的 `wallpapers`，保留原有战报 `backgrounds` 和当前外观设置。后台从 `public-data/manifest/config` 读取线上目录，不读工作台仓库里的文件；现有后端在启动时载入此文件，数据更新后需重新加载服务，不必重新构建前端或小程序。

采集匿名、串行进行，每次请求后随机等待 6–10 秒，复用 6 小时内的完整页面。遇 403、429 或验证立即停止；保留已有成功页，后续可恢复。未创建周期同步任务。只提取页面明确列出的下载地址和分辨率，不猜测高分辨率 URL，不批量下载原图。

版本对应来自官方公告标题、公告链接，以及原图出现在该公告或明确匹配官方版本名称的文件名；元数据记录关联依据。日期是公告页面日期，不冒充已独立核实的游戏上线时间。无法确认的关联保持空值。

## 尚缺明确壁纸下载链接的公告

- [Direct Hit](https://warthunder.com/en/news/7325-news-meet-major-update-direct-hit-en)
- [Ixwa Strike](https://warthunder.com/en/news/7086-news-meet-major-update-ixwa-strike-en)
- [Hot Tracks](https://warthunder.com/en/news/6994-news-meet-major-update-hot-tracks-en)
- [New Power](https://warthunder.com/en/news/6947-news-meet-major-update-new-power-en)
- [Raining Fire](https://warthunder.com/en/news/6852-news-meet-major-update-raining-fire-en)
- [Starfighters](https://warthunder.com/en/news/6741-news-meet-major-update-starfighters-en)
- [Viking Fury](https://warthunder.com/en/news/6634-news-meet-major-update-viking-fury-en)
- [Northern wind](https://warthunder.com/en/news/6526-news-meet-update-1-95-northern-wind-en)
- [Shark Attack](https://warthunder.com/en/news/6457-meet-update-1-93-shark-attack-en)
- [Night Vision](https://warthunder.com/en/news/6373-meet-update-1-91-night-vision-en)
- [Flaming Arrows](https://warthunder.com/en/news/3763-news-update-1-59-flaming-arrows-released-en)

## Eagle’s Shadow 开发日志壁纸补充（2026-11-11）

在版本主图之外，依据本版官方载具开发日志中明确列出的下载链接，补充10张独立壁纸：H-39、F-15EX、Fulmar Mk.II、Nikolay Perviy、Olifant Mk.1B Optimering、JAS39-5、Su-15TM、Leopard 2A8、F/A-18D、Q-5D。每张保留1080p、1440p、4K三个分辨率，目录主来源使用4K，缩略预览沿用明确公开的1080p版本，没有推测缩略图地址。全目录88张，本版11张。

条目附实际开发日志链接及原文SHA256，版本归属另由本版新增载具公告核对。仅扩展目录，不改变已选背景与裁切位置。官网AW249站点背景虽已发现，但与下载壁纸不是相同来源，本轮不把它当成4K壁纸入库，也不扩大背景域名白名单。原图均保留官方HTTPS链接，未下载或转存图片。

## 官方图库首页增量（2026-11-22）

新增 9 张此前未入库的官方图库壁纸：ZTZ96B、Echoes of Overlord 礼包、BMPT-72、长门号、塞瓦斯托波尔号、AH-64D（日本）、歼轰-7A 原型机、NF-5A（荷兰）、PCE-842。每张链接包含 1080p、1440p、4K 和官方缩略图，保留抓取时间及图库页面 SHA-256。全目录 97 张；本次不重采历史、不推断版本及上线日期，不替换既有默认背景或战报导出背景。

## 幽灵35壁纸目录更新（2026-12-16）

本批官方壁纸经核对后直接写入正式后台资料目录，不再创建临时前端预览或等待页面验收。保留当前背景选择、裁切位置和原有战报素材。新增9张，共106张：J-35、VBCI/T40、MiG-29M2、F-4F KWS LV WTD61、Su-35S、Mirage 2000-9EAD、T-34-85（TPO-50）、USS Juneau（CLAA-119）、VN20。按用户确认，统一归入中文版本“幽灵35”（Spectre 35 / 2.63），不以开发日志标题是否出现版本名来遗漏归类。

增量采集须显式指定版本分组：`node scripts/refresh-current-wallpapers.mjs --update-id spectre-35 --update-title 幽灵35 --version 2.63`。仍保留官方原始链接与来源证据；入库前先发布并确认新增分辨率文件可访问，再更新后端目录并重载服务，读回公开 config 的字节数、SHA-256、总数及版本分组。

## 幽灵35版本发布公告补充（2026-12-16）

从[官方版本发布公告](https://warthunder.com/en/news/10389-meet-the-spectre-35-major-update-en)提取版本主视觉、Su-35S 和 J-35 三张壁纸，各保留公告明确给出的 1080p、1440p 和 4K 原始下载链接。此批与此前载具开发日志壁纸分别保存，统一归入“幽灵35 / 2.63”。全目录109张，本版12张；同步本地素材目录与正式后台目录，保留当前外观设置及原有战报背景。
