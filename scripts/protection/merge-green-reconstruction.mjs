import {readFile,writeFile,mkdir,copyFile,readdir,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const destination=resolve(process.argv[2]||'artifacts/private-native-browser/green-reconstruction-expanded');
const sources=process.argv.slice(3).map(p=>resolve(p));
assert(sources.length>0,'Supply completed shard directories');
const manifests=await Promise.all(sources.map(async directory=>({directory,manifest:JSON.parse(await readFile(join(directory,'manifest.json')))})));
const base=manifests[0].manifest,records=[],pending=[];
const ammunition=JSON.parse(await readFile(new URL('../../data/protection-ammunition.json',import.meta.url))).shells;
const sha=b=>createHash('sha256').update(b).digest('hex');
const ids=new Set([...base.records,...base.pending].map(r=>r.modelId));
await mkdir(join(destination,'assets'),{recursive:true});
for(const id of ids){
 const matches=manifests.flatMap(({directory,manifest})=>manifest.records.filter(r=>r.modelId===id).map(record=>({directory,record})));
 assert(matches.length<=1,'Overlapping shard results');
 if(matches.length){
  const {directory,record}=matches[0];record.sampling.rayStartXMetres=record.sampling.bounds[0][1]+10;record.sampling.distanceMeaning='penetration-table-only';const bytes=await readFile(join(directory,record.image));assert.equal(createHash('sha256').update(bytes).digest('hex'),record.imageSHA256);
  const shell=ammunition.find(s=>s.id===record.ammo.id);
  if(shell&&sha(JSON.stringify(shell))===record.ammoSHA256)record.penetrationBasis=shell.penetrationBasis||'stored-penetration-table';
  const originalImage=record.image;record.image=record.image.replace(/\.webp$/,'.'+record.imageSHA256.slice(0,16)+'.webp');
  await copyFile(join(directory,originalImage),join(destination,record.image));records.push(record);
 }else{
  const reasons=manifests.flatMap(x=>x.manifest.pending.filter(r=>r.modelId===id&&r.reason!=='other-shard'));
  assert(reasons.length===1,'Incomplete shard output: '+id);pending.push(reasons[0]);
 }
}
const report={...base,notes:[...base.notes,'500米为穿深表取值距离；射线起点在车头包围盒前10米，平行入射，不含落弹轨迹。'],createdAt:new Date().toISOString(),records,pending};
assert.equal(records.length+pending.length,base.originalGreenGap);
const publishedImages=new Set(records.map(r=>r.image.slice(7)));
for(const file of await readdir(join(destination,'assets')))if(/^[a-z0-9_.-]+\.webp$/.test(file)&&!publishedImages.has(file))await unlink(join(destination,'assets',file));
await writeFile(join(destination,'manifest.json'),JSON.stringify(report,null,2));
await writeFile(join(destination,'manifest.js'),'const WT_GREEN_RECONSTRUCTION = '+JSON.stringify(report)+';\n');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
await writeFile(join(destination,'index.html'),`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>本地重建分布补充</title><style>body{background:#12191d;color:#ddd;font:16px system-ui;max-width:1400px;margin:auto;padding:24px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:24px}article{border:1px solid #566;padding:16px}img{width:100%;image-rendering:pixelated}a{color:#acd}</style><h1>本地重建分布补充 · 非游戏原生截图</h1>${base.notes.map(n=>`<p>${esc(n)}</p>`).join('')}<p>缺口${base.originalGreenGap}辆；已重建${records.length}辆；待补${pending.length}辆。<a href="manifest.js">计算条件索引</a></p><section>${records.map(r=>`<article><h2>${esc(r.name)}</h2><p>本地重建射线路径栅格图 · ${r.sampling.width}×${r.sampling.height}真实采样</p><img loading="lazy" src="${r.image}" alt="${esc(r.name)}本地重建"><p>${esc(r.attacker.name)} BR${r.attacker.br} → 目标BR${r.targetBR}<br>${esc(r.ammo.name)}／${r.ammo.distanceM}米／${r.ammo.penetrationMm.toFixed(1)}毫米<br>正面偏航0°／俯仰0°，各面入射角分别计算<br>绿色=完整路径通过；红色=阻挡；灰色=未知；深色=无接触<br>资源${esc(r.versions.assets)}／算式${esc(r.versions.arithmetic)}，不是游戏实射</p></article>`).join('')}</section></html>`);
console.log(JSON.stringify({destination,completed:records.length,pending:pending.length}));
