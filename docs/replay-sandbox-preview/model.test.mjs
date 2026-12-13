import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATTLE_FILTER_OPTIONS, SHOT_PULSE_MS, activeContactsAt, activeProjectileTrails, activeShotsAt, battleEventIndex, battleEventMatches, captureStateAt, combatLabel, findPlayerSlot, firstDeployment, killPositionAt, mapDeathPoints, matchesFireFocus, orderedBattleEvents, playerSorties, playerTrailWindow, positionAt, projectileCue, projectileHeading, projectilesForFocus, revealedBattleEventCount, revealedKillCount, teamColorIndex, timeText, trackColorIndex, trailSegments, verifiedDamageLinks, verifiedHitLocations, verifyMatches } from './model.mjs';
import { reviewedPlayers } from './nicknames.mjs';
import { projectileMarkerIcon, replayStatsNickname } from './model.mjs';
import { readGameStrings, shortVehicleName, vehicleInfo, weaponName } from './catalog.mjs';
import { estimateDamageGunLines, estimateGunLines, sampledPasses, sampledProjectileIcon, tankRounds } from './reconstruction.mjs';

test('picks distinct native icons for verified WWII and modern ammunition families', () => {
  const families = ['ap','apcbc','aphe','he_frag','heat','heat_fs','apds_fs_long_l30'];
  const rounds = tankRounds(families.map((family) => ({id:family,type:`${family}_tank`,muzzleSpeed:600})));
  for (const family of families.slice(0,-1)) assert.equal(rounds.get(family).icon,`shell_${family}`);
  assert.equal(rounds.get('apds_fs_long_l30').icon,'shell_apdsfs');
});

const track = { id:'u1', player:4, team:2, card:0, model:'载具', short:'载具', icon:'spaa', air:false, end:4500, points:[[1000,.1,.2],[1250,.2,.3],[4300,.3,.4],[4500,.4,.5]] };
const projectile = [[1000,.1,.2],[1040,.11,.2],[1080,.12,.2],[1120,.13,.2],[1160,.14,.2]];

test('event filtering combines independently selected types and follows the playhead in both directions',() => {
  const messages = [{time:1000,kind:'kill'},{time:1500,kind:'airKill'},{time:2000,kind:'kill'},{time:2000,kind:'fire'},{time:2500,kind:'award'}];
  const groups = battleEventIndex(messages);
  const kinds = new Set(['kill','fire']);
  assert.deepEqual(messages.filter(event=>battleEventMatches(event,kinds)),[messages[0],messages[2],messages[3]]);
  assert.equal(revealedBattleEventCount(groups,kinds,2000),3);
  assert.equal(revealedBattleEventCount(groups,kinds,1999),1);
  kinds.delete('kill');
  assert.equal(revealedBattleEventCount(groups,kinds,2500),1);
  kinds.clear();
  assert.equal(revealedBattleEventCount(groups,kinds,2500),0);
  assert.equal(revealedBattleEventCount(groups,new Set(Object.keys(BATTLE_FILTER_OPTIONS)),2500),messages.length);
});

test('tracking a player covers all their vehicles without connecting gaps or showing future trails by default',()=>{
  assert.deepEqual(playerTrailWindow(80_000,100_000,4,-1,true),[50_000,80_000]);
  assert.deepEqual(playerTrailWindow(80_000,100_000,4,4,false),[0,80_000]);
  assert.deepEqual(playerTrailWindow(80_000,100_000,4,4,true),[0,100_000]);
  assert.equal(playerTrailWindow(80_000,100_000,5,4,true),null);
  const points = track.points.map(point=>[...point]);
  assert.deepEqual(trailSegments(points,400),[points.slice(0,2),points.slice(2)]);
  const more = [[1000,0,0],[1020,1,1],[1040,2,2],[1050,3,3]];
  assert.deepEqual(trailSegments(more),[[more[0],more[3]]]);
});

