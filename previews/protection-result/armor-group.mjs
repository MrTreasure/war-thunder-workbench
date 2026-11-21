const f = Math.fround;
const fields = [
  "quality", "nominalThickness", "pathThickness", "normalEquivalent",
  "effectiveEquivalent", "armorThrough", "equivalentMax", "effectiveMax",
];

// Native multi-contact aggregation after collision grouping and coverage
// assignment. A geometric intersection alone does not authorize membership.
// Keep separate from the live centre-ray path until that producer is verified.
export function aggregateArmorGroup(contacts, thresholds) {
  if (!Array.isArray(contacts) || contacts.length < 2)
    throw Error("A verified multi-contact group is required");
  const limits = [thresholds.usedArmorOverlap, thresholds.minArmorOverlap, thresholds.maxArmorOverlap];
  if (limits.some(v => !Number.isFinite(v) || v < 0 || v > 1) || limits[0] > limits[1] || limits[1] > limits[2])
    throw Error("Invalid overlap thresholds");
  const rows = contacts.map((contact, index) => {
    if (!Number.isFinite(contact.coverage) || contact.coverage < 0 || contact.coverage > 1 ||
      fields.some(key => !Number.isFinite(contact[key]) || contact[key] < 0 || !Number.isFinite(f(contact[key]))))
      throw Error("Invalid armor group contact");
    return { index, coverage: f(contact.coverage), ...Object.fromEntries(fields.map(key => [key, f(contact[key])])) };
  });
  const eligible = rows.filter(row => row.coverage >= f(limits[0]) && row.effectiveEquivalent > f(4e-19));
  const copy = (row, mode) => ({
    mode, selected: row?.index ?? -1,
    resistance: row ? Object.fromEntries(fields.map(key => [key, row[key]])) : null,
  });
  let full = null, maximum = 0;
  for (const row of eligible) {
    maximum = Math.max(maximum, row.effectiveEquivalent);
    if (row.coverage > f(limits[2]) && row.effectiveEquivalent > (full?.effectiveEquivalent ?? 0)) full = row;
  }
  if (full && full.effectiveEquivalent >= maximum) return copy(full, "dominant");
  if (!eligible.some(row => row.coverage >= f(limits[1]))) {
    let selected = null;
    for (const row of eligible) if (row.coverage >= (selected?.coverage ?? 0)) selected = row;
    return copy(selected, "coverage");
  }
  const resistance = Object.fromEntries(fields.map(key => [key, 0]));
  let sum = 0, selected = -1, highest = 0;
  for (const row of eligible) {
    const effective = f(row.effectiveEquivalent * row.coverage);
    if (effective > highest) { highest = effective; selected = row.index; }
    for (const key of fields.slice(0, 5))
      resistance[key] = f(resistance[key] + f(row[key] * row.coverage));
    for (const key of fields.slice(5)) resistance[key] = Math.max(resistance[key], row[key]);
    sum = f(sum + row.coverage);
  }
  if (sum > f(4e-19)) {
    const inverse = f(1 / sum);
    for (const key of fields.slice(0, 6)) resistance[key] = f(resistance[key] * inverse);
  }
  return { mode: "weighted", selected, resistance };
}
