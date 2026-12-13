const AWARD_KEYS = new Set([
  'defender_tank','defender_ground','global_avenge_self','global_avenge_friendly',
  'tank_sniper_shot','tank_die_hard','tank_marked_enemy_destroyed_by_ally',
  'global_destroy_enemy_marked_by_ally','global_kills_without_death',
]);
const DOUBLE_KEYS = new Set(['double_kill_air','double_kill_ground','double_kill_ship','multi_kill_air']);
const SOURCE_FILE = /^streaks_[a-z0-9_]+\.avif$/u;
const HASH = /^[a-f0-9]{64}$/u;
const ASSET_URL = /^\.\.\/assets\/replay-award-[a-z0-9_]+\.[a-f0-9]{16}\.avif$/u;

export function awardIconKey(event) {
  if (event?.kind === 'award') return AWARD_KEYS.has(event.award) ? event.award : null;
  if (event?.kind === 'double') return DOUBLE_KEYS.has(event.awardKey) ? event.awardKey : null;
  if (event?.kind === 'multi' && Number.isSafeInteger(event.count) && event.count >= 3) {
    return event.awardKey === undefined || event.awardKey === 'multi_kill_air' ? 'multi_kill_air' : null;
  }
  return null;
}

export async function stageAwardIcons({privateRoot,put,icons,iconProof}) {
  const [{default:assert},{createHash},{readFile},{resolve}] = await Promise.all([
    import('node:assert/strict'),import('node:crypto'),import('node:fs/promises'),import('node:path'),
  ]);
  const directory = resolve(privateRoot,'award-icons');
  const optionalFile = path => readFile(path).catch(error=>{
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  const evidence = await optionalFile(resolve(directory,'evidence.json'));
  if (evidence === null) return {};
  const {schema,atlasSha256,configSha256,awards,files} = JSON.parse(evidence);
  assert(schema === 1 && HASH.test(atlasSha256) && HASH.test(configSha256), 'Invalid native award evidence');
  const layersByAward = Object.entries(awards);
  const validated = new Map();
  for (const [key,layers] of layersByAward) {
    assert((AWARD_KEYS.has(key) || DOUBLE_KEYS.has(key)) && Array.isArray(layers) && layers.length >= 2 && layers.length <= 5,
      `Invalid native award style: ${key}`);
    for (const {file,box} of layers) {
      assert(SOURCE_FILE.test(file) && Array.isArray(box) && box.length === 4 &&
        box.every(value=>Number.isFinite(value) && value >= 0 && value <= 100) &&
        box[2] > 0 && box[3] > 0 && box[0]+box[2] <= 100 && box[1]+box[3] <= 100,
      `Invalid native award layer: ${key}`);
      if (validated.has(file)) continue;
      const proof = Object.hasOwn(files,file) ? files[file] : null;
      assert(proof && HASH.test(proof.sha256) && Number.isSafeInteger(proof.bytes), `Missing native award source proof: ${file}`);
      const bytes = await optionalFile(resolve(directory,file));
      if (bytes !== null) {
        assert(bytes.length === proof.bytes && bytes.length < 64_000 && bytes.subarray(4,12).toString('ascii') === 'ftypavif' &&
          createHash('sha256').update(bytes).digest('hex') === proof.sha256, `Invalid native award AVIF: ${file}`);
      }
      validated.set(file,bytes);
    }
  }
  const result = {};
  const staged = new Map();
  for (const [key,layers] of layersByAward) {
    if (!layers.every(({file})=>validated.get(file) !== null)) continue;
    const browserLayers = [];
    for (const {file,box} of layers) {
      if (!staged.has(file)) {
        const name = `award-${file.slice(0,-5)}`;
        assert(!Object.hasOwn(icons,name), `Duplicate native award asset: ${name}`);
        const {sha256,bytes} = files[file];
        const url = await put(name,'avif',validated.get(file));
        assert.equal(url,`../assets/replay-${name}.${sha256.slice(0,16)}.avif`);
        staged.set(file,url);
        icons[name] = url;
        iconProof[name] = {path:`gameuiskin/${file}`,sha256,bytes,archiveSha256:atlasSha256,configSha256};
      }
      browserLayers.push({src:staged.get(file),box});
    }
    result[key] = browserLayers;
  }
  return result;
}

function badgeStack(layers,document,assetURL) {
  const stack = document.createElement('span');
  stack.className = 'event-award-stack';
  stack.setAttribute('aria-hidden','true');
  for (const {src,box} of layers) {
    const image = document.createElement('img');
    image.alt = '';
    image.decoding = 'async';
    for (const [index,property] of ['left','top','width','height'].entries()) image.style[property] = `${box[index]}%`;
    image.src = assetURL(src);
    stack.append(image);
  }
  return stack;
}

export function renderAwardIcon(event,awardIcons,label,{ownerDocument = globalThis.document,assetURL = value=>value} = {}) {
  const document = ownerDocument;
  const key = awardIconKey(event);
  if (!key || !awardIcons || !Object.hasOwn(awardIcons,key)) return null;
  const layers = awardIcons[key];
  if (!Array.isArray(layers) || !layers.length || !layers.every(({src})=>ASSET_URL.test(src))) return null;
  const widget = document.createElement('span');
  widget.className = 'event-award';
  const small = badgeStack(layers,document,assetURL);
  const preview = document.createElement('span');
  if (typeof preview.showPopover !== 'function') {
    widget.append(small);
    return widget;
  }
  const trigger = document.createElement('button');
  trigger.className = 'event-award-trigger';
  trigger.type = 'button';
  trigger.setAttribute('aria-label',`放大图标：${label}`);
  trigger.setAttribute('aria-expanded','false');
  preview.className = 'event-award-preview';
  preview.setAttribute('popover','auto');
  preview.setAttribute('aria-hidden','true');
  trigger.popoverTargetElement = preview;
  trigger.append(small);
  preview.append(badgeStack(layers,document,assetURL));
  widget.append(trigger,preview);
  let pinned = false;
  let leaveTimer;
  const isOpen = ()=>preview.matches(':popover-open');
  const hide = ()=>{ if (isOpen()) preview.hidePopover(); };
  const show = ()=>{
    if (isOpen()) return;
    preview.showPopover();
    const anchor = trigger.getBoundingClientRect();
    const {width,height} = preview.getBoundingClientRect();
    const viewport = document.documentElement;
    preview.style.left = `${Math.max(8,Math.min(anchor.left + (anchor.width-width)/2,viewport.clientWidth-width-8))}px`;
    preview.style.top = `${anchor.top >= height+14 ? anchor.top-height-6 : Math.max(8,Math.min(anchor.bottom+6,viewport.clientHeight-height-8))}px`;
  };
  const stopLeaving = ()=>clearTimeout(leaveTimer);
  const scheduleHide = event=>{
    if (event.pointerType !== 'mouse') return;
    stopLeaving();
    leaveTimer = setTimeout(()=>{if (!pinned && !trigger.matches(':focus-visible')) hide();},120);
  };
  trigger.addEventListener('pointerenter',event=>{if (event.pointerType === 'mouse') { stopLeaving(); show(); }});
  trigger.addEventListener('pointerleave',scheduleHide);
  preview.addEventListener('pointerenter',stopLeaving);
  preview.addEventListener('pointerleave',scheduleHide);
  trigger.addEventListener('focus',()=>{if (trigger.matches(':focus-visible')) show();});
  trigger.addEventListener('blur',hide);
  trigger.addEventListener('click',event=>{
    event.preventDefault();
    event.stopPropagation();
    if (pinned && isOpen()) hide();
    else { show(); pinned = true; }
  });
  preview.addEventListener('click',event=>{event.stopPropagation(); hide();});
  preview.addEventListener('toggle',()=>{
    const open = isOpen();
    if (!open) pinned = false;
    trigger.setAttribute('aria-expanded',String(open));
  });
  small.addEventListener('error',()=>{hide(); widget.hidden = true;},true);
  return widget;
}
