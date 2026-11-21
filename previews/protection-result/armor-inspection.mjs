// Armor inspection uses geometric line-of-sight thickness, independent of ammo.
// This is not RHA equivalence or the sum of every plate behind the selected face.
export function inspectionThickness(part, contact, intervals = []) {
  if (!part || !contact || part.internal) return null;
  if (part.contactMode === "solid" && !part.kinetic.ignoreSolidDimension) {
    const interval = intervals.find(row => row.node === contact.node && row.entry === contact);
    return Number.isFinite(interval?.traversedMetres)
      ? { millimetres: interval.traversedMetres * 1000, basis: "solid-path" } : null;
  }
  const cosine = Math.abs(Math.cos(contact.incidenceDegrees * Math.PI / 180));
  const thickness = part.kinetic?.thickness;
  return Number.isFinite(thickness) && thickness >= 0 && cosine > 1e-6
    ? { millimetres: thickness / cosine, basis: "plate-line-of-sight" } : null;
}