test('projectile trails never show future samples or bridge to another flight',() => {
  const later = projectile.map(([time,...point])=>[time+1500,...point]);
  const tracks = [{points:projectile,shooter:4,target:5,passes:[],kind:'sampled',icon:'projectile_tandem'},{points:later,shooter:6,target:null,passes:[],kind:'sampled',icon:'projectile_rocket'}];
  assert.deepEqual(activeProjectileTrails(tracks,999,4),[]);
  const [frame] = activeProjectileTrails(tracks,1060,4);
  assert.deepEqual(frame.points.slice(0,-1),projectile.slice(0,2));
  const [sampleTime,mapX,mapY]=frame.points.at(-1);
  assert.equal(sampleTime,1060);
  assert(Math.abs(mapX-.115)<1e-12);
  assert.equal(mapY,.2);
  assert.equal(frame.direction,'outgoing');
  assert.equal(frame.icon,'projectile_tandem');
  assert.equal(activeProjectileTrails(tracks,1079.75,5)[0].points.at(-1)[0],1079.75);
  assert.equal(activeProjectileTrails(tracks,1079.75,5)[0].direction,'incoming');
  const [held] = activeProjectileTrails(tracks,1335,4);
  assert.deepEqual(held.points,projectile);
  assert.equal(held.opacity,.5);
  assert.deepEqual(activeProjectileTrails(tracks,1511,4),[]);
  assert.deepEqual(activeProjectileTrails(tracks,2540,4)[0].points,later.slice(0,2));
  assert.equal(activeProjectileTrails(tracks,2540,4)[0].icon,'projectile_rocket');
  assert.deepEqual(projectilesForFocus(tracks,5,true),[tracks[0]]);
  assert.deepEqual(projectilesForFocus(tracks,7,true),[]);
  assert.equal(projectilesForFocus(tracks,5,false),tracks);
  const long = Array.from({length:45},(_,index)=>[index*40,.15,.25]);
  assert.equal(activeProjectileTrails([{points:long,shooter:null,target:null,passes:[],kind:'sampled'}],1600)[0].points[0][0],200);
});

test('icons point along the current segment, including missiles that turn',()=>{
  const origin=[0,0,0];
  assert.equal(projectileHeading(origin,[1,0,-1]),0);
  assert.equal(projectileHeading(origin,[1,1,0]),Math.PI/2);
  assert.equal(projectileHeading(origin,[1,0,1]),Math.PI);
  assert.equal(projectileHeading(origin,[1,-1,0]),Math.PI*1.5);
  assert.equal(projectileHeading(origin,[1,0,0]),null);
  const turning = [{points:[[0,0,0],[40,1,0],[80,1,-1]],shooter:null,target:null,passes:[],kind:'sampled',icon:'projectile_rocket'}];
  assert.equal(activeProjectileTrails(turning,0)[0].angle,Math.PI/2);
  assert.equal(activeProjectileTrails(turning,20)[0].angle,Math.PI/2);
  assert.equal(activeProjectileTrails(turning,60)[0].angle,0);
  const unknown = [{points:[[0,1,0],[40,0,0]],shooter:4,target:5,passes:[],kind:'estimated',icon:null}];
  const [trail] = activeProjectileTrails(unknown,40);
  const icons = {shell_ap:'ap.avif',shell_apcbc:'apcbc.avif',shell_apdsfs:'apdsfs.avif',projectile_rocket:'rocket.svg'};
  assert.equal(trail.angle,Math.PI*1.5);
  assert.equal(projectileMarkerIcon(icons,trail.icon,trail.kind),'shell_ap');
  assert.equal(projectileMarkerIcon(icons,'shell_apcbc','estimated'),'shell_apcbc');
  assert.equal(projectileMarkerIcon(icons,'shell_apdsfs','estimated'),'shell_apdsfs');
  assert.equal(projectileMarkerIcon(icons,'projectile_rocket','sampled'),'projectile_rocket');
  assert.equal(projectileMarkerIcon({},null,'estimated'),null);
});

