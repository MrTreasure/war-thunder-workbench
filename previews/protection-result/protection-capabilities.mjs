// Capability reports may be lists (engine/Worker) or keyed dictionaries (older
// consumers). An absent report stays unavailable rather than guessing damage.
export function ammunitionSupport(capabilities, ammoId) {
  const entries = capabilities?.ammunition;
  const record = Array.isArray(entries) ? entries.find(entry => (entry.ammoId ?? entry.id) === ammoId) : entries?.[ammoId];
  const missing = ['所选弹药的能力资料尚未就绪'];
  return record ?? { ammoId, path: { supported: false, missing }, damage: { supported: false, missing }, fragments: { supported: false, missing }, effects: { supported: false, missing } };
}
export function capabilityReasons(feature) {
  return [...(feature?.missing ?? []), ...(feature?.reasons ?? [])].map(supportReasonText).join('、');
}
// Cumulative HP has its own ordered identity. A camera revision may invalidate a
// ray replay while its already committed HP remains a valid cumulative state.
export function acceptsDamageSnapshot(damage, epoch, shots) {
  return damage && Number.isInteger(damage.epoch) && damage.epoch === epoch && Number.isInteger(damage.shots) && damage.shots >= shots;
}

const reasonLabels = {
  'unknown-ammunition': '弹药身份未核对', 'penetration-table': '缺少穿深表', 'slope-preset': '缺少斜角参数',
  'damage-caliber': '缺少伤害口径', 'kinetic-mechanism': '未支持该伤害机制', 'default-ballistics': '弹道模型未接入',
  mass: '缺少弹重', muzzleSpeed: '缺少初速', ballisticCaliber: '缺少弹道口径', maxDistance: '缺少有效距离',
  'drag-coefficient': '缺少阻力参数', 'kinetic-energy-table': '缺少动能伤害表', 'projectile-damage-model': '缺少弹体损伤参数',
  'subcaliber-mass-table': '缺少弹芯有效质量参数', 'kinetic-damage-type': '缺少动能伤害类型', 'target-part-health': '缺少目标部件耐久',
  'secondary-shatter-preset': '缺少二次破片参数', 'fragment-sections-fixed-count': '破片分区参数不完整',
  'shatter-scaling-curves': '缺少破片缩放参数', 'fragment-min-angle': '缺少破片方向限制',
  'secondary-shatter-materials': '破片材料参数不完整', 'target-damage-effects': '目标损伤效果参数不完整',
  'explosive-payload-not-simulated': '未计算装药爆炸与引信后效', 'secondary-shatter-unavailable': '二次破片伤害不可用',
  'configured-effects-unavailable': '配置效果判定不可用', 'residual-speed-outside-velocity-table': '残余速度超出已核对范围',
  'local-reconstruction-not-native-parity': '本地重建，未验证与游戏客户端完全一致',
  'invalid-shatter-count': '破片数量参数不完整',
  'incomplete-fragment-solid': '破片穿行实体的出入口不完整', 'secondary-shatter-damage-multiplier': '缺少破片伤害倍率',
};
export function supportReasonText(reason) {
  const key = typeof reason === 'string' ? reason : reason?.message ?? reason?.code;
  return reasonLabels[key] ?? (key?.startsWith('part-health:') ? '部分部件缺少耐久参数'
    : key?.startsWith('damage-effects:') ? '部分部件的损伤效果未核对'
    : key?.startsWith('ammo-fatal-explosion:') ? '部分弹药架的致命殉爆条件未核对'
    : typeof key === 'string' && /[\u3400-\u9fff]/.test(key) && !/[A-Za-z_]/.test(key) ? key : '部分计算条件尚未核对');
}
export function damageCoverage({ damage, fragments, support = damage?.support, mode } = {}) {
  const limitations = (support?.damage?.limitations ?? []).filter(reason => reason !== 'local-reconstruction-not-native-parity');
  const reasons = [...(damage?.missing ?? []), ...(fragments?.missing ?? []), ...limitations];
  const bodyOnly = (mode ?? damage?.damageMode ?? damage?.mode ?? support?.damage?.mode) === 'kinetic-body-only';
  if (bodyOnly) reasons.push('explosive-payload-not-simulated');
  if (support?.fragments?.supported === false) reasons.push(...(support.fragments.missing ?? []));
  if (support?.effects?.supported === false) reasons.push(...(support.effects.missing ?? []));
  const partial = !!(damage?.partial || damage?.incomplete || fragments?.incomplete || fragments?.truncated || bodyOnly || reasons.length ||
    support?.fragments?.supported === false || support?.effects?.supported === false);
  const descriptions = [...new Set(reasons.map(supportReasonText))];
  if (fragments?.truncated) descriptions.push('破片已达到计算上限，后续未计算');
  if (partial && !descriptions.length) descriptions.push('部分损伤条件尚未核对');
  return { partial, bodyOnly, label: bodyOnly ? '局部损伤 · 仅弹体动能' : partial ? '局部损伤结果' : '本地损伤重建', detail: descriptions.join('；') };
}
export function fragmentProgressText(event) {
  const count = Number.isFinite(event.completed) ? event.completed : 0;
  if (event.stage === 'secondary-shatter') return `二次破片传播 · 已检查 ${count} 条${Number.isFinite(event.total) ? `（计算上限 ${event.total} 条）` : ''}`;
  return `几何破片预览 ${count}${Number.isFinite(event.total) ? ` / ${event.total}` : ''} · 不计算伤害`;
}

export function fragmentSummaryText(fragments, damage) {
  const sources = fragments.sources?.length ? fragments.sources : fragments.source ? [fragments.source] : [];
  const count = fragments.rays?.length ?? 0;
  const recorded = `已记录 ${sources.length} 个破片来源、${count} 条路径`;
  if (fragments.reason === 'missing-preset') return `缺少破片参数，未完成破片计算；${recorded}。不能据此判定没有破片。`;
  if (fragments.incomplete || fragments.truncated || fragments.missing?.length) {
    const coverage = damageCoverage({ fragments });
    return `破片部分结果：${coverage.detail}；${recorded}。未计算部分未知，不能据此判定没有破片伤害。`;
  }
  if (fragments.reason === 'invalid-source') return '所选破片来源不适用，请重新选择已穿透且出口完整的来源。';
  if (!sources.length) return '本次计算未记录符合生成条件的二次破片来源。';
  return `${recorded}。${damage && !damage.incomplete && fragments.kind === 'reconstructed-damage'
    ? '已参与本地损伤重建。' : '仅为几何预览，未计算破片伤害。'}`;
}
