import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';

export function readBrowserReplayPins(contents) {
  const fixtures = new Map();
  let current;
  for (const line of contents.split(/\r?\n/u)) {
    const room = /^https:\/\/warthunder\.com\/en\/tournament\/replay\/(\d+)$/u.exec(line);
    if (room) {
      const session = BigInt(room[1]).toString(16).padStart(16,'0');
      assert.match(session,/^[a-f0-9]{16}$/u);
      assert(!fixtures.has(session));
      current = [];
      fixtures.set(session,current);
    }
    const part = /^([a-f0-9]{64}) {2}(\d{4})\.wrpl$/u.exec(line);
    if (part) {
      assert(current && Number(part[2]) === current.length);
      current.push(part[1]);
    }
  }
  assert([...fixtures.values()].every(hashes=>hashes.length >= 2 && hashes.length <= 120));
  return fixtures;
}

export async function buildBrowserPreview({ put, source, root, privateRoot, fixtures }) {
  const runtime = resolve(execFileSync('go',['env','GOROOT'],{encoding:'utf8'}).trim(),'lib/wasm/wasm_exec.js');
  const assets = {
    runtime:await put('go-runtime','js',await readFile(runtime)),
    wasm:await put('local-parser','wasm',await readFile(resolve(privateRoot,'browser-check/parser.wasm'))),
    dictionary:await put('local-dictionary','txt',await readFile(resolve(privateRoot,'source/wrpl-inspector/data/ecshashes.json'))),
  };
  const projection = await put('local-projection','js',stripTypeScriptTypes(await readFile(resolve(root,'src/ground-map-projection.ts'),'utf8')));
  const cache = await put('local-result-cache','js',await readFile(resolve(root,'src/replay-result-cache.mjs')));
  async function module(file, name, imports) {
    let code = await readFile(resolve(source,file),'utf8');
    for (const [original,path] of Object.entries(imports)) {
      assert(code.includes(original),`Missing local import: ${original}`);
      code = code.replaceAll(original,`./${path.split('/').at(-1)}`);
    }
    return put(name,'js',code);
  }
  const parser = await module('browser-parser.mjs','local-parser',{'../../src/replay-result-cache.mjs':cache});
  const worker = await module('browser-replay.worker.mjs','local-worker',{'./browser-parser.mjs':parser,'../../src/replay-result-cache.mjs':cache});
  const client = await module('browser-replay-client.mjs','local-client',{'./browser-replay.worker.mjs':worker});
  const view = await module('browser-replay-view.mjs','local-view',{'../../src/ground-map-projection.ts':projection});
  const browserModule = await module('browser-replay-preview.mjs','local-preview',{'./browser-replay-client.mjs':client,'./browser-replay-view.mjs':view,'../../src/replay-result-cache.mjs':cache});
  return {browserModule,browser:{fixtures,assets}};
}
