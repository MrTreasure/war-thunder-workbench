import assert from 'node:assert/strict';
import { createHash, createCipheriv, randomBytes, webcrypto } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { worldToMap } from '../../src/ground-map-projection.ts';
import { battleRating } from '../../src/battle-rating.ts';
import { MAP_INK, PROJECTILE_ICON_FILES, findPlayerSlot, firstDeployment, isCombatAward, killPositionAt, verifiedDamageLinks, verifyMatches } from './model.mjs';
import { radarIcons, readGameStrings, vehicleInfo, weaponName } from './catalog.mjs';
import { reviewedPlayers } from './nicknames.mjs';
import { estimateDamageGunLines, estimateGunLines, sampledPasses, sampledProjectileIcon, tankRounds } from './reconstruction.mjs';
import { buildBrowserPreview, readBrowserReplayPins } from './build-browser-preview.mjs';
import { browserReplayMatch } from './browser-replay-view.mjs';
import { layoutDemo } from './layout-demo.mjs';
import { stageAwardIcons } from './award-icons.mjs';

const source = dirname(fileURLToPath(import.meta.url));
const root = resolve(source, '../..');
const privateRoot = resolve(process.argv[2] || resolve(root, 'artifacts/private-replay-sandbox'));
const localBrowser = process.env.WT_REPLAY_BROWSER_LOCAL === '1';
const target = resolve(privateRoot,localBrowser ? 'browser-preview/replay-sandbox' : 'public/replay-sandbox');
const assets = resolve(target, '../assets');
const rawFiles = process.argv.slice(3);
assert.equal(rawFiles.length, 2, 'Pass the two private extraction results in display order');
const browserPins = localBrowser ? readBrowserReplayPins(await readFile(resolve(privateRoot,'replay-source-sha256.txt'),'utf8')) : null;
const browserFixtures = [];
const reviewExport = process.env.WT_REPLAY_MAP_OPEN_EXPORT === '1';
const reviewTime = reviewExport ? new Date(process.env.WT_REPLAY_MAP_REVIEWED_AT) : null;
if (reviewExport) assert(!localBrowser && Number.isFinite(reviewTime.getTime()) && reviewTime <= new Date(), 'Provide the verified nickname review time for private export');
await mkdir(target, {recursive:true});
await mkdir(assets, {recursive:true});

const read = path => readFile(path, 'utf8').then(JSON.parse);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const ammoEvidence = await read(resolve(root,'data/protection-ammunition.json'));
assert.equal(ammoEvidence.schema,1);
assert.match(ammoEvidence.archiveSha256,/^[a-f0-9]{64}$/);
const rounds = tankRounds(ammoEvidence.shells);
const put = async (name, suffix, payload) => {
  const path = `replay-${name}.${hash(payload).slice(0,16)}.${suffix}`;
  await writeFile(resolve(assets,path),payload);
  return `../assets/${path}`;
};

