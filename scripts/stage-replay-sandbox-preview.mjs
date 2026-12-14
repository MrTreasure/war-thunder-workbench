import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const root = new URL('../artifacts/private-replay-sandbox/',import.meta.url);
const destination = '/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees';
const filename = /^replay-[a-z0-9_-]+\.([a-f0-9]{16})\.(?:js|txt|css|svg|webp|avif|ttf|woff)$/u;
const names = (await readFile(new URL('preview-assets.txt',root),'utf8')).trim().split('\n');
assert(names.length > 10 && names.length < 100 && new Set(names).size === names.length);
const files = new Map();
for (const name of names) {
  const match = filename.exec(name);
  assert(match && !name.startsWith('replay-local-'),'Only hosted replay assets can be staged');
  if (name.endsWith('.txt')) assert(/^replay-packet\./u.test(name),'Only the encrypted replay packet can be staged');
  const body = await readFile(new URL(`public/assets/${name}`,root));
  assert.equal(createHash('sha256').update(body).digest('hex').slice(0,16),match[1]);
  if (name.startsWith('replay-manifest.')) assert(!/"(?:browserModule|browser|fixtures)"\s*:/u.test(body.toString()),'Local decoder settings cannot be staged');
  files.set(name,body);
}
const html = await readFile(new URL('public/replay-sandbox/index.html',root),'utf8');
const references = [...html.matchAll(/\.\.\/assets\/([^"'\s]+)/gu)].map(match=>match[1]);
assert(references.length >= 4 && references.every(name=>files.has(name)),'Replay HTML references missing assets');

async function place(path, body) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary,body,{flag:'wx',mode:0o644});
    await rename(temporary,path);
  } finally {
    await rm(temporary,{force:true});
  }
}

await mkdir(resolve(destination,'assets'),{recursive:true});
await mkdir(resolve(destination,'replay-sandbox'),{recursive:true});
for (const [name,body] of files) {
  const target = resolve(destination,'assets',name);
  const prior = await readFile(target).catch(error=>{ if (error.code === 'ENOENT') return null; throw error; });
  if (prior) assert(prior.equals(body),'Existing immutable replay asset differs');
  else await place(target,body);
}
await place(resolve(destination,'replay-sandbox/index.html'),html);
console.log(`Staged ${files.size} hashed replay assets and the private preview entry.`);
