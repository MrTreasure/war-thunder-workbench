// Presentation only: never infer a fire or a fresh-target kill from cumulative HP.
export function summarizeDamage(payload, parts) {
  const damage = payload.damage;
  const valid = !!damage && !damage.incomplete && !damage.blocked;
  const changed = valid ? (damage.changes ?? []).filter(change => change.hpLost > 0) : [];
  const labels = crew => {
    const groups = new Map();
    for (const change of changed) {
      const part = parts[change.id];
      if (!part || !(crew ? part.group === "crew" : part.internal && part.group !== "crew")) continue;
      const label = part.label, state = groups.get(label) ?? { damaged: 0, destroyed: 0, ids: new Set() };
      if (state.ids.has(change.id)) continue;
      state.ids.add(change.id);
      if (damage.parts[change.id]?.healthUnits === 0) state.destroyed++; else state.damaged++;
      groups.set(label, state);
    }
    return [...groups].map(([label, state]) => {
      const multiple = state.ids.size > 1;
      const descriptions = [state.destroyed ? `${crew ? "失能" : "损毁"}${multiple ? ` ${state.destroyed}处` : ""}` : null,
        state.damaged ? `受损${multiple ? ` ${state.damaged}处` : ""}` : null].filter(Boolean);
      return `${label}（${descriptions.join("、")}）`;
    });
  };
  let conclusion = "未完成判定";
  if (damage?.blocked) conclusion = "载具此前已击毁，本发未计算";
  else if (valid) {
    conclusion = damage.destroyed
      ? damage.shots === 1 ? "是，本发直接击毁" : "本发完成击毁（含此前累计损伤）"
      : "否，本发未击毁";
    if (payload.analysis.status === "miss") conclusion = "否，本发未命中";
  }
  return {
    internals: labels(false).join("、") || (valid ? "本发无新增损伤" : "未判定"),
    crew: labels(true).join("、") || (valid ? "本发无新增损伤" : "未判定"),
    fire: valid && damage.fireEvaluated
      ? damage.events?.some(event => event.type === "fire") ? "本发触发起火（未模拟持续燃烧）"
        : Object.values(damage.parts ?? {}).some(part => part.fire) ? "已有部件起火（累计状态）" : "本发未触发起火"
      : "缺少完整起火参数，无法判定",
    detonation: valid ? damage.events?.some(event => event.type === "ammo-explosion")
      ? damage.events.some(event => event.type === "ammo-explosion" && event.fatal === true) ? "本发殉爆并致毁"
        : damage.events.some(event => event.type === "ammo-explosion" && event.fatal === false) ? "本发殉爆，配置为非致命" : "本发殉爆，致毁条件未知"
      : damage.reason === "ammo-detonation" ? "此前累计殉爆致毁" : damage.fireEvaluated ? "本发未触发" : "未判定" : "未判定",
    conclusion: valid && damage.partial && !damage.destroyed ? `${conclusion}；部分后效未完成判定` : conclusion,
  };
}
