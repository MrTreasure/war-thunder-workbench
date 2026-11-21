import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
const dir=resolve(process.argv[2]||'artifacts/private-native-browser/green-reconstruction');
const manifest=JSON.parse(await readFile(join(dir,'manifest.json')));
assert.equal(manifest.kind,'local-reconstruction');
assert.equal(manifest.records.length+manifest.pending.length,manifest.originalGreenGap);
const ids=new Set();
for(const item of [...manifest.records,...manifest.pending]){assert(!ids.has(item.modelId));ids.add(item.modelId);}
for(const r of manifest.records){
 assert.equal(r.nativeGreenCoverageUnchanged,true);
 if(r.engineSHA256)assert.match(r.engineSHA256,/^[a-f0-9]{64}$/);
 if(r.ammoSHA256)assert.match(r.ammoSHA256,/^[a-f0-9]{64}$/);
 assert(Math.abs(Number(r.targetBR)-Number(r.attacker.br))<=1.01);
 assert(Number.isFinite(r.ammo.penetrationMm)&&r.ammo.penetrationMm>0);
 assert.equal(r.ammo.distanceM,500);
 assert.deepEqual(r.sampling.direction,[-1,0,0]);
 assert.equal(Object.values(r.counts).reduce((a,b)=>a+b,0),r.sampling.width*r.sampling.height);
 assert.equal(r.sampling.yawDeg,0);assert.equal(r.sampling.pitchDeg,0);
 assert.match(r.image,/^assets\/[a-z0-9_-]+(?:\.[a-f0-9]{16})?\.webp$/);
 const bytes=await readFile(join(dir,r.image));assert.equal(bytes.length,r.imageBytes);assert(bytes.length<=2_000_000);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),r.imageSHA256);
 assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WEBP');
 assert.match(r.datasetSHA256,/^[a-f0-9]{64}$/);assert.match(r.collisionSHA256,/^[a-f0-9]{64}$/);
 assert(r.sourceProvenance.fullClientParityVerified===false);
}
console.log(JSON.stringify({status:'passed',verifiedImages:manifest.records.length,pending:manifest.pending.length,visualReviewPerformed:false}));
