export const analysisPanelMarkup = `
<div class="panel-heading"><div><span class="panel-eyebrow">装甲与毁伤</span><h2>防护分析</h2></div><button id="panel-fold" aria-expanded="true" aria-controls="analysis-panel-body" aria-label="折叠分析面板">−</button></div>
<div class="panel-body" id="analysis-panel-body">
  <section class="vehicle-view-area" aria-label="载具显示">
    <label>载具视图<select id="view-mode"><option value="exterior">外观</option><option value="armor">装甲</option><option value="internal">内构</option></select></label>
    <p id="view-description">原始外观模型</p><div id="target-summary"></div>
  </section>
  <details class="attack-conditions" open><summary>攻击条件</summary>
    <label class="ammo-field">炮弹<select id="analysis-shell"></select></label>
    <label class="range-field">射击距离<div class="distance-row"><input id="distance-slider" aria-label="射击距离滑块" type="range" min="10" max="2000" step="10" value="500"><input id="analysis-distance" aria-label="射击距离，米" type="number" min="10" max="2000" step="10" value="500"><span>米</span></div></label>
    <div class="penetration-row"><span>法向穿甲威力</span><strong id="analysis-penetration">—</strong></div>
  </details>
  <section class="protection-map-controls"><button class="map-button" id="protection-map" aria-pressed="false">防御分布图</button><div class="map-feedback"><p id="map-progress" role="status">点击分析后固定结果</p><button id="refresh-protection-map" type="button" hidden>重新分析</button><p class="analysis-note">入射方向：固定正面</p><label>判读范围<select id="map-criterion"><option value="armor">入口装甲路径</option><option value="path">完整穿行路径（含内构）</option></select></label><div class="map-legend"><span class="green">绿 · 所选路径通过</span><span class="yellow">黄 · 判定交界过渡</span><span class="gray">未高亮区域以准星判读为准</span></div><label class="check-row"><input id="show-blocked-map" type="checkbox">显示阻挡区域（红色）</label><p class="analysis-note">黄色是边界的显示过渡，不表示游戏击穿概率。入口范围按车体包络、装甲和内构重建的车内连通空间判断；完整路径另含内构和后部装甲。无法确认入口边界时保留未知。未高亮区域可能是阻挡或未知，以准星判读为准。绿色不代表击毁，不含随机跳弹。固定从车体正面入射，观察角度不改变着色和图上准星判读；点击后计算一次，更改炮弹或距离后手动更新。模拟发射仍沿实际瞄准方向。</p></div></section>
  <section class="firing-controls"><p id="ammo-support-status" role="status"></p><button id="simulate-shot" aria-pressed="false">模拟发射</button><button id="analysis-center" disabled>向画面中心发射</button><output id="analysis-status" aria-live="polite">拖动旋转，悬停查看；开启模拟发射后点击开炮。</output></section>
  <details class="replay-settings"><summary>回放与显示</summary>
    <label class="check-row"><input id="auto-xray" type="checkbox" checked>命中后显示内部路径</label>
    <div class="secondary-actions"><button id="replay-shot" disabled>重播命中</button><button id="clear-shot">清除回放</button><button id="view-shot" disabled>侧看弹道</button></div>
    <div class="shot-playback" hidden><button id="pause-shot" aria-label="暂停或继续回放">暂停</button><input id="shot-time" type="range" min="0" max="1000" step="1" value="0" aria-label="命中回放进度"><output id="shot-time-label">慢放示意</output></div>
    <details class="shot-details"><summary>命中路径与部件</summary><div id="analysis-parts">尚未发射</div></details>
    <p class="analysis-note">内构颜色：黄为受损，红为重损，深灰为损毁／失能。火花与回放时间为示意。</p>
    <label hidden><input id="fragment-preview" type="checkbox">破片范围推演</label><label hidden>破片起点<select id="fragment-source" disabled><option value="">发射后选择穿透层</option></select></label>
  </details>
  <details id="performance-details"><summary>性能信息</summary><pre id="performance-info"></pre></details>
</div>
<div class="mobile-analysis-dock"><div class="mobile-dock-controls"><button type="button" class="mobile-panel-fold" aria-expanded="false" aria-controls="analysis-panel-body">条件</button></div></div>`;
