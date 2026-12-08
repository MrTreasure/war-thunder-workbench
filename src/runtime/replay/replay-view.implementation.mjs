import { worldToMap } from '../../ground-map-projection.ts';
import { killPositionAt } from './replay-model.implementation.mjs';
import { estimateDamageGunLines, estimateGunLines, movingPose } from './reconstruction.mjs';

const modelKey = value => typeof value === 'string' ? value.toLowerCase().split('/').at(-1) : '';

function battleDetails(replay, fixture, trackByKey, player) {
  const tracksByUID = new Map(), tracksByPlayer = new Map();
  for (const track of replay.tracks) {
    if (!trackByKey.has(track.key) || !track.points.length) continue;
    for (const [table, key] of [[tracksByUID, track.uid], [tracksByPlayer, track.slot]]) {
      if (!table.has(key)) table.set(key, []);
      table.get(key).push(track);
    }
  }
  function active(tracks, time, filter = () => true) {
    const selected = (tracks ?? []).filter(track => filter(track) && time >= track.points[0].Time &&
      time <= (track.end ?? track.points.at(-1).Time));
    return selected.length === 1 ? selected[0] : null;
  }
  const teamOf = track => replay.players[track?.slot]?.team;
  const byTime = (first, second) => first.time - second.time;
  const contacts = new Map(), shots = new Map(), captures = new Map(), combat = new Map();
  for (const event of replay.events ?? []) {
    const { time, kind, first, second, award, count, model } = event;
    if (time > replay.duration) continue;
    const slot = player(event.player);
    if (kind === 'contact') {
      const source = active(tracksByUID.get(first), time), target = active(tracksByUID.get(second), time);
      if (!source || !target || teamOf(source) === teamOf(target)) continue;
      const pair = [trackByKey.get(source.key).id, trackByKey.get(target.key).id].sort();
      contacts.set(`${time}/${pair.join('/')}`, { time, pair });
    } else if (slot === -1) continue;
    else if (kind === 'shot') {
      const track = active(tracksByPlayer.get(slot), time, value => value.uid === first && !value.air);
      if (!track) continue;
      const display = trackByKey.get(track.key);
      if (killPositionAt(display, time)) shots.set(`${time}/${track.key}`, { time, track: track.key, id: display.id });
    } else if (kind === 'capture') {
      const vehicle = active(tracksByPlayer.get(slot), time, value => !value.air);
      const position = vehicle && movingPose(vehicle,time,160);
      const marks = fixture.mapMarks?.filter(mark => mark.kind === 'capture' && /^[ABC]$/u.test(mark.icon)) ?? [];
      if (!position || !fixture.spanMeters) continue;
      const projected = worldToMap(fixture.bounds,[position.X,position.Z]);
      const [width, height] = fixture.spanMeters;
      const nearby = marks.map(mark => ({ mark, distance: Math.hypot((mark.x-projected.x)*width, (mark.y-projected.y)*height) }))
        .filter(candidate => candidate.distance <= 40);
      if (nearby.length !== 1 || nearby[0].distance > 15) continue;
      const point = nearby[0].mark.icon, team = replay.players[slot].team;
      const key = `${time}/${point}`, previous = captures.get(key);
      if (!captures.has(key)) captures.set(key, { time, point, team });
      else if (previous?.team !== team) captures.set(key, null);
    } else if (['double','multi','award'].includes(kind)) {
      const key = `${time}/${slot}/${kind}/${kind === 'award' ? award : count ?? ''}`;
      if (!combat.has(key)) combat.set(key, { kind, time, killer: slot, victim: null, attackerCard: null, victimCard: null, weapon: '',
        ...(kind === 'award' ? { award } : { awardKey: award }), ...(count ? { count } : {}) });
    } else {
      const from = active(tracksByPlayer.get(slot), time, value => (first === 0x7ff || value.uid === first) && modelKey(value.model) === modelKey(model));
      const to = active(tracksByUID.get(second), time);
      if (!from || !to || teamOf(from) === teamOf(to)) continue;
      const source = trackByKey.get(from.key), target = trackByKey.get(to.key);
      combat.set(`${time}/${kind}/${source.id}/${target.id}`, { kind, time, killer: source.player, victim: target.player,
        from: source.id, to: target.id, attackerCard: source.card, victimCard: target.card, weapon: '', rawFrom: from.key, rawTo: to.key });
    }
  }
  const shotRows = [...shots.values()].sort(byTime).slice(0,4000);
  const damage = [];
  const events = [...combat.values()].sort(byTime).slice(0,4000).map(({rawFrom,rawTo,...event}, damageIndex) => {
    if (rawFrom && rawTo) damage.push({ kind:event.kind, from:rawFrom, to:rawTo, time:event.time, damageIndex });
    return event;
  });
  return { combat: events, damage, shotRows, shots: shotRows.map(({ time,id }) => ({time,track:id})),
    contacts:[...contacts.values()].sort(byTime).slice(0,8000), captures:[...captures.values()].filter(Boolean).sort(byTime).slice(0,1024) };
}

