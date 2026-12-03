import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const input = resolve(process.argv[2] ?? 'artifacts/private-cas-ai-research/cas-build/output');
const output = resolve(process.argv[3] ?? 'artifacts/private-cas-ai-research/cas-build/built/cas-training');
const aircraftPath = resolve(process.argv[4] ?? resolve(here, 'data/recommended-aircraft.json'));
const zipName = process.env.CAS_TRAINING_ZIP_NAME;
if (zipName && (!/^cas-[a-z0-9.-]+\.zip$/.test(zipName) || zipName.includes('..'))) throw new Error('Unsafe package name');
const escape = x => String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const hash = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
await mkdir(output, { recursive: true });
if (zipName) {
  try { await readFile(resolve(output, zipName)); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await copyFile(resolve(input, zipName), resolve(output, zipName));
  }
}
const manifest = JSON.parse(await readFile(resolve(input, 'build-manifest.json')));
const descriptions = {
  introduction: '友军4辆、敌军2辆主力；双方各2辆后续增援。敌方1辆高炮。',
  standard: '双方各4辆主力、2辆后续增援。敌方1辆 Tor-M1 导弹防空。',
  pressure: '友军4辆、敌军6辆主力；双方各2辆增援。敌方导弹防空与高炮各1辆。',
};
const cards = [];
for (const candidate of manifest.candidates) {
  const content = await readFile(resolve(input, candidate.file));
  if (createHash('sha256').update(content).digest('hex') !== candidate.sha256) throw new Error('Mission changed after build');
  const urlName = `${candidate.file}.${hash(content)}.txt`;
  await writeFile(resolve(output, urlName), content, { mode: 0o644 });
  cards.push(`<article class="task"><h3>${escape(candidate.preset.label)}</h3><p>${descriptions[candidate.difficulty]}</p><button type="button" data-mission-url="${urlName}" data-label="${escape(candidate.preset.label)}">复制游戏任务 URL</button><a class="download" href="${urlName}" download="${candidate.file}">下载 .blk 文件</a></article>`);
}
const js = await readFile(resolve(here, 'support.js')), css = await readFile(resolve(here, 'support.css'));
const jsName = `support.${hash(js)}.js`, cssName = `support.${hash(css)}.css`;
await copyFile(resolve(here, 'support.js'), resolve(output, jsName));
await copyFile(resolve(here, 'support.css'), resolve(output, cssName));
const aircraft = JSON.parse(await readFile(aircraftPath));
if (!Array.isArray(aircraft) || aircraft.length < 4 || aircraft.some(x => !/^https:\/\/wiki\.warthunder\.com\/unit\/[a-zA-Z0-9_-]+$/.test(x.wikiURL))) throw new Error('At least four safe aircraft recommendations required');
const display = x => typeof x === 'number' || typeof x === 'string' ? String(x) : '';
const groups = [...new Set(aircraft.map(p => display(p.group) || '实见基础机型'))];
const rows = groups.map(group => `<tr><th colspan="4" scope="colgroup"><strong>${escape(group)}</strong></th></tr>` + aircraft.filter(p => (display(p.group) || '实见基础机型') === group).map(p => `<tr><td>${escape(p.country)}</td><td><a href="${p.wikiURL}" target="_blank" rel="noopener noreferrer">${escape(p.label)}</a>${display(p.acquisition) ? `<br><small>${escape(p.acquisition)}</small>` : ''}</td><td>${escape(display(p.br) || '待核对')}</td><td>${escape(p.weapons)}${display(p.note) ? `<br><small>${escape(p.note)}</small>` : ''}</td></tr>`).join('')).join('');
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="description" content="日本地图 CAS 训练任务候选：选择难度，复制游戏直链，自选机库飞机练习对地攻击。"><title>日本地图 CAS 训练</title><link rel="stylesheet" href="${cssName}"><script src="${jsName}" defer></script></head>
<body><main><header><div class="eyebrow">WAR THUNDER · CAS TRAINING</div><h1>日本地图，近距空中支援。</h1><p class="muted">双方坦克向 B 点推进交火。你驾驶自己的飞机，攻击敌方地面部队，应对防空，改变地面战果。</p><p class="notice"><strong>候选任务 · 待游戏实测</strong><br>已完成文件检查；实际出生、战场推进、防空和自选挂载效果尚需在当前客户端试飞确认。</p></header>
<section aria-labelledby="choose"><h2 id="choose">选择训练强度</h2><div class="tasks">${cards.join('')}</div><p id="copy-status" role="status" aria-live="polite"></p><input id="manual-url" type="text" readonly hidden aria-label="手动复制任务完整 URL">${zipName ? `<p><a href="${zipName}" download>下载完整任务包（3 个任务＋使用说明，ZIP）</a></p>` : ''}</section>
<section aria-labelledby="launch"><h2 id="launch">在游戏中启动</h2><ol><li>先在机库准备自己的飞机与挂载。每次先练一种对地武器，吊舱和自卫武器按机库允许的组合选择。</li><li>复制上方任务 URL，进入<strong>自定义战斗 → 创建房间 → 通过 URL 加载任务 → 添加任务</strong>，粘贴地址。</li><li>选择<strong>历史模式</strong>，允许空队伍，关闭房间自动添加的机器人；任务自带地面 AI。放开所需国家和飞机等级范围。</li><li>加入<strong>A 队／星形一方</strong>，选择空中出生并开始。B 队入口仅供调试观察，不作为推荐训练方。</li></ol><p class="muted">一个人即可开房打任务 AI。发起 URL 房间需要官方规定的账号资格；<a href="https://wiki.warthunder.com/cdk/launch_custom_mission" target="_blank" rel="noopener noreferrer">查看官方条件与步骤</a>。.txt 直链内容与下载的 BLK 完全相同；当前客户端能否接受该直链仍待试用确认。</p></section>
<section aria-labelledby="rules"><h2 id="rules">战场规则</h2><p>地面部队分批推进、错开停留并争夺 B 点。双方只有一批后续增援；击毁敌方坦克和防空，可以减轻友军压力。</p><p>只有存活坦克参与占点，飞机不能占点。一方连续独占 <strong>120 秒</strong>获胜；敌军进入或区域清空会打断并重置计时。一方主力和增援全部被击毁也会结束训练。这是本任务的<strong>自定义占点规则</strong>，实际效果仍待试飞。</p><p>弹药与燃油有限，没有无敌或无限补弹。换强度或重置战场：结束当前房间并重新启动对应任务。下载文件是同一 URL 房间任务，不能当作固定机型的本地单人任务直接运行。</p></section>
<section aria-labelledby="aircraft"><h2 id="aircraft">推荐机型与练习武器</h2><div class="table-wrap"><table><thead><tr><th scope="col">科技树</th><th scope="col">机型／获取</th><th scope="col">陆战历史 BR</th><th scope="col">分别练习</th></tr></thead><tbody>${rows}</tbody></table></div><p class="muted">BR 为陆战历史参考值，部分机型会随挂载升档；自定义房间不自动按 BR 匹配，以机库当前配置为准。</p><p class="muted">实见基础机型来自日本地图回放；扩展推荐按本次练习范围列出，不冒充同图参战记录。推荐不是出击白名单：机库拥有的飞机与合法挂载，在当前房间允许时均可选择。单项兼容不代表整行武器可全部混挂；以当前机库、解锁状态和房间设置为准。</p></section>
<section><details><summary>第一次试飞检查什么</summary><ol><li>能否加载任务并使用自己的机库飞机、挂载和空中出生。</li><li>双方坦克是否落地、能推进并正常互相造成伤害。</li><li>敌方防空是否正常搜索、发射和制导；有告警能力的飞机是否得到预期告警。</li><li>击毁敌方坦克后，B 点在场兵力和最终胜负是否发生相应变化。</li></ol><p>未通过时请保留任务版本、难度和具体表现，反馈后调整。当前文件检查不等于上述实机效果已经通过。</p></details></section>
<footer>研发工作台 · 独立训练任务候选。此页面不加载工作台账号或私人录像。</footer></main></body></html>`;
await writeFile(resolve(output, 'index.html'), html, { mode: 0o644 });
console.log(JSON.stringify({ output, missionFiles: cards.length, aircraftRows: aircraft.length, assets: [jsName, cssName], gameRuntime: 'not tested' }, null, 2));