test('cannon lines require one attributable shot, an identified round and nearby vehicle poses',()=>{
  const start={key:'shooter',slot:4,air:false,points:[{Time:1000,X:0,Z:0}]};
  const end={key:'victim',slot:5,air:false,end:1400,points:[{Time:1360,X:300,Z:0}]};
  const kill={from:start.key,to:end.key,killer:4,victim:5,time:1400,weapon:'AP_TEST'};
  const match={teams:{4:1,5:2},tracks:[start,end],kills:[kill]};
  const shots=[{track:start.key,time:1000}];
  const rounds=tankRounds([{id:'ap_test@hash',type:'apds_fs_long_l30_tank',muzzleSpeed:900},{id:'atgm@hash',type:'atgm_tank',muzzleSpeed:900}]);
  const [line]=estimateGunLines(match,shots,rounds);
  assert.deepEqual(line,{kind:'estimated',icon:'shell_apdsfs',shooter:4,target:5,killIndex:0,passes:[],points:[[1000,0,0],[1400,300,0]]});
  assert.deepEqual(estimateGunLines(match,[...shots,{track:start.key,time:1100}],rounds),[]);
  assert.deepEqual(estimateGunLines({...match,kills:[kill,{...kill,time:1401}]},shots,rounds),[]);
  assert.deepEqual(estimateGunLines({...match,kills:[{...kill,weapon:'atgm'}]},shots,rounds),[]);
  assert.deepEqual(estimateGunLines({...match,tracks:[start,{...end,points:[{Time:1000,X:300,Z:0}]}]},shots,rounds),[]);
  assert.deepEqual(estimateGunLines({...match,tracks:[start,{...end,points:[{Time:1360,X:500,Z:0}]}]},shots,rounds),[]);
  assert.deepEqual(activeProjectileTrails([line],999,4),[]);
  assert.deepEqual(activeProjectileTrails([line],1000,4)[0].points,[[1000,0,0]]);
  assert.deepEqual(activeProjectileTrails([line],1200,4)[0].points,[[1000,0,0],[1200,150,0]]);
  assert.equal(activeProjectileTrails([line],1200,4)[0].angle,Math.PI/2);
  assert.equal(activeProjectileTrails([line],1400,5)[0].direction,'incoming');
  assert.equal(projectileCue(line,5),1200);
  assert.deepEqual(activeProjectileTrails([line],3701,5),[]);
});

test('native projectile icons do not identify unlinked flights or ambiguous shell types',()=>{
  const flight={points:projectile,shooter:4,target:5};
  const kill={killer:4,victim:5,weapon:'130mm_9m120_1',time:1222};
  assert.equal(sampledProjectileIcon(flight,[kill]),'projectile_tandem');
  assert.equal(sampledProjectileIcon({...flight,target:null},[kill]),'projectile_rocket');
  assert.equal(sampledProjectileIcon(flight,[kill,{...kill,weapon:'unknown'}]),'projectile_rocket');
  assert.equal(sampledProjectileIcon(flight,[{...kill,time:1300}]),'projectile_rocket');
  const stock={id:'stock@hash',type:'aphe_tank',muzzleSpeed:900};
  assert.equal(tankRounds([stock]).get('stock').icon,'shell_aphe');
  assert.equal(tankRounds([stock,{...stock,type:'apcr_tank'}]).has('stock'),false);
});