const filenames = {...radarIcons,kill:'kill_unit_icon',death:'norm_skull',detected:'scouting_unit_icon',A:'basezone_small_mark_a',B:'basezone_small_mark_b',C:'basezone_small_mark_c',play:'replay_play',pause:'replay_pause',restart:'replay_restart',allies:'team_allies_icon',axis:'team_axis_icon'};
const icons = {};
const iconProof = {};
async function addIcon(identifier, name, bytes, sourcePath) {
  const svg = bytes.toString('utf8');
  assert(bytes.length < 64_000 && /^\s*<svg /i.test(svg) && /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svg), `Invalid native icon: ${name}`);
  assert(!/<(?:script|foreignObject|iframe)\b|\bon\w+\s*=|<!DOCTYPE|\b(?:xlink:)?href\s*=\s*["'](?!#)|url\(\s*["']?(?!#)/i.test(svg), `Unsafe native SVG: ${name}`);
  icons[identifier] = await put(name,'svg',bytes);
  iconProof[identifier] = {path:sourcePath,sha256:hash(bytes),bytes:bytes.length};
}
for (const [identifier,name] of Object.entries(filenames)) {
  const bytes = await readFile(resolve(privateRoot,'icons',`${name}.svg`));
  const path = `gameuiskin/${name}.svg`;
  if (identifier === 'allies' || identifier === 'axis') {
    const svg = bytes.toString('utf8');
    const face = /fill:\s*#fff\b/gi;
    assert([...svg.matchAll(face)].length > 0);
    await addIcon(identifier,name,Buffer.from(svg.replace(face,`fill: ${MAP_INK[identifier === 'allies' ? 1 : 2]}`)),path);
  } else {
    await addIcon(identifier,name,bytes,path);
  }
  if (/^[ABC]$/.test(identifier)) {
    const svg = bytes.toString('utf8');
    assert.equal([...svg.matchAll(/fill="#FFF"/g)].length,1);
    for (const [side,index] of [['ally',1],['enemy',2]]) {
      await addIcon(`${identifier}_${side}`,`${name}-${side}`,Buffer.from(svg.replace('fill="#FFF"',`fill="${MAP_INK[index]}"`)),path);
    }
  }
}
for (const [identifier,file] of Object.entries(PROJECTILE_ICON_FILES)) {
  const [name,suffix]=file.split('.');
  const bytes=await readFile(resolve(privateRoot,'icons',file));
  const path=`gameuiskin/${file}`;
  if (suffix==='svg') await addIcon(identifier,name,bytes,path);
  else {
    assert(suffix==='avif' && bytes.length<64_000 && bytes.subarray(4,12).toString()==='ftypavif',`Invalid native projectile icon: ${file}`);
    icons[identifier]=await put(name,suffix,bytes);
    iconProof[identifier]={path,sha256:hash(bytes),bytes:bytes.length};
  }
}

function fetchAtlasAsset(reference, extension) {
  for (const url of [reference.rawUrl, reference.fallbackUrl, reference.url]) {
    assert(/^https:\/\/(?:cdn\.jsdelivr\.net\/gh\/MrTreasure\/oss-files@|raw\.githubusercontent\.com\/MrTreasure\/oss-files\/|wtmaps\.mrtreasure\.cc\/ground-maps\/v1\/(?:base|icons)\/)/.test(url));
    let bytes;
    try {
      bytes = execFileSync('curl',['--compressed','-fsS','--connect-timeout','6','--max-time','16','--max-filesize','4000000',url],{maxBuffer:4_000_000,stdio:['ignore','pipe','ignore']});
    } catch { continue; }
    if (bytes.length===reference.bytes && hash(bytes)===reference.sha256 && (extension!=='webp' || bytes.subarray(8,12).toString()==='WEBP')) return bytes;
  }
  throw Error(`No verified atlas ${extension}: ${reference.sha256}`);
}

const {maps: catalog, icons: atlasIcons} = await read(resolve(root,'data/ground-maps.json'));
for (const name of ['spawn_ally','spawn_enemy']) {
  await addIcon(name,name,fetchAtlasAsset(atlasIcons[name],'svg'),`ground-map-atlas/${name}`);
}
const {vehicles} = await read(resolve(root,'data/localization.json'));
const {trees} = await read(resolve(root,'data/trees.json'));
const settings = await read(resolve(root,'data/catalog-settings.json'));
const roles = new Map();
const cardCatalog = new Map();
for (const [category, nations] of Object.entries(trees)) {
  for (const [country,nation] of Object.entries(nations)) {
    for (const rank of nation?.ranks ?? []) {
      for (const group of [...rank.research, ...rank.special]) {
        for (const member of group.members ?? []) {
          const key = member.id.toLowerCase();
          roles.set(key,category === 'helicopters' ? 'helicopter' : member.role);
          const detail = {
            country:settings.countries[country],category:settings.categories[category],rank:rank.rank,
            br:battleRating(category === 'aviation' ? member.br?.trb : member.br?.rb),
            image:settings.vehicleMediaOverrides[key]?.imageUrl ?? settings.vehicleImageTemplate.replace('{id}',encodeURIComponent(key)),
          };
          if (!cardCatalog.has(key)) cardCatalog.set(key,detail);
          else assert.deepEqual(cardCatalog.get(key),detail,`Conflicting replay card identity: ${key}`);
        }
      }
    }
  }
}
const units = readGameStrings(await readFile(resolve(privateRoot,'client-evidence/units.csv'),'utf8'));
const weapons = readGameStrings(await readFile(resolve(privateRoot,'client-evidence/units_weaponry.csv'),'utf8'));
const nicknameReview = await read(resolve(privateRoot,'nickname-review.json'));
assert(units.size > 10000 && weapons.size > 5000, 'Missing client localization');
const maps = {};
const matches = [];
const coverage = [];
const roomMetadata = new Map();
for (const rawFile of rawFiles) {
  const rawBytes = await readFile(resolve(rawFile));
  const sourceHash = hash(rawBytes);
  const raw = JSON.parse(rawBytes);
  const evidence = await read(resolve(dirname(rawFile),'events.json'));
  const finish = await read(resolve(dirname(rawFile),'finish.json'));
  const fire = await read(resolve(dirname(rawFile),'fire.json'));
  assert.equal(evidence.sourceSha256,sourceHash);
  assert.equal(finish.tracksSha256,sourceHash);
  assert.match(finish.footerSha256,/^[a-f0-9]{64}$/);
  assert.equal(fire.tracksSha256,sourceHash);
  assert.match(fire.mpiSha256,/^[a-f0-9]{64}$/);
  assert(raw.hasResults && raw.partCount > 1 && raw.groundSamples > 10000, 'Expected a complete ground battle with movement');
  const candidates = catalog.flatMap(map => map.layouts.filter(layout => layout.source === raw.mission && map.level_source.replace(/\.blk$/,'.bin') === raw.level).map(layout => ({map,layout})));
  assert.equal(candidates.length,1,`No unique layout for ${raw.mission}`);
  const [{map,layout}] = candidates;
  roomMetadata.set(basename(dirname(rawFile)),{title:`${map.name} · ${layout.name}`,mission:raw.mission});
  assert(!Object.hasOwn(maps, layout.id));
  const base = fetchAtlasAsset(map.base,'webp');
  const marks = [...new Map(layout.marks.filter(mark => mark.kind==='spawn' || (mark.kind==='capture' && /^[ABC]$/.test(mark.label))).map(mark => [`${mark.kind}/${mark.team}/${mark.x}/${mark.y}`,{kind:mark.kind,icon:mark.kind==='spawn'?(mark.team===1?'spawn_ally':'spawn_enemy'):mark.label,x:mark.x,y:mark.y,team:mark.team}])).values()];
  assert(marks.length>=7);
  const [[minX,minZ],[maxX,maxZ]] = map.bounds;
  maps[layout.id] = {name:map.name, mode:layout.name, crop:layout.crop, image:await put(map.id.replaceAll('_','-'),'webp',base), marks, spanMeters:[maxX-minX,maxZ-minZ]};
  const spawnMarks = marks.filter(mark=>mark.kind==='spawn');
  const opening = [...raw.tracks.filter(track=>!track.air)].sort((first,second)=>first.points[0].Time-second.points[0].Time);
  const openingsByPlayer = new Map();
  for (const track of opening) {
    const first = track.points[0];
    if (first.Time > opening[0].points[0].Time + 22_000) break;
    if (openingsByPlayer.has(track.slot) || ![1,2].includes(raw.teams[track.slot])) continue;
    const {x,y}=worldToMap(map.bounds,[first.X,first.Z]);
    const ranked = [1,2].map(team=>({team,distance:Math.min(...spawnMarks.filter(mark=>mark.team===team).map(mark=>Math.hypot(mark.x-x,mark.y-y)))})).sort((first,second)=>first.distance-second.distance);
    if (ranked[0].distance < .06 && ranked[0].distance < ranked[1].distance*.35) openingsByPlayer.set(track.slot,ranked[0].team);
  }
  const spawnTeams = [1,2].map(side=>{
    const teams = [...openingsByPlayer.entries()].filter(([, spawnSide])=>spawnSide===side).map(([slot])=>raw.teams[slot]);
    assert(teams.length >= 6 && new Set(teams).size===1, 'Cannot confirm opening spawn side');
    return teams[0];
  });
  const trackIds = new Map();
  const trackModels = new Map();
  const tracks = [];
  for (const sourceTrack of raw.tracks) {
    const rawPoints = sourceTrack.points.filter(point=>point.Time <= (sourceTrack.end ?? raw.duration));
    const points = [];
    for (const [index, point] of rawPoints.entries()) {
      if (index !== rawPoints.length-1 && points.length && point.Time-points.at(-1)[0]<240 && rawPoints[index+1].Time-point.Time<=1800) continue;
      const {x,y}=worldToMap(map.bounds,[point.X,point.Z]);
      if (!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>32||Math.abs(y)>32) continue;
      points.push([point.Time,Math.round(x*100000)/100000,Math.round(y*100000)/100000]);
    }
    if (!points.length) continue;
    if (!sourceTrack.air) {
      assert(points.every(([,x,y])=>x>=0&&x<=1&&y>=0&&y<=1),'Ground track outside replay map');
    }
    const id=`u${tracks.length+1}`;
    trackIds.set(sourceTrack.key,id);
    trackModels.set(sourceTrack.key,sourceTrack);
    const {name,short,icon}=vehicleInfo(sourceTrack.model,units,vehicles,roles,sourceTrack.air);
    assert(name, 'Recorded track has no localized vehicle name');
    tracks.push({id,player:sourceTrack.slot,team:raw.teams[sourceTrack.slot]??0,model:name,short,icon,air:sourceTrack.air,end:sourceTrack.end??null,points});
  }
  const byId=new Map(tracks.map(track=>[track.id,track]));
  const players=reviewedPlayers(nicknameReview,sourceHash,raw.names,raw.teams);
  const viewer=findPlayerSlot(Object.fromEntries(Object.entries(raw.names).map(([slot,name])=>[slot,{name}])),process.env.WT_REPLAY_PLAYER);
  const maskedPlayers=Object.values(nicknameReview.matches[sourceHash]).filter(approved=>!approved).length;
  if (process.env.WT_REPLAY_PLAYER) assert(viewer!==null, 'No unique exact replay player for the supplied profile');
  const slotOf = slot => Number.isInteger(slot) && Object.hasOwn(players,slot) ? slot : -1;
  const vehicleCards = [];
  const cardIndices = new Map();
  function cardIndex(trackKey, recordedModel) {
    const sourceTrack = trackModels.get(trackKey);
    const key = String(sourceTrack?.model || recordedModel || '').toLowerCase().split('/').at(-1);
    if (cardIndices.has(key)) return cardIndices.get(key);
    const {name,icon} = vehicleInfo(key,units,vehicles,roles,sourceTrack?.air ?? /fighter|bomber|assault/.test(roles.get(key)));
    if (!name) return null;
    const metadata = cardCatalog.get(key) ?? {country:null,category:icon === 'drone' ? '无人机' : null,rank:null,br:null,image:null};
    const index = vehicleCards.push({name,icon,...metadata}) - 1;
    cardIndices.set(key,index);
    return index;
  }
  for (const [trackKey,id] of trackIds) byId.get(id).card = cardIndex(trackKey);
  const kills=raw.kills.map(event=>{
    const from=trackIds.get(event.from)??null, to=trackIds.get(event.to)??null;
    const attackerCard=cardIndex(event.from,event.model), victimCard=cardIndex(event.to,event.targetModel);
    return {time:event.time, from, to, killer:slotOf(event.killer), victim:slotOf(event.victim),
      attackerCard,victimCard,weapon:weaponName(event.weapon,weapons)};
  });
  if (localBrowser) {
    const session = basename(dirname(rawFile));
    const hashes = browserPins.get(session);
    assert.equal(hashes?.length,raw.partCount);
    const models = [...new Set([...raw.tracks.map(track=>track.model),...raw.kills.flatMap(event=>[event.model,event.targetModel])].filter(Boolean).map(value=>value.toLowerCase().split('/').at(-1)))];
    const displayVehicles = Object.fromEntries(models.flatMap(model=>{
      const card = vehicleCards[cardIndices.get(model)];
      if (!card) return [];
      return [[model,{card,short:vehicleInfo(model,units,vehicles,roles,['fighter','bomber','assault','helicopter','drone'].includes(card.icon)).short || card.name}]];
    }));
    const fixture = {session,hashes,map:layout.id,bounds:map.bounds,mission:raw.mission,level:raw.level,spawnTeams,viewer,
      vehicles:displayVehicles,weapons:Object.fromEntries(raw.kills.filter(event=>event.weapon).map(event=>[event.weapon,weaponName(event.weapon,weapons)]))};
    const anonymized = Object.fromEntries(Object.entries(players).map(([slot,player])=>[slot,{team:player.team,name:`玩家 #${Number(slot)+1}`} ]));
    const normalized = browserReplayMatch({...raw,session,players:anonymized,final:finish.rows},fixture);
    verifyMatches({version:16,matches:[normalized]},maps,icons,true);
    assert.equal(normalized.tracks.length,tracks.length);
    assert.equal(normalized.kills.length,kills.length);
    browserFixtures.push(fixture);
  }
  const combatEvidence = await read(resolve(dirname(rawFile),'combat.json')).catch(error=>{
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  const combat = [], damageReports = [];
  if (combatEvidence) {
    assert.equal(combatEvidence.tracksSha256,sourceHash);
    assert.match(combatEvidence.packetSha256,/^[a-f0-9]{64}$/);
    for (const event of combatEvidence.events) {
      if (isCombatAward(event)) {
        assert(slotOf(event.player) >= 0);
        combat.push({kind:event.kind,time:event.time,killer:event.player,victim:null,attackerCard:null,victimCard:null,weapon:'',award:event.award,count:event.count,awardKey:event.awardKey});
      } else {
        const attacker=trackModels.get(event.from), victim=trackModels.get(event.to);
        if (!attacker || !victim) continue;
        damageReports.push({...event,damageIndex:combat.length});
        combat.push({kind:event.kind,time:event.time,killer:attacker.slot,victim:victim.slot,from:trackIds.get(event.from) ?? null,to:trackIds.get(event.to) ?? null,attackerCard:cardIndex(event.from),victimCard:cardIndex(event.to),weapon:''});
      }
    }
  }
  const renderable=kills.filter(event=>killPositionAt(byId.get(event.to),event.time));
  const linkable=renderable.filter(event=>killPositionAt(byId.get(event.from),event.time));
  assert(evidence.matchedCaptureAwards===evidence.totalCaptureAwards && evidence.captures.length>0);
  const contacts=evidence.contacts.map(event=>({time:event.time,pair:event.pair.map(id=>trackIds.get(id))})).filter(event=>event.pair.every(id=>byId.has(id)));
  const captures=evidence.captures;
  const shots=fire.shots.flatMap(({time,track})=>{
    const id=trackIds.get(track);
    return id && killPositionAt(byId.get(id),time) ? [{time,track:id}] : [];
  });
  const projectileEvidence = await read(resolve(dirname(rawFile),'projectiles.json'));
  assert.equal(projectileEvidence.tracksSha256,sourceHash);
  assert.match(projectileEvidence.packetSha256,/^[a-f0-9]{64}$/);
  const sampled = projectileEvidence.tracks.map(projectile=>({...projectile,kind:'sampled',icon:sampledProjectileIcon(projectile,raw.kills),passes:sampledPasses(projectile,raw)}));
  const estimated = estimateGunLines(raw,fire.shots,rounds);
  const estimatedDamage = estimateDamageGunLines(raw,fire.shots,rounds,damageReports,sampled);
  const projectiles = [...sampled,...estimated,...estimatedDamage].map(projectile=>({...projectile,points:projectile.points.map(([time,x,z])=>{
    const projected=worldToMap(map.bounds,[x,z]);
    return [time,projected.x,projected.y];
  })})).sort((first,second)=>first.points[0][0]-second.points[0][0]);
  assert(sampled.length>0);
  assert(shots.length>=10);
  assert.equal(new Set(tracks.filter(track=>track.team>0).map(track=>track.team)).size,2);
  assert(tracks.some(track=>['medium','heavy','light','spaa','destroyer','ground'].includes(track.icon)&&track.points.length>100&&track.points[0][0]<60_000));
  assert(renderable.length>20&&linkable.length>20);
  matches.push({map:layout.id,session:basename(dirname(rawFile)),viewer,spawnTeams,duration:raw.duration,parts:raw.partCount,players,final:finish.rows,tracks,kills,combat,vehicleCards,contacts,captures,shots,projectiles});
  const sourceProof = {footerSha256:finish.footerSha256,finalRows:Object.keys(finish.rows).length,shotMarks:shots.length,replayMessages:fire.counts,confirmedKillPairs:fire.confirmedKillPairs,mpiSha256:fire.mpiSha256,maskedPlayers,combatEvents:combat.length,combatPacketSha256:combatEvidence?.packetSha256 ?? null,projectileSegments:sampled.length,projectileSamples:sampled.reduce((total,projectile)=>total+projectile.points.length,0),projectileShooters:sampled.filter(projectile=>projectile.shooter!==null).length,projectileTargets:sampled.filter(projectile=>projectile.target!==null).length,projectilePacketSha256:projectileEvidence.packetSha256,ammoArchiveSha256:ammoEvidence.archiveSha256,estimatedGunLines:estimated.length,nearPasses:sampled.reduce((total,projectile)=>total+projectile.passes.length,0),viewerEstimatedOutgoing:estimated.filter(projectile=>projectile.shooter===viewer).length,viewerEstimatedIncoming:estimated.filter(projectile=>projectile.target===viewer).length,viewerNearPasses:sampled.filter(projectile=>projectile.passes.some(pass=>pass.player===viewer)).length};
  sourceProof.estimatedDamageLines=estimatedDamage.length;
  sourceProof.projectileIcons=Object.fromEntries(Object.keys(PROJECTILE_ICON_FILES).map(icon=>[icon,projectiles.filter(projectile=>projectile.icon===icon).length]).filter(([,count])=>count>0));
  sourceProof.damageLinks=verifiedDamageLinks(combat,byId).length;
  coverage.push({map:layout.id,duration:raw.duration,deployment:firstDeployment(tracks),parts:raw.partCount,tracks:tracks.length,players:Object.keys(players).length,groundSamples:raw.groundSamples,airSamples:raw.airSamples,events:kills.length,contacts:contacts.length,captures:captures.length,geometrySha256:evidence.geometrySha256,spawnTeams,deathPoints:renderable.length,links:linkable.length,namedPairs:kills.filter(event=>event.killer>=0&&event.victim>=0).length,vehiclePairs:kills.filter(event=>event.attackerCard!==null&&event.victimCard!==null).length,vehicleCards:vehicleCards.length,officialCardImages:vehicleCards.filter(card=>card.image).length,markerKinds:[...new Set(tracks.map(track=>track.icon))].sort(),...sourceProof});
}

const awardIcons = await stageAwardIcons({privateRoot,put,icons,iconProof});
const bundle = {version:16,matches};
verifyMatches(bundle,maps,icons);
if (reviewExport) {
  const authorized = resolve(privateRoot,'authorized-open');
  await mkdir(authorized,{recursive:true,mode:0o700});
  for (const match of matches) {
    const roomId = BigInt(`0x${match.session}`).toString(10);
    const reviewBundle = {version:16,matches:[{...match,viewer:null}]};
    const roomAssets = {maps:{[match.map]:maps[match.map]},icons,awardIcons};
    verifyMatches(reviewBundle,roomAssets.maps,roomAssets.icons,true);
    const packet = gzipSync(JSON.stringify(reviewBundle)).toString('base64');
    const assetRevision = hash(JSON.stringify(roomAssets));
    const envelope = {schemaVersion:1,roomId,assetRevision,packet,assets:roomAssets,
      ...roomMetadata.get(match.session),reviewedAt:reviewTime.toISOString()};
    const temporary = resolve(authorized,`.${roomId}-${randomBytes(12).toString('hex')}.tmp`);
    try {
      await writeFile(temporary,JSON.stringify(envelope),{mode:0o600,flag:'wx'});
      await rename(temporary,resolve(authorized,`${roomId}.json`));
    } finally { await rm(temporary,{force:true}); }
  }
}
let packet = null, demo = null, encryptedHash = null, payload;
if (localBrowser) payload = await buildBrowserPreview({put,source,root,privateRoot,fixtures:browserFixtures});
else {
  const compressed = gzipSync(JSON.stringify(bundle));
  const previousKey=process.env.WT_REPLAY_REUSE_PREVIEW_KEY==='1' ? (await readFile(resolve(privateRoot,'preview-key.txt'),'utf8')).trim() : null;
  if (previousKey!==null) assert.match(previousKey,/^[a-f0-9]{64}$/);
  const secret = previousKey ? Buffer.from(previousKey,'hex') : randomBytes(32), iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',secret,iv);
  const encrypted=Buffer.concat([cipher.update(compressed),cipher.final(),cipher.getAuthTag()]);
  const key=await webcrypto.subtle.importKey('raw',secret,'AES-GCM',false,['decrypt']);
  const decoded=Buffer.from(await webcrypto.subtle.decrypt({name:'AES-GCM',iv},key,encrypted));
  assert(decoded.equals(compressed));
  await writeFile(resolve(privateRoot,'preview-key.txt'),secret.toString('hex')+'\n',{mode:0o600});
  const packetText=encrypted.toString('base64');
  packet=await put('packet','txt',packetText);
  encryptedHash=hash(encrypted);
  const demoMap = Object.keys(maps)[0];
  const fixture = layoutDemo(demoMap,maps[demoMap]);
  verifyMatches(fixture,maps,icons,true);
  demo = await put('layout-demo','js',`export const fixture=${JSON.stringify(fixture)};\n`);
  payload={iv:iv.toString('base64'),packet,packetBytes:packetText.length,packetSha256:hash(packetText),demo};
}
const cache=await put('cache','js',await readFile(resolve(root,'src/replay-preview-cache.mjs')));
const manifest=await put('manifest','js',`window.wtReplayAssets=${JSON.stringify({icons,maps,awardIcons,...payload})};\n`);
const model=await put('model','js',await readFile(resolve(source,'model.mjs')));
const pressure=await put('pressure','js',(await readFile(resolve(source,'battlefield-pressure.mjs'),'utf8')).replace('./model.mjs','./'+model.split('/').at(-1)));
const camera=await put('camera','js',await readFile(resolve(source,'map-camera.mjs')));
const awards=await put('awards','js',await readFile(resolve(source,'award-icons.mjs')));
const replaceImport = (code,path,published) => code.replace(path,'./'+published.split('/').at(-1));
const renderer=await put('renderer','js',Object.entries({'./model.mjs':model,'./battlefield-pressure.mjs':pressure,'./map-camera.mjs':camera,'./award-icons.mjs':awards}).reduce((code,[path,published])=>replaceImport(code,path,published),await readFile(resolve(source,'sandbox.mjs'),'utf8')));
const sandbox=await put('sandbox','js',Object.entries({'./model.mjs':model,'./sandbox.mjs':renderer,'./replay-preview-cache.mjs':cache}).reduce((code,[path,published])=>replaceImport(code,path,published),await readFile(resolve(source,'sandbox-entry.mjs'),'utf8')));
const symbolFont=await put('wtsymbols','ttf',await readFile(resolve(root,'src/assets/WTSymbols.ttf')));
const scoreboardFont=await put('scoreboard','woff',await readFile(resolve(root,'src/assets/WTReplaySymbols.woff')));
const condensedFont=await put('condensed','ttf',await readFile(resolve(root,'src/assets/RobotoCondensed-Bold.ttf')));
const style=await put('style','css',(await readFile(resolve(source,'style.css'),'utf8')).replace('../../src/assets/WTSymbols.ttf',`./${symbolFont.split('/').at(-1)}`).replace('../../src/assets/RobotoCondensed-Bold.ttf',`./${condensedFont.split('/').at(-1)}`).replace('../../src/assets/WTReplaySymbols.woff',`./${scoreboardFont.split('/').at(-1)}`));
const layout=await put('layout','css',await readFile(resolve(source,'layout.css')));
let html=(await readFile(resolve(source,'index.html'),'utf8')).replace('./manifest.js',manifest).replace('./sandbox.js',sandbox).replace('./style.css',style).replace('./layout.css',layout).replace('../../src/assets/WTSymbols.ttf',symbolFont);
if (localBrowser) html = html.replace('<meta charset="utf-8">','<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'wasm-unsafe-eval\'; style-src \'self\'; font-src \'self\'; worker-src \'self\'; img-src \'self\' https://static.encyclopedia.warthunder.com; connect-src \'self\' https://wt-replays-cdnnow.cdn.gaijin.net; base-uri \'none\'; form-action \'none\'">');
await writeFile(resolve(target,'index.html'),html);
if (!localBrowser) {
  const releaseFiles = new Set([packet,demo,cache,manifest,model,pressure,camera,awards,renderer,sandbox,symbolFont,scoreboardFont,condensedFont,style,layout,...Object.values(icons),...Object.values(maps).map(map=>map.image)]);
  await writeFile(resolve(privateRoot,'preview-assets.txt'),[...releaseFiles].map(path=>path.split('/').at(-1)).join('\n')+'\n');
  await writeFile(resolve(privateRoot,'proof.json'),JSON.stringify({coverage,iconProof,encryptedSha256:encryptedHash},null,2)+'\n',{mode:0o600});
}
console.log(JSON.stringify(coverage));
