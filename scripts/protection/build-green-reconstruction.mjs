// Scientific raster of local geometry/path calculations. Never native screenshot evidence.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createNativeDecoder } from '../../previews/protection-result/native-decoder.mjs';
import { createProtectionEngine, ENGINE_SCHEMA, ENGINE_COORDINATES } from '../../previews/protection-result/engine/index.mjs';
import { transformPoint } from '../../previews/protection-result/geometry.mjs';
const root=resolve(import.meta.dirname,'../..'), read=async p=>JSON.parse(await readFile(join(root,p)));
const output=resolve(process.argv[2]||join(root,'artifacts/private-native-browser/green-reconstruction'));
const client=process.env.WT_NATIVE_CLIENT, resources=process.env.WT_NATIVE_RESOURCES;
if(Boolean(client)===Boolean(resources))throw Error('Specify one of WT_NATIVE_CLIENT or WT_NATIVE_RESOURCES');
const selectedIds = new Set((process.env.WT_GREEN_TARGETS || '').split(',').filter(Boolean));
if ([...selectedIds].some(id => !/^[a-z0-9_]+$/.test(id))) throw Error('Invalid target ID');
const match = process.env.WT_GREEN_MATCH ? JSON.parse(await readFile(resolve(process.env.WT_GREEN_MATCH))) : null;
const selectSupported = process.env.WT_GREEN_SUPPORTED_ONLY === '1';
const supportedSelection = 'highest-supported-within-one-br';
if (selectSupported && (match || !selectedIds.size)) throw Error('Supported-ammunition selection requires an unpinned targeted run');
const pinned = new Map((match?.records ?? []).map(record => [record.modelId, record]));
const [samples,audit,registry,catalog,attackers]=await Promise.all(['data/tank-weakpoints-samples.json','data/tank-weakpoint-green-coverage.json','data/protection-native-registry.json','data/generated/catalog.json','data/protection-attackers.json'].map(read));
const ratings=new Map();function walk(x){if(!x||typeof x!=='object')return;if(x.id&&x.br)ratings.set(x.id,x.br.rb);for(const v of Object.values(x))walk(v)}walk(catalog.trees.ground);
const approved=new Set(audit.models.filter(x=>x.status==='region').map(x=>x.modelId));
const decode=await createNativeDecoder(await readFile(join(root,'artifacts/private-native-browser/decoder.wasm')));
const sha=b=>createHash('sha256').update(b).digest('hex');
const engineSHA256=sha(Buffer.concat(await Promise.all(['engine/index.mjs','shot.mjs','ballistics.mjs','armor.mjs','slope.mjs','geometry.mjs','multiray-group.mjs'].map(p=>readFile(join(root,'previews/protection-result',p))))));
const records=[],pending=[];
let previous=[];try{previous=JSON.parse(await readFile(join(output,'manifest.json'))).records||[];}catch(error){if(error.code!=='ENOENT')throw error;}
let ammunition=[],ammunitionArchiveSHA256=null;try{const library=await read('data/protection-ammunition.json');ammunition=library.shells||[];ammunitionArchiveSHA256=library.archiveSha256;}catch(error){if(error.code!=='ENOENT')throw error;}
await mkdir(join(output,'assets'),{recursive:true});
const width=Number(process.env.WT_GREEN_WIDTH||256),height=Number(process.env.WT_GREEN_HEIGHT||192),distanceM=500;
const nativeGrid = process.env.WT_GREEN_NATIVE_GRID === '1';
const shard=Number(process.env.WT_GREEN_SHARD||0),shards=Number(process.env.WT_GREEN_SHARDS||1);
if(!Number.isInteger(width)||!Number.isInteger(height)||width<32||height<32||width*height>(nativeGrid ? 1048576 : 262144))throw Error('Invalid reconstruction sampling');
const report={schema:1,kind:'local-reconstruction',createdAt:new Date().toISOString(),sourceRegionApproved:approved.size,originalGreenGap:samples.models.filter(x=>!approved.has(x.id)).length,notes:['本地重建科学可视化，不是游戏原生截图或实射。','正面正交投影，沿原生-X方向；各面入射角由网格法线计算，并非统一0度。','绿色表示完整几何路径通过；红色被阻挡；灰色未知；深色无接触。不计算跳弹概率、杀伤或游戏完整等价。','使用已存BR版本，±1.0匹配；当前游戏权重未重新查询。'],records,pending};
const max=Number(process.env.WT_GREEN_LIMIT||Infinity);
const missing=samples.models.filter(x=>!approved.has(x.id));
if ([...selectedIds].some(id => !missing.some(model => model.id === id))) throw Error('Selected vehicle is outside the existing sample gap');
for(const [modelIndex,model] of missing.entries()){
 try{
 if(selectedIds.size && !selectedIds.has(model.id))throw Error('outside-targeted-run');
 if(modelIndex%shards!==shard)throw Error('other-shard');
 const target=registry.targets[model.id];if(!target)throw Error('missing-local-model');
 const raw=await readFile(join(root,'data/generated/protection-targets',model.id+'.json'));const data=JSON.parse(raw);
 data.shells=[...new Map([...data.shells,...ammunition].map(s=>[s.id,s])).values()];
 const targetBR=ratings.get(model.id);if(!Number.isInteger(targetBR))throw Error('missing-verified-target-BR');
 const candidates=[];
 for(const attacker of attackers.vehicles.filter(x=>['usa','germany','ussr'].includes(x.country)&&(!selectSupported||x.id!==model.id))){
 const br=ratings.get(attacker.id);if(!Number.isInteger(br)||Math.abs(br-targetBR)>3)continue;
 for(const ammo of attacker.shells){const shell=data.shells.find(s=>s.id===ammo.engineId&&s.penetrationTable?.length);if(shell&&(!selectSupported||(shell.compiledRicochet?.length&&shell.compiledSlope?.length)))candidates.push({attacker,ammo,shell,br});}
 }
 if(!candidates.length)throw Error('no-supported-ammunition-with-attacker-within-1.0-BR');
 if(records.length>=max)throw Error('batch-limit');
 const resourceKey=target.collisionPack??target.pack;
 const resource=registry.resources[resourceKey];const pack=await readFile(resources ? join(resources,resourceKey) : join(client,resource.path));if(sha(pack)!==resource.sha256)throw Error('collision-pack-hash-mismatch');
 data.collision=decode(4,pack,{model:target.model}).metadata;
 const hidden=new Set(data.rendering.hiddenNodes);for(const n of data.collision.nodes)n.enabled=!hidden.has(n.name.replace(/_dm$/,''));
 const engine=createProtectionEngine(data,{datasetId:sha(raw)});
 for(const c of candidates)c.power=engine.ballistics({ammoId:c.shell.id,distanceM}).penetrationMm;
 const nearest = (a,b)=>Math.abs(a.br-targetBR)-Math.abs(b.br-targetBR);
 candidates.sort((a,b)=>(selectSupported ? b.power-a.power||nearest(a,b) : nearest(a,b)||b.power-a.power)||a.attacker.id.localeCompare(b.attacker.id));
 const prior=pinned.get(model.id);
 const selected=match ? candidates.find(c=>prior && c.attacker.id===prior.attacker.id && c.shell.id===prior.ammo.id) : candidates[0];
 if(!selected)throw Error('missing-pinned-attacker-or-ammunition');
 if(match && (sha(raw)!==prior.datasetSHA256 || resource.sha256!==prior.collisionSHA256 || sha(JSON.stringify(selected.shell))!==prior.ammoSHA256 || selected.power!==prior.ammo.penetrationMm || distanceM!==prior.ammo.distanceM)) throw Error('pinned-conditions-changed');
 const cached=previous.find(r=>(r.attackerSelection===supportedSelection)===selectSupported&&r.sampling.width===width&&r.sampling.height===height&&Boolean(r.sampling.nativeGrid)===nativeGrid&&r.engineSHA256===engineSHA256&&r.modelId===model.id&&r.datasetSHA256===sha(raw)&&r.collisionSHA256===resource.sha256&&r.ammoSHA256===sha(JSON.stringify(selected.shell))&&r.ammo.id===selected.shell.id&&r.ammo.penetrationMm===selected.power&&r.attacker.id===selected.attacker.id);
 if(cached){const bytes=await readFile(join(output,cached.image)).catch(()=>null);if(bytes&&sha(bytes)===cached.imageSHA256){records.push(cached);console.log(`${records.length} ${model.id} reused identical conditions`);continue;}}

 const bounds=[[Infinity,-Infinity],[Infinity,-Infinity],[Infinity,-Infinity]];
 for(const n of data.collision.nodes.filter(n=>n.enabled&&data.parts[n.name]))for(const p of n.positions){const q=transformPoint(p,n.transform);for(let i=0;i<3;i++){bounds[i][0]=Math.min(bounds[i][0],q[i]);bounds[i][1]=Math.max(bounds[i][1],q[i]);}}
 const spanZ=bounds[2][1]-bounds[2][0],spanY=bounds[1][1]-bounds[1][0];const scale=Math.max(spanZ/width,spanY/height)*1.1;
 const centerZ=(bounds[2][0]+bounds[2][1])/2,centerY=(bounds[1][0]+bounds[1][1])/2;
 const colors={miss:[18,25,29],penetrated:[65,255,24],stopped:[255,59,40],unknown:[169,185,200]};const counts={miss:0,penetrated:0,stopped:0,unknown:0};const pixels=Buffer.alloc(width*height*3), unresolved=Object.create(null);
 for(let y=0;y<height;y++){
 if(nativeGrid && y%64===0) console.log(`${model.id} sampled ${y}/${height} rows`);
 for(let x=0;x<width;x++){
 const origin=[bounds[0][1]+10,centerY+(height/2-y-.5)*scale,centerZ+(x+.5-width/2)*scale];
 const r=engine.evaluate({schemaVersion:ENGINE_SCHEMA,coordinateSystem:ENGINE_COORDINATES,vehicleId:model.id,ammoId:selected.shell.id,distanceM,targetState:'fresh',ray:{origin,direction:[-1,0,0]}});
 const verdict=r.verdicts.path;counts[verdict]++;if(verdict==='unknown'){const reason=r.analysis.reason||'other';unresolved[reason]=(unresolved[reason]||0)+1;}pixels.set(colors[verdict],(y*width+x)*3);
 }}
 const imageName=model.id+'-local-frontal.webp';const ppm=Buffer.concat([Buffer.from(`P6\n${width} ${height}\n255\n`),pixels]);
 const image=execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-threads','1','-f','image2pipe','-vcodec','ppm','-i','pipe:0',...(nativeGrid?[]:['-vf','scale=768:576:flags=neighbor']),'-frames:v','1','-c:v','libwebp','-lossless','1','-threads','1','-f','webp','pipe:1'],{input:ppm,maxBuffer:2000000});
 if(image.length>2000000)throw Error('image-size-limit');await writeFile(join(output,'assets',imageName),image);
 records.push({engineSHA256,modelId:model.id,name:model.name,kind:'local-reconstruction',nativeGreenCoverageUnchanged:true,image:'assets/'+imageName,imageSHA256:sha(image),imageBytes:image.length,sampling:{width,height,...(nativeGrid?{nativeGrid:true}:{}),projection:'orthographic',rayStartXMetres:bounds[0][1]+10,distanceMeaning:'penetration-table-only',direction:[-1,0,0],yawDeg:0,pitchDeg:0,scaleMetresPerSample:scale,bounds},targetBR:(1+targetBR/3).toFixed(1),attacker:{id:selected.attacker.id,name:selected.attacker.name,br:(1+selected.br/3).toFixed(1),source:selected.attacker.source,checkedAt:selected.attacker.checkedAt},ammoSHA256:sha(JSON.stringify(selected.shell)),ammoSource:selected.shell.source||null,penetrationBasis:selected.shell.penetrationBasis||'stored-penetration-table',ammunitionArchiveSHA256,ammo:{id:selected.shell.id,name:selected.ammo.name,type:selected.ammo.type,penetrationMm:selected.power,distanceM},versions:{assets:data.provenance.assetVersion,arithmetic:data.provenance.clientBuildUsedForArithmetic,br:catalog.sources.ground.br},datasetSHA256:sha(raw),collisionSHA256:resource.sha256,sourceProvenance:data.provenance,counts,...(selectSupported?{unresolved,attackerSelection:supportedSelection}:{})});
 console.log(`${records.length} ${model.id} ${selected.attacker.name}/${selected.ammo.name} green=${counts.penetrated}`);
 }catch(error){pending.push({modelId:model.id,name:model.name,reason:error.message});}
 await writeFile(join(output,'manifest.json'),JSON.stringify(report,null,2));
}
await writeFile(join(output,'manifest.json'),JSON.stringify(report,null,2));
await writeFile(join(output,'manifest.js'), 'const WT_GREEN_RECONSTRUCTION = ' + JSON.stringify(report) + ';\n');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
await writeFile(join(output,'index.html'),`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>绿色区域 · 本地重建补充</title><style>body{background:#12191d;color:#ddd;font:16px system-ui;max-width:1400px;margin:auto;padding:24px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:24px}article{border:1px solid #566;padding:16px}img{width:100%;image-rendering:pixelated}a{color:#acd}small{display:block}</style><h1>绿色区域 · 本地重建补充</h1>${report.notes.map(n=>`<p>${esc(n)}</p>`).join('')}<p>原生绿区缺口 ${report.originalGreenGap} 辆；本批重建 ${records.length} 辆；待补 ${pending.length} 辆。<a href="manifest.js">条件与证据索引</a></p><p>颜色：绿色=路径通过；红色=阻挡；灰色=未知；深色=无接触。栅格分辨率${width}×${height}，放大显示不增加细节。</p><section>${records.map(r=>`<article><h2>${esc(r.name)}</h2><strong>本地重建 · 非原生截图</strong><img loading="lazy" src="${r.image}" alt="${esc(r.name)}正面本地重建分布"><p>${esc(r.attacker.name)} BR ${r.attacker.br} → 目标 BR ${r.targetBR}<br>${esc(r.ammo.name)} · ${distanceM}米 · ${r.ammo.penetrationMm.toFixed(1)}毫米<br>正面：偏航0°／俯仰0°，各装甲入射角分别计算</p><small>资源 ${esc(r.versions.assets)}；算式 ${esc(r.versions.arithmetic)}；${r.counts.penetrated}个通过样本</small><a href="${esc(r.attacker.source)}">攻击车弹药来源</a></article>`).join('')}</section></html>`);
console.log(JSON.stringify({completed:records.length,pending:pending.length,output}));

if (selectedIds.size && [...selectedIds].some(id => !records.some(record => record.modelId === id))) process.exitCode = 1;
