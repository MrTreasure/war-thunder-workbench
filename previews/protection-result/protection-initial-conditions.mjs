// Only select existing catalogue entries. This returns local control values and
// never starts analysis, fetches resources, or follows URLs supplied in search.
export function initialAttackConditions({ search, catalog, shells, current, minDistance, maxDistance, distanceStep }) {
  const params = new URLSearchParams(search);
  const requested = catalog.vehicles.find(vehicle => vehicle.id === params.get('attacker') &&
    catalog.countries.some(country => country.id === vehicle.country));
  const vehicle = requested ?? catalog.vehicles.find(entry => entry.id === current.attacker);
  if (!vehicle) return {};
  const ammoIdentity = shell => shell.engineId ?? shell.id;
  const selected = vehicle.shells.find(shell => ammoIdentity(shell) === params.get('ammo'));
  const fallback = requested ? vehicle.shells.find(shell => shell.engineId) ?? vehicle.shells[0]
    : vehicle.shells.find(shell => ammoIdentity(shell) === current.ammo);
  const ammo = selected ?? fallback;
  const result = { country: vehicle.country, attacker: vehicle.id, ammo: ammo ? ammoIdentity(ammo) : current.ammo };
  const computed = shells.find(shell => shell.id === result.ammo);
  const maximum = Number.isFinite(computed?.maxDistance) ? computed.maxDistance : maxDistance;
  const rawDistance = params.get('distance');
  if (rawDistance !== null && /^\d+(?:\.\d+)?$/.test(rawDistance)) {
    const distance = Number(rawDistance);
    if (Number.isFinite(distance) && distance >= minDistance && distance <= maximum &&
      (!distanceStep || Number.isInteger((distance - minDistance) / distanceStep))) result.distance = distance;
  }
  return result;
}
