export const GAP_MS = 1800;
export const CONTACT_PULSE_MS = 2200;
export const SHOT_PULSE_MS = 1150;
export const PROJECTILE_TAIL_MS = 1400;
const PROJECTILE_HOLD_MS = 350;
const ESTIMATED_LINE_HOLD_MS = 2300;
export const PROJECTILE_ICON_FILES = Object.freeze({
  projectile_rocket:'weap_missile.svg',projectile_tandem:'atgm_tandem.avif',
  shell_ap:'ap_tank.avif',shell_apc:'apc_tank.avif',shell_apbc:'apbc_tank.avif',shell_apcbc:'apcbc_tank.avif',
  shell_apcr:'apcr_tank.avif',shell_apds:'apds_tank.avif',shell_apdsfs:'apdsfs_tank.avif',
  shell_aphe:'aphe_tank.avif',shell_aphebc:'aphebc_tank.avif',shell_he_frag:'he_frag_tank.avif',
  shell_he_frag_base_fuse:'he_frag_base_fuse_tank.avif',shell_heat:'heat_tank.avif',shell_heat_fs:'heat_fs_tank.avif',
  shell_hesh:'hesh_tank.avif',shell_sap:'sap_tank.avif',shell_sapbc:'sapbc_tank.avif',shell_shrapnel:'shrapnel_tank.avif',
});