export function browserReplayMatch(replay, fixture) {
  if (replay.session !== fixture.session || replay.mission !== fixture.mission || replay.level !== fixture.level ||
      replay.partCount !== (fixture.hashes?.length ?? fixture.partCount) || replay.hasResults !== true)
    throw Error('本机录像与已核对的任务布局不匹配。');

  const vehicleCards = [], cardIndices = new Map(), trackByKey = new Map(), tracks = [];
  const player = slot => Number.isInteger(slot) && Object.hasOwn(replay.players,slot) ? slot : -1;
  function cardFor(model, air) {
    const key = modelKey(model);
    if (!key) return null;
    const vehicle = Object.hasOwn(fixture.vehicles,key) ? fixture.vehicles[key] : null;
    const identity = vehicle ? key : air ? '/air' : '/ground';
    if (cardIndices.has(identity)) return cardIndices.get(identity);
    const card = vehicle?.card ?? {name:air ? '未识别飞机' : '未识别载具',icon:air ? 'fighter' : 'ground',country:null,category:null,rank:null,br:null,image:null};
    const index = vehicleCards.push(card) - 1;
    cardIndices.set(identity,index);
    return index;
  }

  for (const track of replay.tracks) {
    const slot = player(track.slot);
    if (slot === -1 || typeof track.air !== 'boolean') continue;
    const end = track.end ?? null;
    const points = [];
    const rawPoints = track.points.filter(point => point.Time <= (end ?? replay.duration));
    for (const [index, point] of rawPoints.entries()) {
      if (index !== rawPoints.length - 1 && points.length && point.Time - points.at(-1)[0] < 240 && rawPoints[index + 1].Time - point.Time <= 1800) continue;
      const {x,y} = worldToMap(fixture.bounds,[point.X,point.Z]);
      if (![x,y].every(value=>Number.isFinite(value) && (track.air ? Math.abs(value) <= 32 : value >= 0 && value <= 1))) continue;
      points.push([point.Time,Math.round(x*100000)/100000,Math.round(y*100000)/100000]);
    }
    const card = cardFor(track.model,track.air);
    if (!points.length || card === null) continue;
    const id = `u${tracks.length + 1}`;
    const { name:model, icon } = vehicleCards[card];
    const short = Object.hasOwn(fixture.vehicles,modelKey(track.model)) ? fixture.vehicles[modelKey(track.model)].short : model;
    const normalized = { id,player:slot,team:replay.players[slot].team,model,short,icon,card,air:track.air,end,points };
    trackByKey.set(track.key,normalized);
    tracks.push(normalized);
  }

  const kills = (replay.kills ?? []).map(event=>{
    const source = trackByKey.get(event.from), target = trackByKey.get(event.to);
    const weapon = typeof event.weapon === 'string' && Object.hasOwn(fixture.weapons,event.weapon.toLowerCase()) ? fixture.weapons[event.weapon.toLowerCase()] : '';
    return {time:event.time,killer:player(event.killer),victim:player(event.victim),
      from:source?.id ?? null,to:target?.id ?? null,
      attackerCard:source?.card ?? cardFor(event.model,false),victimCard:target?.card ?? cardFor(event.targetModel,false),weapon};
  });
  const { combat, contacts, captures, shots, shotRows, damage } = battleDetails(replay,fixture,trackByKey,player);
  const rounds = new Map(Object.entries(fixture.rounds ?? {}));
  const permitted = { ...replay, kills: (replay.kills ?? []).map(event => ({ ...event,
    from: trackByKey.has(event.from) ? event.from : null, to: trackByKey.has(event.to) ? event.to : null })) };
  const projectiles = [...estimateGunLines(permitted,shotRows,rounds).filter(item => fixture.icons?.[item.icon]),
    ...estimateDamageGunLines(permitted,shotRows,rounds,damage,[])].map(item => ({ ...item,
    points: item.points.map(([time,x,z]) => {
      const point = worldToMap(fixture.bounds,[x,z]);
      return [time,point.x,point.y];
    }),
  })).filter(item => item.points.every(point => point.slice(1).every(value => Number.isFinite(value) && Math.abs(value) <= 32)))
    .sort((first,second) => first.points[0][0]-second.points[0][0]).slice(0,600);
  const viewer = player(fixture.viewer);
  return { map:fixture.map, session:replay.session, viewer:viewer === -1 ? null : viewer, selfTeam:fixture.selfTeam, spawnTeams:fixture.spawnTeams,
    duration:replay.duration, parts:replay.partCount, players:replay.players, final:replay.final, vehicleCards, tracks, kills,
    combat, contacts, captures, shots, projectiles };
}

