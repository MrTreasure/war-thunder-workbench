import {verifyMatches} from './model.mjs';
import {mountReplaySandbox} from './sandbox.mjs';
import {loadReplayPreviewPacket,saveReplayPreviewPacket} from './replay-preview-cache.mjs';

const asset = window.wtReplayAssets;
const status = document.getElementById('status');
const unbase64 = value => Uint8Array.from(atob(value),character=>character.charCodeAt(0));

async function start() {
  if (!asset) throw Error('浏览器无法初始化复盘地图。');
  const roomId = new URL(location.href).searchParams.get('id');
  if (roomId && /^[1-9][0-9]{0,19}$/.test(roomId) && BigInt(roomId) <= 0xffffffffffffffffn) {
    location.replace(`../#/replays/${roomId}`);
    return;
  }
  const params = new URLSearchParams(location.hash.slice(1));
  const battle = params.get('battle');
  if (asset.browserModule) {
    const {loadBrowserPreview} = await import(new URL(asset.browserModule,import.meta.url).href);
    const result = await loadBrowserPreview(asset.browser,battle,text=>{status.textContent = text;});
    const matches = verifyMatches({version:16,matches:[result.match]},asset.maps,asset.icons,true,{allowMissingFinal:true});
    mountReplaySandbox(document,asset,matches,{initialSession:battle,basic:true});
    return;
  }
  if (asset.demo && new URL(location.href).searchParams.get('demo') === '1') {
    const {fixture} = await import(new URL(asset.demo,import.meta.url).href);
    mountReplaySandbox(document,asset,verifyMatches(fixture,asset.maps,asset.icons,true),{demo:true});
    return;
  }
  const keyHex = params.get('k');
  if (!keyHex || !/^[a-f0-9]{64}$/.test(keyHex)) {
    const link = document.createElement('a');
    link.href = '../#/replays'; link.textContent = '地图回放';
    status.replaceChildren('打开 ',link,'，登录后选择对局。');
    return;
  }
  const key = await crypto.subtle.importKey('raw',Uint8Array.from(keyHex.match(/../g),value=>parseInt(value,16)),'AES-GCM',false,['decrypt']);
  const packet = await loadReplayPreviewPacket(new URL(asset.packet,import.meta.url),asset.packetBytes,asset.packetSha256);
  const compressed = await crypto.subtle.decrypt({name:'AES-GCM',iv:unbase64(asset.iv)},key,unbase64(packet));
  const decoded = await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const matches = verifyMatches(JSON.parse(decoded),asset.maps,asset.icons);
  void saveReplayPreviewPacket(asset.packetSha256,packet);
  mountReplaySandbox(document,asset,matches,{initialSession:battle,recentStatsHref:nickname=>{
    const search = new URLSearchParams({player:nickname,view:'recent'});
    return `../#/stats?${search}`;
  }});
}

start().catch(error=>{
  status.textContent = error.name === 'OperationError' ? '旧预览链接无法打开，请从地图回放入口进入。' : error.message;
  status.hidden = false;
});
