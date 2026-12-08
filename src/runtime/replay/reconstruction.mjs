import {PROJECTILE_ICON_FILES} from './replay-model.implementation.mjs';

const SHOT_PAIR_MS = 2000;
const POSE_TOLERANCE_MS = 80;
const EVENT_CLOCK_MARGIN_MS = 140;
const SAMPLED_LAUNCH_MARGIN_MS = 180;
export const NEAR_PASS_METERS = 40;
const PASS_CLEARANCE_METERS = 12;
const PASS_WINDOW_MS = 300;

function poseIndex(points,time) {
  let low=0, high=points.length;
  while (low<high) {
    const middle=(low+high)>>>1;
    if (points[middle].Time<time) low=middle+1;
    else high=middle;
  }
  return low;
}

function nearestPose(track,time,atDeath=false) {
  if (time<track.points[0]?.Time || (track.end != null && (atDeath ? time>track.end+POSE_TOLERANCE_MS : time>=track.end))) return null;
  const index=poseIndex(track.points,time);
  const previous=track.points[index-1], next=track.points[index];
  const point=!next || (previous && time-previous.Time<=next.Time-time) ? previous : next;
  return point && Math.abs(point.Time-time)<=POSE_TOLERANCE_MS ? point : null;
}

export function movingPose(track,time,maxGap = 240) {
  if (track.end != null && time>=track.end) return null;
  const index=poseIndex(track.points,time);
  const previous=track.points[index-1], next=track.points[index];
  if (next?.Time===time) return next;
  if (!previous || !next || next.Time-previous.Time>maxGap) return null;
  const fraction=(time-previous.Time)/(next.Time-previous.Time);
  return {X:previous.X+(next.X-previous.X)*fraction,Z:previous.Z+(next.Z-previous.Z)*fraction};
}

export function tankRounds(shells) {
  const rounds=new Map(), conflicts=new Set();
  for (const {id,type,muzzleSpeed,nativeParameters} of shells) {
    const name=(nativeParameters?.bulletName ?? id.split('@')[0]).toLowerCase();
    const family = /^([a-z0-9_]+)_tank$/u.exec(type)?.[1];
    const icon = `shell_${family?.startsWith('apds_fs_') ? 'apdsfs' : family?.startsWith('apds_') ? 'apds' : family}`;
    if (!Object.hasOwn(PROJECTILE_ICON_FILES,icon)) { conflicts.add(name); continue; }
    if (!Number.isFinite(muzzleSpeed) || muzzleSpeed<=0) continue;
    const existing=rounds.get(name);
    if (existing && existing.icon!==icon) conflicts.add(name);
    rounds.set(name,{icon,speed:Math.max(muzzleSpeed,existing?.speed??0)});
  }
  for (const name of conflicts) rounds.delete(name);
  return rounds;
}

export function sampledProjectileIcon(projectile,kills) {
  if (projectile.target===null || projectile.shooter===null) return 'projectile_rocket';
  const end=projectile.points.at(-1)[0];
  const linked=kills.filter(event=>event.killer===projectile.shooter && event.victim===projectile.target && event.time>=end && event.time<=end+90);
  return linked.length===1 && linked[0].weapon==='130mm_9m120_1' ? 'projectile_tandem' : 'projectile_rocket';
}

function indexShotTimes(shots) {
  const firingTimes=new Map();
  for (const shot of shots) {
    if (!firingTimes.has(shot.track)) firingTimes.set(shot.track,[]);
    firingTimes.get(shot.track).push(shot.time);
  }
  return firingTimes;
}

export function estimateGunLines(match,shots,rounds) {
  const tracks=new Map(match.tracks.map(track=>[track.key,track]));
  const firingTimes=indexShotTimes(shots);
  const proposals=[], uses=new Map();
  for (const [killIndex,event] of match.kills.entries()) {
    const {from,to,killer,victim,time,weapon}=event;
    const source=tracks.get(from), target=tracks.get(to), team=match.teams[killer];
    if (source?.air!==false || target?.air!==false || source.slot!==killer || target.slot!==victim || (team!==1 && team!==2) || match.teams[victim]!==3-team) continue;
    const candidates=firingTimes.get(from)?.filter(launch=>launch<time && time-launch<=SHOT_PAIR_MS);
    if (candidates?.length!==1) continue;
    const [launch]=candidates;
    const key=`${from}/${launch}`;
    uses.set(key,(uses.get(key)??0)+1);
    const round=rounds.get(weapon?.toLowerCase());
    const start=nearestPose(source,launch), end=nearestPose(target,time,true);
    if (!round || !start || !end) continue;
    const distance=Math.hypot(end.X-start.X,end.Z-start.Z);
    if (distance<12 || distance>round.speed*(time-launch+EVENT_CLOCK_MARGIN_MS)/1000) continue;
    proposals.push({key,line:{kind:'estimated',icon:round.icon,shooter:killer,target:victim,killIndex,passes:[],points:[[launch,start.X,start.Z],[time,end.X,end.Z]]}});
  }
  return proposals.filter(({key})=>uses.get(key)===1).map(({line})=>line);
}

