import { openBrowserReplay } from './browser-replay-client.mjs';
import { browserReplayMatch } from './browser-replay-view.mjs';
import { replayCacheScope } from '../../src/replay-result-cache.mjs';

const progressText = {downloading:'正在从官方 CDN 读取录像',decoding:'正在本机解析',reviewing:'正在生成匿名名单'};

export async function loadBrowserPreview(config, battle, onStatus) {
  if (!['localhost','127.0.0.1','[::1]'].includes(location.hostname) || self.top !== self)
    throw Error('本机解析试验版只能在回环地址直接打开。');
  const fixture = battle ? config.fixtures.find(entry=>entry.session === battle) : config.fixtures[0];
  if (!fixture) throw Error('找不到这场录像的已核对分段清单。');
  const scope = await replayCacheScope('local-anonymous-preview');
  const assets = Object.fromEntries(Object.entries(config.assets).map(([name,path])=>[name,new URL(path,import.meta.url).href]));
  const controller = new AbortController();
  const abandon = () => controller.abort();
  window.addEventListener('pagehide',abandon,{once:true});
  try {
    const { replay, fromCache } = await openBrowserReplay({session:fixture.session,hashes:fixture.hashes,assets,scope,remember:true}, {
      signal:controller.signal,
      reviewNicknames:async () => [],
      onProgress:progress=>onStatus(progressText[progress.phase] ?? '正在读取本机复盘'),
    });
    return { match:browserReplayMatch(replay,fixture), status:fromCache ? '本机压缩缓存 · 匿名名单' : '浏览器解析 · 匿名名单' };
  } finally {
    window.removeEventListener('pagehide',abandon);
  }
}