test('a nonfatal hit can infer one shot without inventing an ammo type',()=>{
  const shooter={key:'shooter',slot:1,air:false,points:[{Time:1000,X:0,Z:0}]};
  const victim={key:'victim',slot:4,air:false,points:[{Time:1350,X:250,Z:0},{Time:1400,X:270,Z:0}]};
  const other={...victim,key:'other',slot:5};
  const match={teams:{1:1,4:2,5:2},tracks:[shooter,victim,other],kills:[]};
  const shots=[{track:shooter.key,time:1000}];
  const reports=[{kind:'severe',from:shooter.key,to:victim.key,time:1400,damageIndex:4},{kind:'critical',from:shooter.key,to:victim.key,time:1350,damageIndex:2}];
  const rounds=new Map([['test',{speed:900}]]);
  const [line] = estimateDamageGunLines(match,shots,rounds,reports,[]);
  assert.deepEqual(line,{kind:'estimated',icon:null,shooter:1,target:4,damageIndex:2,passes:[],points:[[1000,0,0],[1350,250,0]]});
  assert.equal(estimateDamageGunLines(match,shots,rounds,reports.slice(0,1),[])[0].damageIndex,4);
  assert.deepEqual(estimateDamageGunLines(match,shots,rounds,[{...reports[0],kind:'fire'}],[]),[]);
  assert.deepEqual(estimateDamageGunLines(match,[],rounds,reports,[]),[]);
  assert.deepEqual(estimateDamageGunLines(match,[...shots,{...shots[0],time:1200}],rounds,reports,[]),[]);
  assert.deepEqual(estimateDamageGunLines(match,shots,rounds,[...reports,{...reports[0],to:other.key,damageIndex:5}],[]),[]);
  assert.deepEqual(estimateDamageGunLines({...match,kills:[{...reports[0],time:1500}]},shots,rounds,reports,[]),[]);
  assert.deepEqual(estimateDamageGunLines(match,shots,rounds,reports,[{shooter:1,points:[[1179,0,0]]}]),[]);
  assert.deepEqual(estimateDamageGunLines(match,shots,new Map([['slow',{speed:100}]]),reports,[]),[]);
  assert.equal(activeProjectileTrails([line],1100,4)[0].damageIndex,2);
  assert.equal(activeProjectileTrails([line],1100,4)[0].direction,'incoming');
});

test('a near pass uses hostile sampled motion on both sides, not an unobserved extension',()=>{
  const points=Array.from({length:7},(_,index)=>[1000+index*40,index*30,3]);
  const pose={slot:5,air:false,end:null,points:[{Time:1000,X:100,Z:10},{Time:1240,X:100,Z:10}]};
  const ally={...pose,slot:7};
  const match={teams:{4:1,5:2,7:1},tracks:[pose,ally]};
  const flight={points,shooter:4,target:null,kind:'sampled'};
  const passes=sampledPasses(flight,match);
  assert.deepEqual(passes,[{player:5,time:1133}]);
  assert.deepEqual(sampledPasses({...flight,points:points.slice(0,4)},match),[]);
  assert.deepEqual(sampledPasses({...flight,target:5},match),[]);
  assert.deepEqual(sampledPasses({...flight,shooter:null},match),[]);
  assert.deepEqual(sampledPasses(flight,{...match,tracks:[{...pose,end:1125}]}),[]);
  const marked={...flight,passes};
  assert.deepEqual(projectilesForFocus([marked],5,true),[marked]);
  assert.equal(activeProjectileTrails([marked],1133,5)[0].direction,'near');
  assert.equal(projectileCue(marked,5),1133);
  assert.deepEqual(projectilesForFocus([marked],7,true),[]);
});

test('player fire scope distinguishes confirmed hostile hits from nearby movement or unrelated shots',()=>{
  const base={time:4500,to:'u1',killer:1,victim:4};
  const match={players:{1:{team:1},4:{team:2},5:{team:2}},kills:[base],combat:[{...base},{...base,time:4200},{...base,killer:5},{...base,time:1000,victim:5},{...base,time:1000,to:null}]};
  const hits=verifiedHitLocations(match,new Map([[track.id,track]]));
  assert.deepEqual(hits,[{time:4500,track:'u1',point:[4500,.4,.5]}]);
  assert.equal(matchesFireFocus(track,4,true),true);
  assert.equal(matchesFireFocus(track,5,true),false);
  assert.equal(matchesFireFocus(track,5,false),true);
  assert.equal(matchesFireFocus(track,-1,true),true);
});