export function lowerBound(points, time) {
  let low = 0, high = points.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (points[mid][0] < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function revealedKillCount(events, time) {
  let low = 0, high = events.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (events[middle].time <= time) low = middle + 1;
    else high = middle;
  }
  return low;
}

const AIR_ICONS = new Set(['assault','bomber','fighter','helicopter','drone','air']);
export const COMBAT_LABELS = Object.freeze({kill:'击毁',airKill:'击落',critical:'重创',fire:'点燃',severe:'严重损伤',double:'双杀'});
export const BATTLE_FILTER_OPTIONS = Object.freeze({...COMBAT_LABELS,multi:'三杀及以上',award:'其他战斗奖励'});
const COMBAT_AWARDS = Object.freeze({
  defender_tank:['战车救星',true],defender_ground:['地面部队救星',false],
  global_avenge_self:['以眼还眼',false],global_avenge_friendly:['同仇敌忾',false],
  tank_sniper_shot:['百步穿杨',false],tank_die_hard:['铜墙铁壁',false],
  tank_marked_enemy_destroyed_by_ally:['战场引导',true],global_destroy_enemy_marked_by_ally:['密接支援',true],
  global_kills_without_death:['势不可挡',true],
});

export function isCombatAward(event) {
  return ['double','multi','award'].includes(event.kind);
}

export function combatLabel(event) {
  if (event.kind === 'multi') return `${event.count} 连杀`;
  if (event.kind === 'award' && Object.hasOwn(COMBAT_AWARDS,event.award)) {
    return `${COMBAT_AWARDS[event.award][0]}${event.count > 1 ? ` ×${event.count}` : ''}`;
  }
  return COMBAT_LABELS[event.kind];
}

function validAward(event) {
  if (event.victim !== null || event.victimCard !== null || event.attackerCard !== null) return false;
  const countValid = Number.isSafeInteger(event.count) && event.count >= 1 && event.count <= 1000;
  if (event.kind === 'award') {
    return Object.hasOwn(COMBAT_AWARDS,event.award) && (COMBAT_AWARDS[event.award][1] ? countValid : event.count === undefined);
  }
  return event.award === undefined && (event.kind === 'double' ? event.count === undefined : countValid && event.count >= 3);
}

export function orderedBattleEvents(match, tracks) {
  const kills = match.kills.map((event,index)=>{
    const air = tracks.get(event.to)?.air ?? AIR_ICONS.has(match.vehicleCards[event.victimCard]?.icon);
    return {...event,kind:air ? 'airKill' : 'kill',key:`kill:${index}`};
  });
  const combat = match.combat.map((event,index)=>({...event,key:`combat:${index}`}));
  return [...kills,...combat].sort((first,second)=>first.time-second.time);
}

export function battleEventMatches(event, kinds) {
  return kinds.has(event.kind);
}

export function battleEventIndex(events) {
  const groups = new Map(Object.keys(BATTLE_FILTER_OPTIONS).map(kind=>[kind,[]]));
  for (const event of events) groups.get(event.kind)?.push(event);
  return groups;
}

export function revealedBattleEventCount(groups, kinds, time) {
  let count = 0;
  for (const kind of kinds) count += revealedKillCount(groups.get(kind) ?? [],time);
  return count;
}

export function playerTrailWindow(time, duration, player, followedPlayer, wholeMatch) {
  if (followedPlayer < 0) return [Math.max(0,time-30_000),time];
  return player === followedPlayer ? [0,wholeMatch ? duration : time] : null;
}

export function trailSegments(points, samplingMs = 160) {
  const segments = [];
  let segment, previous;
  for (const point of points) {
    if (!previous || point[0]-previous[0]>GAP_MS) {
      if (segment && segment.at(-1)!==previous) segment.push(previous);
      segment = [point]; segments.push(segment);
    } else if (point[0]-segment.at(-1)[0]>=samplingMs) segment.push(point);
    previous = point;
  }
  if (segment && segment.at(-1)!==previous) segment.push(previous);
  return segments;
}

export function activeShotsAt(events,time) {
  return events.slice(revealedKillCount(events,time-SHOT_PULSE_MS),revealedKillCount(events,time));
}

export function verifiedHitLocations(match, tracks) {
  const hits = new Map();
  for (const event of [...match.kills,...match.combat]) {
    const victim = tracks.get(event.to);
    if (!victim || victim.player !== event.victim || ![1,2].includes(victim.team) ||
      match.players[event.killer]?.team !== 3-victim.team) continue;
    const point = killPositionAt(victim,event.time);
    if (point) hits.set(`${event.time}/${victim.id}`,{time:event.time,track:victim.id,point});
  }
  return [...hits.values()].sort((first,second)=>first.time-second.time);
}

export function verifiedDamageLinks(combat, tracks) {
  return combat.flatMap((event,index)=>{
    if (!['critical','fire','severe'].includes(event.kind)) return [];
    const attacker=tracks.get(event.from), victim=tracks.get(event.to);
    if (!attacker || !victim || attacker.player!==event.killer || victim.player!==event.victim ||
      ![1,2].includes(attacker.team) || victim.team!==3-attacker.team) return [];
    const source=killPositionAt(attacker,event.time), target=killPositionAt(victim,event.time);
    return source && target ? [{time:event.time,key:`combat:${index}`,attacker:event.killer,victim:event.victim,source,target}] : [];
  });
}

export function matchesFireFocus(track, focusedPlayer, onlyFocused) {
  return !onlyFocused || focusedPlayer < 0 || track?.player === focusedPlayer;
}

export function projectileDirection(projectile, followedPlayer) {
  if (followedPlayer < 0) return 'other';
  if (projectile.shooter === followedPlayer) return 'outgoing';
  if (projectile.target === followedPlayer) return 'incoming';
  if (projectile.passes.some(pass=>pass.player===followedPlayer)) return 'near';
  return 'other';
}

export function projectilesForFocus(projectiles, followedPlayer, onlyFocused) {
  return onlyFocused && followedPlayer >= 0 ? projectiles.filter(projectile=>projectileDirection(projectile,followedPlayer)!=='other') : projectiles;
}

export function projectileCue(projectile,followedPlayer) {
  const {points,kind,passes}=projectile;
  const end=points.at(-1)[0];
  if (kind==='estimated') return Math.floor((points[0][0]+end)/2);
  return passes.find(pass=>pass.player===followedPlayer)?.time ?? Math.min(points[0][0]+350,end);
}

export function projectileHeading(from,to) {
  const changeX=to[1]-from[1], changeY=to[2]-from[2];
  return changeX || changeY ? Math.atan2(changeY,changeX)+Math.PI/2 : null;
}

export function projectileMarkerIcon(icons, icon, kind) {
  if (icon && Object.hasOwn(icons,icon)) return icon;
  return kind==='estimated' && Object.hasOwn(icons,'shell_ap') ? 'shell_ap' : null;
}

export function activeProjectileTrails(projectiles,time,followedPlayer = -1) {
  const trails = [];
  for (const projectile of projectiles) {
    const {points,kind,icon}=projectile;
    if (points[0][0] > time) break;
    const end=points.at(-1)[0];
    const hold=kind==='estimated' ? ESTIMATED_LINE_HOLD_MS : PROJECTILE_HOLD_MS;
    if (time>=end+hold) continue;
    const now=Math.min(time,end);
    const right=lowerBound(points,now);
    const next=points[right];
    const interpolated=next[0]!==now;
    const start=kind==='estimated' ? 0 : Math.min(right-(interpolated ? 1 : 0),lowerBound(points,now-PROJECTILE_TAIL_MS));
    const visible=points.slice(start,right+(interpolated ? 0 : 1));
    if (interpolated) {
      const previous=points[right-1];
      const fraction=(now-previous[0])/(next[0]-previous[0]);
      visible.push([now,previous[1]+(next[1]-previous[1])*fraction,previous[2]+(next[2]-previous[2])*fraction]);
    }
    const tip=visible.at(-1);
    const displaced=point=>point[1]!==tip[1] || point[2]!==tip[2];
    const previous=visible.findLast(displaced);
    const following=previous ? null : points.slice(right).find(displaced);
    const angle=previous ? projectileHeading(previous,tip) : following ? projectileHeading(tip,following) : null;
    const direction=projectileDirection(projectile,followedPlayer);
    const opacity=Math.min(1,(end+hold-time)/(kind==='estimated' ? 850 : hold));
    const origin=projectile.damageIndex===undefined ? {killIndex:projectile.killIndex} : {damageIndex:projectile.damageIndex};
    trails.push({points:visible,angle,opacity,direction,kind,icon,...(kind==='estimated' ? origin : {})});
  }
  return trails;
}

export function positionAt(track, time, allowDeath = false) {
  if (!track || (track.end !== null && (time > track.end || (!allowDeath && time === track.end)))) return null;
  const { points } = track;
  const index = lowerBound(points, time);
  const next = points[index], previous = points[index - 1];
  if (next?.[0] === time) return next;
  if (!previous || time - previous[0] > GAP_MS) return null;
  if (!next) return previous;
  if (next[0] - previous[0] > GAP_MS) return null;
  const ratio = (time - previous[0]) / (next[0] - previous[0]);
  return [time, previous[1] + (next[1] - previous[1]) * ratio, previous[2] + (next[2] - previous[2]) * ratio];
}

export function killPositionAt(track, time) {
  const point = positionAt(track, time, true);
  return point && point[1] >= 0 && point[1] <= 1 && point[2] >= 0 && point[2] <= 1 ? point : null;
}

export function firstDeployment(tracks) {
  const time = Math.min(...tracks.filter(track => !track.air && track.points.length).map(track => track.points[0][0]));
  return Number.isFinite(time) ? time : null;
}

export function playerSorties(tracks, player) {
  const grouped = new Map();
  for (const track of tracks.filter(track => track.player === player).sort((first,second) => first.points[0][0] - second.points[0][0])) {
    const sortie = grouped.get(track.card) ?? {card:track.card,count:0};
    sortie.count++;
    grouped.set(track.card,sortie);
  }
  return [...grouped.values()];
}

export function mapDeathPoints(kills, tracks) {
  return kills.flatMap((event,index)=>{
    const target = killPositionAt(tracks.get(event.to),event.time);
    return target ? [{event,index,target,source:killPositionAt(tracks.get(event.from),event.time)}] : [];
  });
}

export function teamColorIndex(team, viewerTeam) {
  if (team !== 1 && team !== 2) return 0;
  if (viewerTeam === 1 || viewerTeam === 2) return team === viewerTeam ? 1 : 2;
  return team === 1 ? 4 : 2;
}

export function findPlayerSlot(players, name) {
  const exact = name?.trim().toLowerCase();
  if (!exact) return null;
  const candidates = Object.entries(players).filter(([, player]) => player.name.toLowerCase() === exact);
  return candidates.length === 1 ? Number(candidates[0][0]) : null;
}

export function replayStatsNickname(player) {
  const name = player?.name;
  if (player?.statsQueryable !== true || typeof name !== 'string' || name.length > 80 ||
    Array.from(name.trim()).length < 2 || /^玩家 #\d+$/u.test(name) || /\p{Cc}/u.test(name)) return null;
  return name;
}

export function captureStateAt(events, time) {
  const latest = new Map();
  for (const event of events) {
    if (event.time > time) break;
    latest.set(event.point,event);
  }
  return latest;
}

export function activeContactsAt(events, time, viewerTeam, tracks) {
  const result = new Set();
  for (let index = revealedKillCount(events,time)-1; index >= 0 && events[index].time > time-CONTACT_PULSE_MS; index--) {
    for (const id of events[index].pair) if (viewerTeam === 0 || tracks.get(id)?.team !== viewerTeam) result.add(id);
  }
  return result;
}

export function trackColorIndex(track, followedPlayer, viewerTeam) {
  return followedPlayer >= 0 && track.player === followedPlayer ? 3 : teamColorIndex(track.team, viewerTeam);
}

export function timeText(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export const FINAL_FIELDS = ['score','airKills','groundKills','assists','captures','deaths'];
export const SCORE_GLYPHS = {score:'\u2510',airKills:'\u25ad',groundKills:'\u25ae',assists:'\u25b1',captures:'\u25b3',deaths:'\u25b4'};
export const MAP_INK = ['#e4e8e1','#527aff','#ff5a52','#dda339','#527aff'];

export function verifyMatches(data, maps, icons, local = false, { allowMissingFinal = false } = {}) {
  const expected = local ? 1 : 2;
  if (data?.version !== 16 || !Array.isArray(data.matches) || data.matches.length !== expected) throw Error('录像包格式不匹配');
  if (new Set(data.matches.map(match => match.map)).size !== expected) throw Error('录像地图重复');
  if (new Set(data.matches.map(match => match.session)).size !== expected) throw Error('录像场次重复');
  for (const match of data.matches) {
    if (!/^[a-f0-9]{16}$/.test(match.session)) throw Error('录像标识不有效');
    if (!Object.hasOwn(maps, match.map) || !Number.isSafeInteger(match.duration) || match.duration < 1 || match.duration > 7_200_000 || !Number.isSafeInteger(match.parts) || match.parts < 2)
      throw Error('无法匹配录像任务布局');
    if (!Array.isArray(match.tracks) || !match.tracks.length || match.tracks.length > 256 || !Array.isArray(match.kills) || match.kills.length > 1200)
      throw Error('录像数据不完整');
    const players = Object.entries(match.players ?? {});
    if (!players.length || players.length > 256 || players.some(([slot, player]) => !/^\d{1,3}$/.test(slot) || Number(slot) > 255 || ![1,2].includes(player?.team) || typeof player.name !== 'string' || !player.name.trim() || player.name.length > 80 || /[\r\n\0]/.test(player.name))) throw Error('录像玩家记录不有效');
    if (!(local && allowMissingFinal && match.final === null) && (Object.keys(match.final ?? {}).length !== players.length || players.some(([slot]) => {
      const row = match.final[slot];
      return !row || Object.keys(row).length !== FINAL_FIELDS.length || FINAL_FIELDS.some(field => !Number.isSafeInteger(row[field]) || row[field] < 0);
    }))) throw Error('最终战绩不完整');
    if (match.viewer !== null && (!Number.isInteger(match.viewer) || !Object.hasOwn(match.players,match.viewer))) throw Error('视角玩家不在本局名单内');
    if (!Array.isArray(match.spawnTeams) || match.spawnTeams.length !== 2 ||
        (!(match.spawnTeams.includes(1) && match.spawnTeams.includes(2)) && !(local && match.spawnTeams.every(team => team === 0)))) throw Error('出生点归属不有效');
    if (!Array.isArray(match.vehicleCards) || match.vehicleCards.length > 256 || match.vehicleCards.some(card =>
      !card || typeof card.name !== 'string' || !card.name.trim() || card.name.length > 128 || !Object.hasOwn(icons,card.icon) ||
      [card.country,card.category,card.rank].some(value => value !== null && (typeof value !== 'string' || !value.trim() || value.length > 32)) ||
      (card.br !== null && (!Number.isFinite(card.br) || card.br < 1 || card.br > 20)) ||
      (card.image !== null && (typeof card.image !== 'string' || !/^https:\/\/static\.encyclopedia\.warthunder\.com\/images\/[a-z0-9_%-]+\.png$/i.test(card.image)))
    )) throw Error('对战载具卡片不有效');
    const ids = new Set();
    for (const track of match.tracks) {
      if (!/^u[0-9]+$/.test(track.id) || ids.has(track.id) || !Number.isSafeInteger(track.player) || match.players[track.player]?.team !== track.team || typeof track.air !== 'boolean' || !Object.hasOwn(icons,track.icon) || [track.model,track.short].some(name => typeof name !== 'string' || !name || name.length > 128) || !Array.isArray(track.points) || !track.points.length || track.points.length > 25_000)
        throw Error('录像载具记录不有效');
      const card = match.vehicleCards[track.card];
      if (!Number.isSafeInteger(track.card) || !card || card.name !== track.model || card.icon !== track.icon) throw Error('出击载具卡片不匹配');
      ids.add(track.id);
      if (track.end !== null && (!Number.isSafeInteger(track.end) || track.end < track.points[0][0] || track.end > match.duration)) throw Error('载具结束时间不有效');
      let previous = -1;
      for (const point of track.points) {
        if (point.length !== 3 || !Number.isSafeInteger(point[0]) || point[0] <= previous || point[0] > match.duration || (track.end !== null && point[0] > track.end) || !point.slice(1).every(value => Number.isFinite(value) && Math.abs(value) <= 32)) throw Error('录像坐标不有效');
        previous = point[0];
      }
    }
    if (!Array.isArray(match.projectiles) || match.projectiles.length > 600) throw Error('录像弹道不完整');
    let lastLaunch = -1;
    const estimatedEvents = new Set(), estimatedShots = new Set();
    for (const projectile of match.projectiles) {
      if (!projectile || typeof projectile !== 'object') throw Error('录像弹道不完整');
      const {points,shooter,target,kind,icon,passes,killIndex,damageIndex} = projectile;
      const damage=damageIndex!==undefined;
      if (damage ? kind!=='estimated' || icon!==null : typeof icon!=='string' || !Object.hasOwn(PROJECTILE_ICON_FILES,icon) || !Object.hasOwn(icons,icon) || !icon.startsWith(kind==='estimated' ? 'shell_' : 'projectile_')) throw Error('录像弹道图标不有效');
      if ([shooter,target].some(slot=>slot!==null&&(!Number.isSafeInteger(slot)||!Object.hasOwn(match.players,slot))) ||
        (target!==null&&(shooter===null||match.players[shooter].team===match.players[target].team))) throw Error('录像弹道归属不有效');
      if (!Array.isArray(points) || (kind==='estimated' ? points.length!==2 : kind!=='sampled' || points.length<5 || points.length>3000)) throw Error('录像弹道不完整');
      let previous = null;
      for (const point of points) {
        if (!Array.isArray(point) || point.length !== 3 || !Number.isSafeInteger(point[0]) || point[0] < 0 || point[0] > match.duration ||
          !point.slice(1).every(value=>Number.isFinite(value) && Math.abs(value)<=32) ||
          (previous && (point[0]<=previous[0] || point[0]-previous[0]>(kind==='sampled' ? 65 : 2000)))) throw Error('录像弹道坐标不有效');
        previous = point;
      }
      if (points[0][0]<lastLaunch) throw Error('录像弹道顺序不有效');
      lastLaunch = points[0][0];
      const end=points.at(-1)[0];
      if (!Array.isArray(passes) || passes.length>players.length || passes.some(pass=>!Number.isSafeInteger(pass?.player) || !Object.hasOwn(match.players,pass.player) || shooter===null || match.players[pass.player].team===match.players[shooter].team || pass.player===target || !Number.isSafeInteger(pass.time) || pass.time<=lastLaunch || pass.time>=end) || new Set(passes.map(pass=>pass.player)).size!==passes.length) throw Error('录像近掠数据不有效');
      if (kind==='estimated') {
        const eventIndex=damage ? damageIndex : killIndex;
        const event=Number.isSafeInteger(eventIndex) && eventIndex>=0 ? (damage ? match.combat?.[eventIndex] : match.kills[eventIndex]) : undefined;
        const eventKey=`${damage ? 'combat' : 'kill'}:${eventIndex}`;
        const shotKey=`${event?.from}/${lastLaunch}`;
        if (!event?.from || !event.to || target===null || event.killer!==shooter || event.victim!==target || event.time!==end || passes.length || estimatedEvents.has(eventKey) || estimatedShots.has(shotKey) ||
          (damage && (killIndex!==undefined || !['critical','severe'].includes(event.kind) || !match.shots?.some(shot=>shot.track===event.from && shot.time===lastLaunch)))) throw Error('估算炮线来源不有效');
        estimatedEvents.add(eventKey); estimatedShots.add(shotKey);
      } else if (killIndex!==undefined) throw Error('录像弹道来源不有效');
    }
    if (firstDeployment(match.tracks) === null) throw Error('录像缺少地面载具进场时间');
    let lastEvent = -1;
    for (const event of match.kills) {
      if (!Number.isSafeInteger(event.time) || event.time < 0 || event.time < lastEvent || event.time > match.duration || [event.from,event.to].some(id => id !== null && !ids.has(id)) || [event.killer,event.victim].some(player => !Number.isInteger(player) || (player !== -1 && !Object.hasOwn(match.players,player))) || [event.attackerCard,event.victimCard].some(index => index !== null && (!Number.isInteger(index) || !match.vehicleCards[index])) || typeof event.weapon !== 'string' || event.weapon.length > 160) throw Error('击杀记录不有效');
      lastEvent = event.time;
    }
    const byId = new Map(match.tracks.map(track=>[track.id,track]));
    for (const [events,limit,validate] of [
      [match.contacts,8000,event=>Array.isArray(event.pair) && event.pair.length === 2 && event.pair.every(id=>ids.has(id)) && byId.get(event.pair[0]).team !== byId.get(event.pair[1]).team],
      [match.captures,1024,event=>/^[ABC]$/.test(event.point) && [1,2].includes(event.team)],
      [match.shots,4000,event=>ids.has(event.track) && !byId.get(event.track).air && killPositionAt(byId.get(event.track),event.time)!==null],
      [match.combat,4000,event=>Number.isInteger(event.killer) && Object.hasOwn(match.players,event.killer) &&
        [event.attackerCard,event.victimCard].every(index=>index === null || (Number.isInteger(index) && match.vehicleCards[index])) && event.weapon === '' &&
        (isCombatAward(event) ? event.from === undefined && event.to === undefined && validAward(event) : ['critical','fire','severe'].includes(event.kind) &&
          Number.isInteger(event.victim) && Object.hasOwn(match.players,event.victim) && match.players[event.killer].team !== match.players[event.victim].team &&
          (event.from === null || byId.get(event.from)?.player === event.killer) &&
          (event.to === null || byId.get(event.to)?.player === event.victim))],
    ]) {
      if (!Array.isArray(events) || events.length > limit) throw Error('战场事件不完整');
      let previous = -1;
      for (const event of events) {
        if (!Number.isSafeInteger(event?.time) || event.time < 0 || event.time < previous || event.time > match.duration || !validate(event)) throw Error('战场事件不有效');
        previous = event.time;
      }
    }
  }
  return data.matches;
}
