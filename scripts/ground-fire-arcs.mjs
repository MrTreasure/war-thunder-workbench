/** Explicit configuration angles. Never combines limits with tables or bone transforms. */
import { createHash } from "node:crypto";
const object = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const number = (v) => typeof v === "number" && Number.isFinite(v);
const pair = (v) => (Array.isArray(v) && v.length === 2 && v.every(number) ? [...v] : null);
const text = (v) => (typeof v === "string" ? v : null);
const pointerKey = (v) => v.replaceAll("~", "~0").replaceAll("/", "~1");
export function parseFireArcWeapons(value, pointer) {
  const list = Array.isArray(value) ? value : object(value) ? [value] : [];
  return list
    .map((w, index) => {
      if (!object(w)) return null;
      const sourcePointer = pointer + (Array.isArray(value) ? `/${index}` : "");
      const table = [],
        unparsed = {};
      if (object(w.limitsTable)) {
        for (const [id, row] of Object.entries(w.limitsTable)) {
          if (Array.isArray(row) && row.length === 4 && row.every(number))
            table.push({ id, yaw: row.slice(0, 2), pitch: row.slice(2, 4) });
          else unparsed[id] = row;
        }
      } else if (w.limitsTable != null) unparsed.$value = w.limitsTable;
      const trigger = text(w.trigger),
        triggerGroup = text(w.triggerGroup),
        weaponPath = text(w.blk);
      const turret = { head: text(w.turret?.head), gun: text(w.turret?.gun) };
      const identity = JSON.stringify([trigger, triggerGroup, weaponPath, turret, index]);
      return {
        id: "gfa1:" + createHash("sha256").update(identity).digest("hex").slice(0, 20),
        configIndex: index,
        trigger,
        triggerGroup,
        weaponPath,
        turret,
        defaultYaw: number(w.defaultYaw) ? w.defaultYaw : null,
        defaultPitch: number(w.defaultPitch) ? w.defaultPitch : null,
        isDummy: weaponPath?.toLowerCase() === "gamedata/weapons/dummy_weapon.blk",
        limits: { yaw: pair(w.limits?.yaw), pitch: pair(w.limits?.pitch) },
        limitsTable: table,
        unparsedLimits:
          w.limits != null && !object(w.limits)
            ? w.limits
            : object(w.limits) &&
                ((w.limits.yaw != null && !pair(w.limits.yaw)) ||
                  (w.limits.pitch != null && !pair(w.limits.pitch)))
              ? w.limits
              : null,
        unparsedLimitsTable: Object.keys(unparsed).length ? unparsed : null,
        sourcePointer,
      };
    })
    .filter(Boolean);
}
const hasLimits = (weapons) =>
  weapons.some((w) => w.limits.yaw || w.limits.pitch || w.limitsTable.length);
export function parseGroundFireArcs(vehicleId, model, source) {
  const weapons = parseFireArcWeapons(model.commonWeapons?.Weapon, "/commonWeapons/Weapon");
  const variants = [];
  for (const [modificationId, modification] of Object.entries(model.modifications || {})) {
    const value = modification?.effects?.commonWeapons?.Weapon;
    if (value == null) continue;
    const sourcePointer = `/modifications/${pointerKey(modificationId)}/effects/commonWeapons/Weapon`;
    const variantWeapons = parseFireArcWeapons(value, sourcePointer);
    if (hasLimits(variantWeapons))
      variants.push({ modificationId, sourcePointer, weapons: variantWeapons });
  }
  return {
    vehicleId,
    status: hasLimits(weapons) || variants.length ? "available" : "not_provided",
    baseStatus: hasLimits(weapons) ? "available" : "not_provided",
    source,
    weapons,
    variants,
  };
}