test('damage links connect only verified enemy positions at the reported time',()=>{
  const attacker={...track,id:'u2',team:1,player:1,points:[[1250,.6,.5]]};
  const event={kind:'critical',time:1250,from:attacker.id,to:track.id,killer:1,victim:4};
  const tracks=new Map([[track.id,track],[attacker.id,attacker]]);
  const rejected=[{...event,kind:'award'},{...event,from:null},{...event,to:null},{...event,killer:5},{...event,time:4200}];
  const accepted=[event,{...event,kind:'severe'},{...event,kind:'fire'}];
  const links=verifiedDamageLinks([...rejected,...accepted],tracks);
  assert.deepEqual(links,accepted.map((_,index)=>({time:1250,key:`combat:${rejected.length+index}`,attacker:1,victim:4,source:[1250,.6,.5],target:[1250,.2,.3]})));
  assert.deepEqual(verifiedDamageLinks([event],new Map([[track.id,track],[attacker.id,{...attacker,team:2}]])),[]);
  assert.equal(revealedKillCount(links,1249),0);
  assert.equal(revealedKillCount(links,1250),3);
});

test('opening starts at the first actual ground track, not the start of the file', () => {
  const air = {...track,air:true,points:[[500,.1,.2]]};
  assert.equal(firstDeployment([air,{...track,points:[[1800,.2,.3]]},track]),1000);
  assert.equal(firstDeployment([air]),null);
});

test('shots only appear at and shortly after their verified timestamps', () => {
  const events = [{time:1100,track:'u1'},{time:1520,track:'u2'}];
  assert.deepEqual(activeShotsAt(events,1099),[]);
  assert.deepEqual(activeShotsAt(events,1100),[events[0]]);
  assert.deepEqual(activeShotsAt(events,1519),[events[0]]);
  assert.deepEqual(activeShotsAt(events,1100+SHOT_PULSE_MS),[events[1]]);
});

test('a victim marker does not require an attacker and is not guessed for unknown victims', () => {
  const known = {time:4500,from:null,to:'u1'};
  const points = mapDeathPoints([{time:4000,from:'u1',to:null},known],new Map([['u1',track]]));
  assert.deepEqual(points,[{event:known,index:1,source:null,target:[4500,.4,.5]}]);
  assert.equal(revealedKillCount(points.map(({event})=>event),4499),0);
});

test('only the followed player overrides the team color, including slot zero', () => {
  assert.equal(trackColorIndex(track, 4, 2), 3);
  assert.equal(trackColorIndex({...track, player:0, team:1}, 0, 2), 3);
  assert.equal(trackColorIndex(track, 6, 2), 1);
  assert.equal(teamColorIndex(1, 2), 2);
  assert.equal(teamColorIndex(1, 0), 4);
  assert.equal(trackColorIndex({...track, player:-1}, -1, 1), 2);
});

test('the profile selects a unique exact nickname, never a similar name or a duplicate', () => {
  const players = {0:{name:'Pilot'},1:{name:'Pilot000'},2:{name:'Other'}};
  assert.equal(findPlayerSlot(players,' PiLOT '),0);
  assert.equal(findPlayerSlot(players,'PiL'),null);
  assert.equal(findPlayerSlot({...players,3:{name:'PILOT'}},'pilot'),null);
});

test('capture updates at the earned timestamp and reverses correctly on rewind', () => {
  const events = [{time:10,point:'A',team:2},{time:20,point:'B',team:2},{time:40,point:'A',team:1}];
  assert.equal(captureStateAt(events,9).size,0);
  assert.equal(captureStateAt(events,40).get('A').team,1);
  assert.equal(captureStateAt(events,39).get('A').team,2);
  assert.equal(captureStateAt(events,11).has('B'),false);
});

