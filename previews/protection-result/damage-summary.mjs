// Presentation only: never infer a fire or a fresh-target kill from cumulative HP.
export function summarizeDamage(payload, parts) {
  const damage = payload.damage;
  const valid = !!damage && !damage.incomplete && !damage.blocked;
  const changed = valid ? (damage.changes ?? []).filter(change => change.hpLost > 0) : [];
  const labels = crew => changed.filter(change => {
    const part = parts[change.id];
    return part && (crew ? part.group === "crew" : part.internal && part.group !== "crew");
  }).map(change => {
    const state = damage.parts[change.id];
    return `${parts[change.id].label}（${state?.healthUnits === 0 ? crew ? "失能" : "损毁" : "受损"}）`;
  });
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
    fire: "未模拟起火，无法判定",
    detonation: valid ? damage.reason === "ammo-detonation" ? "是" : "否" : "未判定",
    conclusion,
  };
}