export function estimateDamageGunLines(match,shots,rounds,reports,sampled) {
  const tracks=new Map(match.tracks.map(track=>[track.key,track]));
  const firingTimes=indexShotTimes(shots);
  const maxSpeed=Math.max(0,...Array.from(rounds.values(),round=>round.speed));
  const proposals=new Map();
  for (const {kind,from,to,time,damageIndex} of reports) {
    if (kind!=='critical' && kind!=='severe') continue;
    const source=tracks.get(from), target=tracks.get(to);
    if (source?.air!==false || target?.air!==false || ![1,2].includes(match.teams[source.slot]) || match.teams[target.slot]!==3-match.teams[source.slot]) continue;
    const launches=firingTimes.get(from) ?? [];
    const candidates=launches.filter(launch=>launch<time && time-launch<=SHOT_PAIR_MS);
    if (candidates.length!==1) continue;
    const [launch]=candidates;
    const competingKill=match.kills.some(event=>event.from===from && event.time>=launch && event.time-launch<=SHOT_PAIR_MS &&
      !launches.some(other=>other>launch && other<event.time));
    if (competingKill || sampled.some(flight=>flight.shooter===source.slot && Math.abs(flight.points[0][0]-launch)<=SAMPLED_LAUNCH_MARGIN_MS)) continue;
    const key=`${from}/${launch}`;
    if (!proposals.has(key)) proposals.set(key,new Map());
    const targets=proposals.get(key);
    if (!targets.has(to)) targets.set(to,null);
    const start=nearestPose(source,launch), end=nearestPose(target,time,true);
    if (!start || !end) continue;
    const distance=Math.hypot(end.X-start.X,end.Z-start.Z);
    if (distance<12 || distance>maxSpeed*(time-launch+EVENT_CLOCK_MARGIN_MS)/1000) continue;
    const previous=targets.get(to);
    if (previous && previous.points.at(-1)[0]<=time) continue;
    targets.set(to,{kind:'estimated',icon:null,shooter:source.slot,target:target.slot,damageIndex,passes:[],points:[[launch,start.X,start.Z],[time,end.X,end.Z]]});
  }
  return [...proposals.values()].flatMap(targets=>targets.size===1 ? [...targets.values()].filter(Boolean) : []);
}

function closestPass(points,track) {
  const relative=points.map(([time,x,z])=>{
    const pose=movingPose(track,time);
    return pose ? {time,x:x-pose.X,z:z-pose.Z,distance:Math.hypot(x-pose.X,z-pose.Z)} : null;
  });
  let closest=null;
  for (let index=1;index<relative.length-1;index++) {
    const start=relative[index-1], end=relative[index];
    if (!start || !end || end.time-start.time>65) continue;
    const changeX=end.x-start.x, changeZ=end.z-start.z;
    const lengthSquared=changeX**2+changeZ**2;
    if (!lengthSquared) continue;
    const fraction=Math.min(1,Math.max(0,-(start.x*changeX+start.z*changeZ)/lengthSquared));
    const time=start.time+(end.time-start.time)*fraction;
    const distance=Math.hypot(start.x+fraction*changeX,start.z+fraction*changeZ);
    if (distance>NEAR_PASS_METERS || (closest && closest.distance<=distance)) continue;
    const recedes=(sample,direction)=>sample && (sample.time-time)*direction>0 && Math.abs(sample.time-time)<=PASS_WINDOW_MS && sample.distance>=distance+PASS_CLEARANCE_METERS;
    let approached=false, left=false;
    for (let before=index-1;before>=0 && relative[before] && time-relative[before].time<=PASS_WINDOW_MS;before--) {
      if (recedes(relative[before],-1)) { approached=true; break; }
    }
    for (let after=index;after<relative.length && relative[after] && relative[after].time-time<=PASS_WINDOW_MS;after++) {
      if (recedes(relative[after],1)) { left=true; break; }
    }
    if (approached && left) closest={time:Math.round(time),distance};
  }
  return closest;
}

export function sampledPasses(projectile,match) {
  const team=match.teams[projectile.shooter];
  if (team!==1 && team!==2) return [];
  const candidates=new Map();
  for (const track of match.tracks) {
    if (track.air || track.slot===projectile.target || match.teams[track.slot]!==3-team) continue;
    const found=closestPass(projectile.points,track);
    if (found && (!candidates.has(track.slot) || found.distance<candidates.get(track.slot).distance)) candidates.set(track.slot,found);
  }
  return [...candidates].map(([player,{time}])=>({player,time})).sort((first,second)=>first.time-second.time);
}