test('contact pulses are event-bounded; tracking does not change whose side is highlighted', () => {
  const tracks = new Map([['ally',{team:2}],['enemy',{team:1}]]);
  const events = [{time:1000,pair:['ally','enemy']}];
  assert.deepEqual([...activeContactsAt(events,999,2,tracks)],[]);
  assert.deepEqual([...activeContactsAt(events,1000,2,tracks)],['enemy']);
  assert.deepEqual([...activeContactsAt(events,1000,0,tracks)],['ally','enemy']);
  assert.deepEqual([...activeContactsAt(events,3200,2,tracks)],[]);
});

test('replay preserves spawn, gaps and death', () => {
  assert.equal(positionAt(track, 999), null);
  assert.deepEqual(positionAt(track, 1250), [1250,.2,.3]);
  assert.equal(positionAt(track, 2400), null);
  assert.deepEqual(positionAt(track, 4500, true), [4500,.4,.5]);
  assert.equal(positionAt(track, 4500), null);
  assert.equal(positionAt(track, 4501, true), null);
  assert.equal(timeText(75499), '01:15');
});

test('the map omits off-map positions while keeping the death event', () => {
  const offMap = {...track, points:[[4500,1.1,.3]]};
  assert.deepEqual(positionAt(offMap, 4500, true), [4500,1.1,.3]);
  assert.equal(killPositionAt(offMap, 4500), null);
  assert.deepEqual(killPositionAt(track, 4500), [4500,.4,.5]);
});

test('sorties use only the player’s deployments, in first-use order, including repeat spawns', () => {
  const replayTracks = [{...track,card:6,points:[[4000,.5,.5]]}, {...track,player:5,card:8}, {...track,points:[[2000,.4,.4]]}, {...track,card:6,air:true,points:[[500,.2,.3]]}, track];
  assert.deepEqual(playerSorties(replayTracks,4),[{card:6,count:2},{card:0,count:2}]);
  assert.deepEqual(playerSorties(replayTracks,5),[{card:8,count:1}]);
  assert.deepEqual(playerSorties(replayTracks,9),[]);
});

