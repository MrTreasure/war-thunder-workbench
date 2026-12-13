export function layoutDemo(mapId, map) {
  const duration = 45_000;
  const [left,top,right,bottom] = map.crop;
  const players = {0:{name:'演示玩家 1',team:1},1:{name:'演示玩家 2',team:2}};
  const card = {name:'M4A3',icon:'medium',country:'美国',category:'陆军',rank:'III',br:5.7,image:null};
  const final = {0:{score:100,airKills:0,groundKills:1,assists:0,captures:1,deaths:0},
    1:{score:0,airKills:0,groundKills:0,assists:0,captures:0,deaths:1}};
  const tracks = [0,1].map(player => {
    const end = player === 1 ? 17_000 : null;
    const points = Array.from({length:(end ?? duration)/1000},(_,index)=>{
      const phase = index/44, horizontal = player ? .8-phase*.65 : .22+phase*.6;
      const vertical = .35+(player ? .26 : 0)+.09*Math.sin(phase*Math.PI*2);
      return [(index+1)*1000,left+(right-left)*horizontal,top+(bottom-top)*vertical];
    });
    return {id:`u${player}`,player,team:player+1,air:false,card:0,model:card.name,short:card.name,icon:card.icon,points,end};
  });
  const kills = [{time:17_000,killer:0,victim:1,from:'u0',to:'u1',attackerCard:0,victimCard:0,weapon:''}];
  const combat = [{time:17_000,kind:'double',awardKey:'double_kill_ground',killer:0,victim:null,attackerCard:null,victimCard:null,weapon:''},
    {time:21_000,kind:'award',award:'defender_tank',count:1,killer:0,victim:null,attackerCard:null,victimCard:null,weapon:''}];
  const point = map.marks.find(mark=>mark.kind === 'capture')?.icon;
  const captures = point ? [{time:10_000,point,team:1}] : [];
  const launch = tracks[0].points[15];
  const projectiles = [{kind:'estimated',icon:'shell_apcbc',shooter:0,target:1,killIndex:0,passes:[],
    points:[launch,tracks[1].points.at(-1)]}];
  return {version:16,matches:[{map:mapId,session:'0000000000000001',viewer:0,spawnTeams:[1,2],duration,parts:2,
    players,final,tracks,kills,combat,captures,vehicleCards:[card],contacts:[],shots:[{track:'u0',time:launch[0]}],projectiles}]};
}
