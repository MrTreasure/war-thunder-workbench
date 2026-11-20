import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createNativeDecoder} from '../../previews/protection-result/native-decoder.mjs';
const catalogPath='data/protection-hd-resource-catalog.json';
const catalog=JSON.parse(fs.readFileSync(catalogPath));
const root=process.env.WT_NATIVE_RESOURCE_OUTPUT;if(!root)throw Error('WT_NATIVE_RESOURCE_OUTPUT required');
const wasm=fs.readFileSync('artifacts/private-native-browser/decoder.wasm');
const evidence={createdAt:new Date().toISOString(),decoderSha256:createHash('sha256').update(wasm).digest('hex'),maxEdge:2048,records:[]};
let decode;let i=0;for(const [name,t] of Object.entries(catalog.textures)){if(i%50===0)decode=await createNativeDecoder(wasm);const r=catalog.resources[t.resource];const record={name,resource:t.resource};try{const b=fs.readFileSync(path.join(root,r.name));if(createHash('sha256').update(b).digest('hex')!==r.sha256)throw Error('resource sha256 mismatch');const result=decode(3,b,{header:[...Buffer.from(t.header32Hex,'hex')],maxEdge:2048});record.status='decoded';record.metadata=result.metadata;record.decodedBytes=result.binary.length;r.decodeStatus='decoded';}catch(e){record.status='failed';record.error=e.message;r.decodeStatus='failed';r.decodeError=e.message;}evidence.records.push(record);if(++i%50===0)console.log(i);}
evidence.summary={total:i,decoded:evidence.records.filter(r=>r.status==='decoded').length,failed:evidence.records.filter(r=>r.status==='failed').length};fs.writeFileSync('artifacts/private-protection-capacity/hd-texture-decode-evidence.json',JSON.stringify(evidence,null,2)+'\n');fs.writeFileSync(catalogPath,JSON.stringify(catalog,null,2)+'\n');console.log(JSON.stringify(evidence.summary));