test('a valid pair never creates references to missing tracks or incorrect sortie cards', () => {
  const maps = { japan: {}, sinai: {} };
  const icons = {spaa:'spawn.svg',projectile_rocket:'missile.svg',shell_apdsfs:'apdsfs.avif'};
  const final = {4:{score:245,airKills:0,groundKills:0,assists:1,captures:1,deaths:1}};
  const card = {name:'载具',icon:'spaa',country:'中国',category:'陆军',rank:'VI',br:9.7,image:'https://static.encyclopedia.warthunder.com/images/catalog_unit.png'};
  const kill = {time:4500,from:null,to:'u1',killer:-1,victim:4,weapon:'',attackerCard:null,victimCard:0};
  const flight={points:projectile,shooter:4,target:null,kind:'sampled',icon:'projectile_rocket',passes:[]};
  const matches = ['japan','sinai'].map((map,index) => ({map,session:`000000000000000${index}`,viewer:4,spawnTeams:[2,1],duration:5500,parts:2,players:{4:{name:'ReplayPilot',team:2}},final,tracks:[track],vehicleCards:[card],kills:[kill],combat:[],contacts:[],captures:[{time:3000,point:'A',team:2}],shots:[{time:1100,track:'u1'}],projectiles:[flight]}));
  const verify = (patch = {}) => verifyMatches({version:16,matches:[matches[0],{...matches[1],...patch}]},maps,icons);
  assert.equal(verify().length,2);
  assert.throws(() => verify({tracks:[{...track,card:1}]}), /出击载具/);
  assert.throws(() => verify({tracks:[{...track,model:'另一种载具'}]}), /出击载具/);
  assert.throws(() => verify({kills:[{...kill,to:'u2'}]}), /击杀/);
  assert.throws(() => verify({kills:[{...kill,victimCard:1}]}), /击杀/);
  assert.throws(() => verify({vehicleCards:[{...card,image:'https://other.invalid/similar.png'}]}), /载具卡片/);
  assert.throws(() => verify({vehicleCards:[{...card,br:32}]}), /载具卡片/);
  assert.throws(() => verify({viewer:5}), /视角/);
  assert.throws(() => verify({contacts:[{time:1000,pair:['u1','u2']}]}), /战场事件/);
  assert.throws(() => verify({shots:[{time:900,track:'u1'}]}), /战场事件/);
  assert.throws(() => verify({shots:[{time:1100,track:'u2'}]}), /战场事件/);
  const double={kind:'double',time:3300,killer:4,victim:null,attackerCard:null,victimCard:null,weapon:''};
  const multi={...double,kind:'multi',count:3};
  const award={...double,kind:'award',award:'defender_tank',count:2};
  assert.equal(verify({combat:[double,multi,award]}).length,2);
  assert.deepEqual([double,multi,award].map(combatLabel),['双杀','3 连杀','战车救星 ×2']);
  assert.throws(() => verify({combat:[{...multi,count:2}]}), /战场事件/);
  assert.throws(() => verify({combat:[{...award,award:'constructor'}]}), /战场事件/);
  assert.throws(() => verify({projectiles:[{...flight,points:[...projectile.slice(0,-1),[1230,.1,.2]]}]}), /弹道坐标/);
  assert.throws(() => verify({projectiles:[{...flight,shooter:5}]}), /弹道归属/);
  assert.throws(() => verify({projectiles:[{...flight,target:4}]}), /弹道归属/);
  assert.throws(() => verify({projectiles:[{...flight,passes:[{player:4,time:1080}]}]}), /近掠/);
  assert.throws(() => verify({projectiles:[{...flight,icon:'shell_apdsfs'}]}), /弹道图标/);
  assert.throws(() => verify({projectiles:[{...flight,icon:'projectile_tandem'}]}), /弹道图标/);
  assert.throws(() => verify({combat:[{...double,victim:4}]}), /战场事件/);
  assert.throws(() => verify({combat:[{...double,kind:'fire',victim:4}]}), /战场事件/);
  const damageContext={tracks:[track,{...track,id:'u2',team:1,player:1}],players:{1:{name:'SecondPilot',team:1},4:{name:'ReplayPilot',team:2}},final:{...final,1:final[4]}};
  const damage={kind:'critical',time:1250,killer:1,victim:4,from:'u2',to:'u1',attackerCard:0,victimCard:0,weapon:''};
  assert.equal(verify({...damageContext,combat:[damage]}).length,2);
  assert.throws(()=>verify({...damageContext,combat:[{...damage,from:'u1'}]}),/战场事件/);
  const damageShot={kind:'estimated',icon:null,shooter:1,target:4,damageIndex:0,passes:[],points:[[1100,.2,.2],[1250,.4,.4]]};
  const damageReplay={...damageContext,combat:[damage],shots:[{time:1100,track:'u2'}],projectiles:[damageShot]};
  assert.equal(verify(damageReplay).length,2);
  assert.throws(()=>verify({...damageReplay,shots:[]}),/来源/);
  assert.throws(()=>verify({...damageReplay,combat:[{...damage,kind:'fire'}]}),/来源/);
  assert.throws(()=>verify({...damageReplay,projectiles:[{...damageShot,icon:'shell_apdsfs'}]}),/图标/);
  assert.throws(()=>verify({...damageReplay,projectiles:[damageShot,damageShot]}),/来源/);
  for (const invalid of [undefined,null,{7:final[4]},{4:{...final[4],assists:null}},{4:{...final[4],userId:999}}]) {
    assert.throws(() => verify({final:invalid}), /最终战绩/);
  }
  const official = (final) => verifyMatches({version:16,matches:[{...matches[0],final}]},maps,icons,true,{allowMissingFinal:true});
  assert.equal(official(null)[0].final,null);
  assert.throws(() => official({7:final[4]}), /最终战绩/);
});