export function matchOfficialReplay(replay, manifest, catalogue) {
  const layout = Object.hasOwn(catalogue.layouts, replay.mission) && catalogue.layouts[replay.mission];
  if (!layout || layout.level !== replay.level) throw Error('这场对局的地图布局还未收录，可先查看官方录像。');
  const openings = [new Map(), new Map()];
  const ground = replay.tracks.filter(track => !track.air).sort((first, second) => first.points[0].Time - second.points[0].Time);
  const openingEnd = (ground[0]?.points[0].Time ?? 0) + 22_000;
  const marksBySide = [1, 2].map(team => layout.map.marks.filter(mark => mark.kind === 'spawn' && mark.team === team));
  const seen = new Set();
  for (const track of ground) {
    const point = track.points[0];
    if (point.Time > openingEnd) break;
    if (seen.has(track.slot) || !Object.hasOwn(replay.teams, track.slot)) continue;
    const { x, y } = worldToMap(layout.bounds, [point.X, point.Z]);
    const [first, second] = marksBySide.map(marks => Math.min(...marks.map(mark => Math.hypot(mark.x - x, mark.y - y))));
    const side = first < second ? 0 : 1;
    if (Math.min(first, second) >= .06 || Math.min(first, second) >= Math.max(first, second) * .35) continue;
    seen.add(track.slot);
    const team = replay.teams[track.slot];
    openings[side].set(team, (openings[side].get(team) ?? 0) + 1);
  }
  const spawnTeams = openings.map(votes => votes.size === 1 && [...votes.values()][0] >= 2 ? [...votes.keys()][0] : 0);
  const viewTeam = manifest.viewTeam ?? manifest.selfTeam;
  const viewerSlots = manifest.focusKey ? Object.entries(replay.players).filter(([, player]) =>
    player.focusKey === manifest.focusKey && player.team === viewTeam).map(([slot]) => Number(slot)) : [];
  const match = browserReplayMatch(replay, { ...layout, session: manifest.sessionIdHex, partCount: manifest.parts.length,
    mission: replay.mission, map: layout.id, weapons: catalogue.weapons, vehicles: catalogue.vehicles,
    mapMarks: layout.map.marks, spanMeters: layout.map.spanMeters, rounds: catalogue.rounds, icons: catalogue.icons,
    viewer: viewerSlots.length === 1 ? viewerSlots[0] : null,
    selfTeam: viewTeam, spawnTeams: spawnTeams.includes(1) && spawnTeams.includes(2) ? spawnTeams : [0, 0] });
  return { match, maps: { [layout.id]: layout.map }, fallbackImage: layout.fallbackImage };
}

