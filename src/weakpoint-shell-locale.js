/** Translate fixed interface labels only; source prose, titles and vehicle records remain verbatim. */
const root = document.documentElement;
const messages = JSON.parse(root.dataset.wtMessages || "{}");
const generatedCaptionKeys = new Set([
  "绿色：游戏判为有效的区域", "绿色：示例可穿区域",
  "当前条件下未标示局部绿区。", "载具外观",
  "正面外观，无防护着色。", "斜前方外观，无防护着色。",
]);
const protectedContent =
  "#wiki-summary, #wiki-points, #video-advice, #sources, #point-detail, #point-title, #green-note, #figure-caption, #test-note, #reload-note, #base-reference";
const translate = (value) => {
  const trimmed = value.trim();
  return Object.hasOwn(messages, trimmed) ? value.replace(trimmed, messages[trimmed]) : value;
};
function contextual(value, parent) {
  const patterns = [
    [/^网页装甲估算。红色：不可穿；绿色：可穿；黄色：接近阈值；未着色：未知或不参与着色。炮管、履带保留原材质。(.+) \/ (.+) · (\d+) 米。两视图按同一固定正面射击条件着色，斜前方仅改变观察角度。$/, "网页装甲估算。红色：不可穿；绿色：可穿；黄色：接近阈值；未着色：未知或不参与着色。炮管、履带保留原材质。{0} / {1} · {2} 米。两视图按同一固定正面射击条件着色，斜前方仅改变观察角度。"],
    [/^正在打开(.+)击毁分析$/, "正在打开{0}击毁分析"],
    [/^进入(.+)击毁分析$/, "进入{0}击毁分析"],
    [/^(.+) \/ (.+) · (\d+) 米 · 正面。未着色区域不表示无法击穿。$/, "{0} / {1} · {2} 米 · 正面。未着色区域不表示无法击穿。"],
    [
      /^待补绿区清单 · 当前国家／等级／搜索 (\d+) 辆$/,
      "待补绿区清单 · 当前国家／等级／搜索 {0} 辆",
    ],
    [
      /^(\d+) 辆资料 · (\d+) 辆已配正面图 · (\d+) 辆待补图 · (\d+) 辆有局部绿区 · (\d+) 辆仅单点$/,
      "{0} 辆资料 · {1} 辆已配正面图 · {2} 辆待补图 · {3} 辆有局部绿区 · {4} 辆仅单点",
    ],
  ];
  if (parent?.closest("#result-count, #missing-summary, #protection-analysis-entry, #figure-caption")) {
    for (const [pattern, key] of patterns) {
      const match = value.match(pattern);
      if (match && messages[key])
        return messages[key].replace(/\{(\d+)\}/g, (_, index) => match[Number(index) + 1]);
    }
  }
  if (parent?.closest("#test-penetration, #reload-time"))
    return value.replace(
      /来源未显示／待核对|（距离待核对）|毫米|米|秒/g,
      (unit) => messages[unit] || unit,
    );
  return translate(value);
}
function generatedCaption(node) {
  const value = node.textContent?.trim() || "";
  return node.parentElement?.closest("#figure-caption") &&
    (generatedCaptionKeys.has(value) || value.startsWith("网页装甲估算。") || /^.+ \/ .+ · \d+ 米 · 正面。未着色区域不表示无法击穿。$/.test(value));
}
function visit(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (!node.parentElement?.closest(`script, style, ${protectedContent}`) || generatedCaption(node) ||
        (node.parentElement?.id === "test-note" && node.nodeValue?.trim() === "游戏内防御分布图 · 正面水平射击。")) {
      const next = contextual(node.nodeValue || "", node.parentElement);
      if (next !== node.nodeValue) node.nodeValue = next;
    }
    return;
  }
  if (!(node instanceof Element)) return;
  if (node.closest(`script, style, ${protectedContent}`)) {
    if (node.closest("#figure-caption")) for (const child of node.childNodes) visit(child);
    else if (node.id === "test-note" && Object.hasOwn(messages, node.textContent?.trim()))
      node.textContent = translate(node.textContent);
    return;
  }
  for (const attribute of ["aria-label", "title", "placeholder"]) {
    const value = node.getAttribute(attribute);
    if (value) {
      const next = contextual(value, node);
      if (next !== value) node.setAttribute(attribute, next);
    }
  }
  for (const child of node.childNodes) visit(child);
}
visit(document.body);
new MutationObserver((records) => {
  for (const record of records) {
    if (record.type === "characterData" || record.type === "attributes") visit(record.target);
    else for (const node of record.addedNodes) visit(node);
  }
}).observe(document.body, {
  subtree: true,
  childList: true,
  characterData: true,
  attributes: true,
  attributeFilter: ["aria-label", "title", "placeholder"],
});