test('the feed sorts confirmed combat awards without creating death points or guessed awards', () => {
  const kill = {time:2800,to:'u2',victimCard:null};
  const shots = [{time:2000,kind:'fire'},{time:2800,kind:'double'}];
  const tracks = new Map([['u2',{air:true}]]);
  const feed = orderedBattleEvents({kills:[kill,kill],combat:shots,vehicleCards:[]},tracks);
  assert.deepEqual(feed.map(({kind,key}) => [kind,key]),[['fire','combat:0'],['airKill','kill:0'],['airKill','kill:1'],['double','combat:1']]);
  assert.equal(revealedKillCount(feed,2799),1);
  assert.equal(orderedBattleEvents({kills:[kill,kill],combat:[],vehicleCards:[]},tracks).length,2);
});

test('the offline review fails closed and never copies blocked nicknames into the replay', () => {
  const sourceHash = 'd'.repeat(64);
  const review = {version:1,policy:'content-safety-v3',policySha256:sourceHash,blocklistSha256:sourceHash,matches:{[sourceHash]:{0:true,7:false}}};
  const names = {0:'ApprovedPilot',7:'NeverIncludeThis'};
  const teams = {0:1,7:2};
  const reviewed=reviewedPlayers(review,sourceHash,names,teams);
  assert.deepEqual(reviewed,{0:{team:1,name:'ApprovedPilot',statsQueryable:true},7:{team:2,name:'玩家 #8'}});
  assert.equal(replayStatsNickname(reviewed[0]),'ApprovedPilot');
  assert.equal(replayStatsNickname(reviewed[7]),null);
  assert.equal(replayStatsNickname({name:'UnreviewedPilot'}),null);
  assert.equal(replayStatsNickname({name:'玩家 #8',statsQueryable:true}),null);
  assert.doesNotMatch(JSON.stringify(reviewed),/NeverIncludeThis/);
  assert.throws(()=>reviewedPlayers(review,'e'.repeat(64),names,teams),/not been reviewed/);
  assert.throws(()=>reviewedPlayers(review,sourceHash,names,{...teams,8:2}),/full roster/);
});

test('client names use the full entry, never an internal model ID', () => {
  const fixture=readGameStrings('\uFEFF"<ID|readonly|noverify>";"<English>";"<Chinese>"\r\n"unit_0";"Example; ""Full""";"防\u200B空车"\r\n"unit_2";"SAM";"防空"\r\n"weapons/mock";"Mock missile";"测试导弹"');
  assert.deepEqual(vehicleInfo('tankModels/unit',fixture,{},new Map()),{name:'防空车',short:'防空车',icon:'spaa'});
  assert.equal(vehicleInfo('tankModels/unknown',fixture,{},new Map()).name,'');
  assert.equal(weaponName('mock',fixture),'测试导弹');
});

test('kill feed is inclusive at the event time and hides future rows on rewind', () => {
  const events=[{time:1000},{time:2100},{time:2100},{time:4000}];
  assert.deepEqual([0,999,1000,2100,7000,2099,0].map(time => revealedKillCount(events,time)),[0,0,1,3,4,1,0]);
  assert.equal(revealedKillCount([],4000),0);
});

test('short map names drop descriptions but preserve model and variant markers', () => {
  assert.equal(shortVehicleName('90 式战车 B 型 (富士教导团机甲教导连队第 3 中队)','90 式战车 B 型 (富士教导团)'),'90 式战车 B 型 (富士)');
  assert.equal(shortVehicleName('ZTZ99 (II 类) (某训练科目)'),'ZTZ99 (II 类)');
  assert.equal(shortVehicleName('◍90 式战车 (B)'),'◍90 式战车 (B)');
  assert.equal(shortVehicleName('BTR-90 (2004)','BTR-90'),'BTR-90 (2004)');
  assert.equal(shortVehicleName('豹 2A4M CAN','豹 2A4M'),'豹 2A4M CAN');
});
