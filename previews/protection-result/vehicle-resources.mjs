export function vehicleResourceGroups(registry, manifest, files) {
  const groups = Object.values(registry.targets).map(target => {
    const common = [target.pack, target.interiorPack, target.collisionPack, target.descriptor, target.parameterResource, registry.wasm, registry.garageArchives?.[target.garagePlace], registry.garageEnvironment].filter(Boolean);
    const names = target.textureNames ?? [];
    const base = new Set(common), high = new Set(common);
    for (const name of names) {
      const texture = target.textures[name];
      if (!texture) continue;
      base.add((texture.base ?? texture.hq).key);
      high.add((texture.hq ?? texture.base).key);
    }
    const keys = new Set([...base, ...high]);
    const size = keys => [...keys].reduce((sum, key) => sum + (manifest[key]?.size ?? 0), 0);
    return { target, keys, baseBytes: size(base), highBytes: size(high) };
  });
  const references = new Map();
  for (const group of groups) for (const key of group.keys) references.set(key, (references.get(key) ?? 0) + 1);
  for (const group of groups) {
    const own = files.filter(file => (group.keys.has(file.name) && references.get(file.name) === 1)
      || file.name.startsWith(`native-decoded-${group.target.id}-`));
    const shared = files.filter(file => group.keys.has(file.name) && references.get(file.name) > 1);
    group.cachedBytes = own.reduce((sum, file) => sum + file.size, 0);
    group.sharedBytes = shared.reduce((sum, file) => sum + file.size, 0);
    group.clearNames = own.map(file => file.name);
  }
  return groups;
}

export function loadedVehicleIds(registry, files, selectedId) {
  const ids = new Set(files.map(file => /^native-decoded-([a-z0-9_]+)-(?:hq|base)\.[a-f0-9]{16}\.bin$/.exec(file.name)?.[1]).filter(id => id && registry.targets[id]));
  if (registry.targets[selectedId]) ids.add(selectedId);
  return ids;
}
