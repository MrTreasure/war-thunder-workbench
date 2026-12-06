export const radarIcons = {
  medium: 'gnd_medium_tank_radar', heavy: 'gnd_heavy_tank_radar', light: 'gnd_light_tank_radar',
  spaa: 'gnd_spaa_radar', destroyer: 'gnd_tank_destroyer_radar', ground: 'gnd_tracked_radar',
  fighter: 'def_fighter_radar', bomber: 'def_bomber_radar', assault: 'def_assault_radar',
  helicopter: 'objective_helicopter', drone: 'objective_ucav',
};

export function shortVehicleName(full, hangar) {
  const name = hangar || full;
  if (hangar && full.startsWith(`${hangar} `) && /^(?:\((?:19|20)\d{2}\)|CAN)$/.test(full.slice(hangar.length + 1))) return full;
  return name.replace(/\s*[（(]([^）()]*)[）)]/g, (group, qualifier) => {
    if (qualifier.startsWith('富士教导团')) return ' (富士)';
    return /教导团|装甲师|中队|训练科目|武器站|武器系统|防空反坦克系统|pre.production|squadron|regiment|training/i.test(qualifier) ? '' : group;
  }).replace(/\s{2,}/g, ' ').trim() || full;
}

export function readGameStrings(contents) {
  const rows = contents.replace(/^\uFEFF/, '').matchAll(/(?:^|;)(?:"((?:[^"]|"")*)"|([^;\r\n]*))(\r?\n|(?=;|$))/gm);
  const result = new Map();
  let row = [], chinese = 10;
  const clean = text => text?.replaceAll('""', '"').replace(/[\u200B\uFEFF]/g, '').replace(/\s+/g, ' ').trim() || '';
  for (const [, escaped, plain, ending] of rows) {
    row.push(escaped ?? plain);
    if (!ending) continue;
    if (row[0]?.startsWith('<ID|')) chinese = row.indexOf('<Chinese>');
    else if (row[0] && row[1] && chinese > 0) result.set(row[0].toLowerCase(), {en: clean(row[1]), zh: clean(row[chinese])});
    row = [];
  }
  if (row[0] && row[1] && chinese > 0) result.set(row[0].toLowerCase(), {en: clean(row[1]), zh: clean(row[chinese])});
  return result;
}

export function vehicleInfo(id, units, localized, roles, air = false) {
  const key = String(id ?? '').toLowerCase().split('/').at(-1);
  if (!key) return {name: '', short: '', icon: air ? 'fighter' : 'ground'};
  const name = [`${key}_0`, `${key}_shop`, `${key}_1`, key].map(entry => units.get(entry)).find(Boolean);
  const unitClass = units.get(`${key}_2`)?.en.toLowerCase() || '';
  const role = roles.get(key);
  let icon;
  if (/^ucav_|^uav_/.test(key)) icon = 'drone';
  else if (role === 'helicopter') icon = 'helicopter';
  else if (air) icon = role === 'bomber' ? 'bomber' : role === 'assault' ? 'assault' : 'fighter';
  else if (/spaa|sam|anti.air/.test(unitClass)) icon = 'spaa';
  else if (/spg|tank destroyer/.test(unitClass)) icon = 'destroyer';
  else if (/light tank/.test(unitClass)) icon = 'light';
  else if (/heavy tank/.test(unitClass)) icon = 'heavy';
  else if (/mbt|medium tank/.test(unitClass)) icon = 'medium';
  else icon = 'ground';
  const full = name?.zh || localized[key]?.nameZhCN || name?.en || localized[key]?.nameEn || '';
  const hangar = units.get(`${key}_shop`);
  return {name: full, short: shortVehicleName(full, hangar?.zh || localized[key]?.nameZhCN || hangar?.en), icon};
}

export function weaponName(id, strings) {
  const key = typeof id === 'string' ? id.toLowerCase() : '';
  if (!key) return '';
  const value = [key, `weapons/${key}`, `${key}/name`, `bullets/${key}`].map(entry => strings.get(entry)).find(Boolean);
  return value?.zh || value?.en || '';
}
