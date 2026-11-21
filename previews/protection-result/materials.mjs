import { resolveDamageTypeValue } from "./armor.mjs";
const scalarFields = new Set([
  "armorThickness",
  "armorQuality",
  "armorThrough",
  "armorEffectiveThicknessMax",
  "minSolidArmorThickness",
  "ignoreSolidDimension",
  "allowRicochet",
  "createSecondaryShatters",
  "restrainDamage",
  "ricochetDamage",
]);
const isField = (key) =>
  scalarFields.has(key) || /(ArmorQuality|EffectiveThicknessMax|ThicknessEquivalentMax|DamageMult)$/.test(key);
// Defaults read from the native material constructor. They are material state,
// not stand-ins for missing source records: an unknown class remains an error.
const defaults = {
  armorThickness: 0,
  armorQuality: 1,
  armorThrough: 0,
  armorEffectiveThicknessMax: 2147440000,
  minSolidArmorThickness: 0,
  ignoreSolidDimension: false,
  allowRicochet: true,
  createSecondaryShatters: true,
  restrainDamage: 0,
  ricochetDamage: 0,
};

export function resolveMaterial(chain, classes) {
  if (!Array.isArray(chain) || !chain.length) throw Error("Missing part ancestry");
  let selected = -1;
  chain.forEach((entry, i) => {
    if (Object.hasOwn(entry.properties, "armorClass")) selected = i;
  });
  if (selected < 0) throw Error("Missing material class");
  const className = chain[selected].properties.armorClass;
  if (typeof className !== "string" || !Object.hasOwn(classes, className))
    throw Error("Unknown material class");
  const properties = { ...defaults },
    sources = Object.fromEntries(Object.keys(defaults).map((key) => [key, "native-default"]));
  const apply = (values, path) => {
    for (const [key, value] of Object.entries(values))
      if (isField(key)) {
        if (typeof value !== "boolean" && (!Number.isFinite(value) || value < 0))
          throw Error(`Invalid material property: ${key}`);
        properties[key] = value;
        sources[key] = `${path}/${key}`;
      }
  };
  chain.forEach((entry, i) => {
    if (i === selected) apply(classes[className], `armorClasses/${className}`);
    apply(entry.properties, entry.path);
  });
  return { className, properties, sources };
}

export function materialForDamageType(material, registry, type) {
  const p = material.properties;
  const quality = resolveDamageTypeValue(p, registry, type, "ArmorQuality", 1);
  const effective = resolveDamageTypeValue(
    p,
    registry,
    type,
    "EffectiveThicknessMax",
    p.armorEffectiveThicknessMax,
  );
  const equivalent = resolveDamageTypeValue(
    p,
    registry,
    type,
    "ThicknessEquivalentMax",
    2147440000,
  );
  return {
    thickness: p.armorThickness,
    armorQuality: p.armorQuality,
    typeQuality: quality.value,
    effectiveMax: effective.value,
    equivalentMax: equivalent.value,
    minSolidThickness: p.minSolidArmorThickness,
    ignoreSolidDimension: p.ignoreSolidDimension,
    armorThrough: p.armorThrough,
    allowRicochet: p.allowRicochet,
    propertyKeys: {
      typeQuality: quality.source,
      effectiveMax: effective.source,
      equivalentMax: equivalent.source,
    },
  };
}
