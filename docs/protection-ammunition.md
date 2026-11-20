# 防护分析主炮弹药

`node scripts/protection/prepare-ammunition.mjs` 从已验证的本地 `aces.vromfs.bin` 读取 `gunner0` 主炮，只选择该单位注册的弹药预设，按弹药原名匹配既存 Wiki 主炮字段。副武器与 Default 弹链不进入此列表。`WT_UNPACK` 指定本机解包程序，`WT_AMMO_ARCHIVE` 可指定验证过的档案。脚本不下载资源。

- `data/protection-attackers.json` 保存主炮名称、图标、速度、重量、穿深、爆炸装药、引信字段及来源。未知值保留未知。
- `data/protection-ammunition.json` 是构建输入，不发布为独立 JSON。计算库由 UI 和 Worker 同时读取，目标无需重加密。
- `engineId` 由原始弹名及参数内容哈希组成，避免同名弹在不同炮上的速度/穿深被合并。
- `support: kinetic-path-only`：AP 家族、精确原生匹配、有效穿深表及原生斜面预设全部具备。先用原生穿深表或已核对的钨公式；未复现的公式分支使用已采集的该弹 Wiki 垂直穿深表，限制到表的最大距离（通常 2000 米）。后者由 `penetrationBasis` 与 `source` 标明。
- `support: display-only`：HE、HEAT、HESH、导弹、烟幕及未匹配/缺少计算参数的弹药只展示来源字段。其爆炸、成型装药、引信及后效损伤尚未验证，不能用动能算法计算或用 DM23 替代。

可计算弹药仍使用条件化直线、未跳弹的本地装甲路径。Wiki 的垂直穿深与客户端预设组合不等于完整游戏客户端对照验证；累计损伤是已有本地重建。弹药炸药和引信字段的展示不代表已实现对应爆炸后效。

`node --test scripts/protection/ammunition.test.mjs scripts/protection/engine.test.mjs` 校验精确身份、可计算支持约束、跨目标弹药调用及既有引擎契约。
