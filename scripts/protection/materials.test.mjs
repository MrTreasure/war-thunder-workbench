import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolveMaterial,
  materialForDamageType,
} from "../../previews/protection-result/materials.mjs";
test("the selected class is applied at its declaring level before specific part overrides", () => {
  const classes = {
    steel: { armorThickness: 1, armorQuality: 1.25 },
    composite: { armorThickness: 2, genericArmorQuality: 0.3 },
  };
  const material = resolveMaterial(
    [
      { path: "root", properties: { armorClass: "steel", armorThickness: 100 } },
      { path: "group", properties: { armorClass: "composite", armorThickness: 400 } },
      { path: "part", properties: { genericArmorQuality: 0.31 } },
    ],
    classes,
  );
  assert.equal(material.className, "composite");
  assert.equal(material.properties.armorQuality, 1);
  assert.equal(material.properties.armorThickness, 400);
  assert.equal(material.properties.genericArmorQuality, 0.31);
  assert.equal(material.sources.genericArmorQuality, "part/genericArmorQuality");
  assert.equal(material.sources.armorThickness, "group/armorThickness");
});
test("typed caps inherit independently from material quality and remain source traceable", () => {
  const material = resolveMaterial(
    [
      {
        path: "track",
        properties: { armorClass: "steel", armorThickness: 20, genericEffectiveThicknessMax: 20 },
      },
    ],
    { steel: { armorQuality: 0.75 } },
  );
  const resolved = materialForDamageType(
    material,
    { generic: {}, genericLongRod: { inherit: "generic" } },
    "genericLongRod",
  );
  assert.equal(resolved.armorQuality, 0.75);
  assert.equal(resolved.typeQuality, 1);
  assert.equal(resolved.effectiveMax, 20);
  assert.equal(resolved.propertyKeys.effectiveMax, "genericEffectiveThicknessMax");
});
test("missing source classes and invalid material numbers fail closed", () => {
  assert.throws(() =>
    resolveMaterial([{ path: "part", properties: { armorClass: "unknown" } }], {}),
  );
  assert.throws(() =>
    resolveMaterial([{ path: "part", properties: { armorClass: "steel", armorThickness: NaN } }], {
      steel: {},
    }),
  );
  assert.throws(() => resolveMaterial([{ path: "part", properties: {} }], {}));
});
