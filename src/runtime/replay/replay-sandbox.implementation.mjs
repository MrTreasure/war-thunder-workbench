import { BATTLE_FILTER_OPTIONS, FINAL_FIELDS, GAP_MS, MAP_INK, SCORE_GLYPHS, SHOT_PULSE_MS, activeContactsAt, activeProjectileTrails, activeShotsAt, battleEventIndex, battleEventMatches, captureStateAt, combatLabel, firstDeployment, isCombatAward, killPositionAt, lowerBound, mapDeathPoints, matchesFireFocus, orderedBattleEvents, playerSorties, playerTrailWindow, positionAt, projectileCue, projectileDirection, projectilesForFocus, replayStatsNickname, revealedBattleEventCount, revealedKillCount, teamColorIndex, timeText, trackColorIndex, trailSegments, verifiedDamageLinks, verifiedHitLocations } from './replay-model.implementation.mjs';
import { projectileMarkerIcon } from './replay-model.implementation.mjs';

import { buildBattlefieldPressure, lookupBattlefieldPressure, shadeBattlefieldPressure } from './battlefield-pressure.mjs';
import { defaultMapCamera, mapProjection, mapWheelZoom, MAX_MAP_ZOOM, zoomMap } from './map-camera.mjs';
import { renderAwardIcon } from './award-icons.mjs';

export function mountReplaySandbox(root, asset, matches, {initialSession,basic = false,browserDetails = false,demo = false,recentStatsHref,onExit} = {}) {
const document = root.ownerDocument ?? root;
const window = document.defaultView;
const lifetime = new AbortController();
const {signal} = lifetime;
const node = id => root.getElementById(id);
const canvas = node('map');
const context = canvas?.getContext('2d');
if (!window || !asset || !context || !matches.length) throw Error('浏览器无法初始化复盘地图。');
const trackInk = MAP_INK;
const statLabels = {score:'分数',airKills:'击落飞机',groundKills:'击毁地面载具',assists:'助攻',captures:'占领区域',deaths:'损失'};
const projectileColors = {outgoing:'#ffdb8b',incoming:'#ff8875',near:'#ffc68d',other:'#a3edf6'};
const imageCache = new Map();
const tintedCache = new Map();
const eventFilterOptions = Object.entries(BATTLE_FILTER_OPTIONS);
const eventFilterKinds = new Set(eventFilterOptions.map(([kind])=>kind));
let match, map, tracks, mapImage, selected = null, follow = -1, time = 0, full = false, nextFrame = 0, lastTick = 0;
let visibleUnits = [], visibleDeaths = [], deathPoints = [], hitPoints = [], damageLinks = [], deployment = 0, hovered, markerMode = 'icons', revealed = 0;
let battleEvents = [], eventRows = [], eventTicks = [];
let eventRowsByKey = new Map(), eventsByType = new Map(), trackTrails = new Map();
let viewerTeam = 0, rosterRows = new Map();
let visibleProjectiles = [];
let damageProjectileIndices = new Set();
let overlayTicks = [], overlayShown = 0, activeContacts = new Set();
let pressureEnabled = false, pressureGrid, pressureFrame, pressurePick;
const pressureSurface = document.createElement('canvas');
const pressureContext = pressureSurface.getContext('2d');
const playbackRates = [.5,1,2,4,8,16];
let playbackRateIndex = 1;
let camera = defaultMapCamera(), drag, suppressMapClick = false, mapPointer, gestureScale;

function playbackRateChange(delta) {
  playbackRateIndex = Math.max(0,Math.min(playbackRates.length-1,playbackRateIndex+delta));
  node('speed-value').textContent = `${playbackRates[playbackRateIndex]}×`;
  node('speed-down').disabled = playbackRateIndex === 0;
  node('speed-up').disabled = playbackRateIndex === playbackRates.length-1;
}

function syncCameraControls() {
  node('zoom-out').disabled = camera.zoom === 1;
  node('zoom-reset').disabled = camera.zoom === 1;
  node('zoom-reset').textContent = `${Math.round(camera.zoom*100)}%`;
  node('zoom-in').disabled = camera.zoom === MAX_MAP_ZOOM;
  canvas.dataset.zoomed = String(camera.zoom > 1);
}

function currentCrop() { return full ? [0,0,1,1] : map.crop; }

function changeZoom(zoom, anchorX, anchorY) {
  if (!match) return;
  const {width,height} = canvas.getBoundingClientRect();
  if (!width || !height) return;
  camera = zoomMap(currentCrop(),width,height,camera,zoom,anchorX,anchorY);
  syncCameraControls();
  render();
}

function mapEventPoint(event,bounds = canvas.getBoundingClientRect()) {
  if (event.type.startsWith('gesture') && event.clientX === 0 && event.clientY === 0 && mapPointer) return mapPointer;
  if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
    return [event.clientX-bounds.left,event.clientY-bounds.top];
  }
  return mapPointer ?? [bounds.width/2,bounds.height/2];
}

function image(source) {
  if (!imageCache.has(source)) {
    const element = new window.Image();
    element.addEventListener('load', render, {signal});
    element.addEventListener('error', () => {
      node('status').textContent = '地图或图标资源未加载，请刷新。'; node('status').hidden = false;
    }, {signal});
    element.src = source;
    imageCache.set(source, element);
  }
  return imageCache.get(source);
}

function drawIcon(name, x, y, size, color = 0, silhouette = false) {
  const icon = image(asset.icons[name]);
  if (icon.complete && icon.naturalWidth && icon.naturalHeight) {
    const scale = size / Math.max(icon.naturalWidth, icon.naturalHeight);
    const width = icon.naturalWidth * scale, height = icon.naturalHeight * scale;
    const key = `${name}/${color}/${silhouette}`;
    if (color && !tintedCache.has(key)) {
      const marker = document.createElement('canvas');
      marker.width = icon.naturalWidth * 3;
      marker.height = icon.naturalHeight * 3;
      const layer = marker.getContext('2d');
      if (layer) {
        layer.fillStyle = trackInk[color];
        layer.fillRect(0, 0, marker.width, marker.height);
        if (!silhouette) {
          layer.globalCompositeOperation = 'multiply';
          layer.drawImage(icon, 0, 0, marker.width, marker.height);
        }
        layer.globalCompositeOperation = 'destination-in';
        layer.drawImage(icon, 0, 0, marker.width, marker.height);
        tintedCache.set(key, marker);
      }
    }
    context.drawImage(tintedCache.get(key) ?? icon, x - width / 2, y - height / 2, width, height);
    return true;
  }
  return false;
}

function drawProjectileMarker(icon,kind,x,y,angle,color) {
  if (angle===null) return;
  context.save(); context.translate(x,y);
  context.rotate(angle);
  context.shadowColor='#12181c'; context.shadowBlur=2;
  const marker=projectileMarkerIcon(asset.icons,icon,kind);
  if (!marker || !drawIcon(marker,0,0,24)) {
    context.setLineDash([]);
    context.beginPath(); context.moveTo(-4,4); context.lineTo(0,-3); context.lineTo(4,4);
    context.strokeStyle='#1a2020'; context.lineWidth=4; context.stroke();
    context.strokeStyle=color; context.lineWidth=2; context.stroke();
  }
  context.restore();
}

function captureIcon(point, team) {
  return team ? `${point}_${teamColorIndex(team,viewerTeam) === 2 ? 'enemy' : 'ally'}` : point;
}

function drawPressure(crop, x, y, scale) {
  if (!pressureEnabled) return;
  const frameTime = time >= match.duration ? time : Math.floor(time / 100) * 100;
  const frame = `${match.session}:${full}:${frameTime}`;
  if (pressureFrame !== frame) {
    pressureFrame = frame;
    pressureGrid = buildBattlefieldPressure({tracks:match.tracks,time:frameTime,map:{crop},spanMeters:map.spanMeters,duration:match.duration});
    if (pressureGrid && pressureContext) {
      const width = Math.min(384, pressureGrid.cols * 8), height = Math.min(384, pressureGrid.rows * 8);
      if (pressureSurface.width !== width) pressureSurface.width = width;
      if (pressureSurface.height !== height) pressureSurface.height = height;
      const image = pressureContext.createImageData(width, height);
      shadeBattlefieldPressure(pressureGrid, width, height, viewerTeam, image.data);
      pressureContext.putImageData(image, 0, 0);
    }
  }
  if (!pressureGrid) return;
  if (pressureContext) {
    context.save();
    context.imageSmoothingEnabled = true;
    context.drawImage(pressureSurface, x(crop[0]), y(crop[1]), (crop[2] - crop[0]) * scale, (crop[3] - crop[1]) * scale);
    context.restore();
  }
  const output = node('pressure-readout');
  const nearby = pressurePick ? lookupBattlefieldPressure(pressureGrid,...pressurePick,viewerTeam) : null;
  output.hidden = !nearby;
  if (!nearby) return;
  const colU = crop[0]+nearby.col*stepU, rowV = crop[1]+nearby.row*stepV;
  context.strokeStyle = '#fff0ca'; context.lineWidth = 1.5;
  context.strokeRect(x(colU),y(rowV),width,height);
  const counts = viewerTeam === 2 ? [nearby.team2Count,nearby.team1Count] : [nearby.team1Count,nearby.team2Count];
  const nearest = nearby.nearestFriendlySlot === null ? '' : ` · 最近队友：${playerLabel(nearby.nearestFriendlySlot)}`;
  const sides = [teamLabel(viewerTeam || 1),teamLabel(viewerTeam === 2 ? 1 : 2)];
  const text = counts.some(Boolean) ? `附近：${sides[0]} ${counts[0]} 辆 · ${sides[1]} ${counts[1]} 辆${nearest}` : '附近暂无可定位的地面载具';
  if (output.textContent !== text) output.textContent = text;
}

function render() {
  if (!match || signal.aborted) return;
  const area = canvas.getBoundingClientRect();
  const resolution = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(area.width * resolution), height = Math.round(area.height * resolution);
  if (!width || !height) return;
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  context.setTransform(resolution, 0, 0, resolution, 0, 0);
  context.fillStyle = '#161e26';
  context.fillRect(0, 0, area.width, area.height);
  const crop = currentCrop();
  const {left,top,visibleWidth,visibleHeight,scale,originX,originY,panX,panY} = mapProjection(crop,area.width,area.height,camera);
  camera.panX = panX; camera.panY = panY;
  const x = value => originX + value * scale, y = value => originY + value * scale;
  context.save();
  context.beginPath(); context.rect(left,top,visibleWidth,visibleHeight); context.clip();
  if (mapImage.complete && mapImage.naturalWidth) context.drawImage(mapImage, originX, originY, scale, scale);
  drawPressure(crop,x,y,scale);
  const captures = captureStateAt(match.captures,time);
  activeContacts = activeContactsAt(match.contacts,time,viewerTeam,tracks);
  for (const mark of map.marks) {
    const px = x(mark.x), py = y(mark.y);
    if (mark.kind === 'spawn') {
      drawIcon(mark.icon,px,py,31,teamColorIndex(match.spawnTeams[mark.team-1],viewerTeam),true);
    } else drawIcon(captureIcon(mark.icon,captures.get(mark.icon)?.team),px,py,21);
  }

  const drawTrails = node('trails').checked;
  const fullTrail = node('full-trail').checked;
  visibleUnits = [];
  const followedUnits = [];
  node('tracked-legend').hidden = follow < 0;
  for (const track of match.tracks) {
    const color = trackColorIndex(track, follow, viewerTeam);
    const followed = color === 3;
    const position = positionAt(track, time);
    const trail = drawTrails && playerTrailWindow(time,match.duration,track.player,follow,fullTrail);
    if (trail) {
      const [startTime,endTime] = trail;
      context.lineCap = 'round';
      context.strokeStyle = trackInk[color];
      context.beginPath();
      let previous;
      for (const segment of trackTrails.get(track.id)) {
        if (segment[0][0] > endTime) break;
        if (segment.at(-1)[0] < startTime) continue;
        const first = lowerBound(segment,startTime);
        for (let index = first; index < segment.length && segment[index][0] <= endTime; index++) {
          const point = segment[index];
          if (index === first) context.moveTo(x(point[1]),y(point[2]));
          else context.lineTo(x(point[1]),y(point[2]));
          previous = point;
        }
      }
      if (endTime === time && position && previous && time-previous[0] <= GAP_MS) context.lineTo(x(position[1]),y(position[2]));
      context.globalAlpha = followed ? .95 : .65;
      context.lineWidth = followed ? 2.4 : 1.5; context.stroke(); context.globalAlpha = 1;
    }
    if (!position) continue;
    const px = x(position[1]), py = y(position[2]);
    if (px < left || py < top || px > left + visibleWidth || py > top + visibleHeight) continue;
    (followed ? followedUnits : visibleUnits).push({px,py,track,color});
  }
  visibleUnits.push(...followedUnits);
  for (const {px,py,track,color} of visibleUnits) {
    const followed = color === 3;
    if (markerMode === 'icons') {
      drawIcon(track.icon,px,py,followed ? 18 : 15,color);
    } else {
      context.font = '700 12px WTSymbols, WTCondensed, "Microsoft YaHei", "PingFang SC", sans-serif';
      context.textAlign = 'center'; context.textBaseline = 'middle'; context.lineWidth = 3.8; context.lineJoin = 'round';
      context.strokeStyle = '#101418'; context.fillStyle = trackInk[color];
      context.strokeText(track.short, px, py, 142); context.fillText(track.short, px, py, 142);
    }
  }
  for (const {px,py,track,color} of visibleUnits) {
    if (activeContacts.has(track.id)) drawIcon('detected',px,py-(markerMode === 'names' || color === 3 ? 15 : 13),12);
  }
  const onlyFocused = node('focus-fire').checked;
  const showLinks = node('links').checked;
  if (showLinks) for (const {time:stamp,key,attacker,victim,source,target} of damageLinks.slice(revealedKillCount(damageLinks,time-8500),revealedKillCount(damageLinks,time))) {
    const focused = key === selected;
    if (!focused && (time-stamp>5200 || (onlyFocused && follow>=0 && attacker!==follow && victim!==follow))) continue;
    context.save(); context.lineCap = 'round';
    context.beginPath(); context.moveTo(x(source[1]),y(source[2])); context.lineTo(x(target[1]),y(target[2]));
    context.setLineDash([1,5]); context.lineWidth = focused ? 3.3 : 2.4;
    context.strokeStyle = focused ? '#eadbff' : '#c6a6f2'; context.stroke(); context.restore();
  }
  for (const layer of [{control:'shots',events:match.shots,color:'#ffdb8b'}, {control:'hits',events:hitPoints,color:'#ff8875'}]) {
    if (!node(layer.control).checked) continue;
    for (const event of activeShotsAt(layer.events,time)) {
      const track = tracks.get(event.track);
      if (!matchesFireFocus(track,follow,onlyFocused)) continue;
      const point = event.point ?? killPositionAt(track,event.time);
      const age = (time-event.time)/SHOT_PULSE_MS;
      context.save(); context.globalAlpha = (1-age)*.9;
      if (layer.control === 'hits') context.setLineDash([3,2]);
      context.beginPath(); context.arc(x(point[1]),y(point[2]),7+age*10,0,Math.PI*2);
      context.lineWidth = 2; context.strokeStyle = layer.color; context.stroke();
      context.restore();
    }
  }
  const estimatedKills = new Set();
  if (node('projectiles').checked) for (const {points,angle,opacity,direction,kind,icon,killIndex} of activeProjectileTrails(visibleProjectiles,time,follow)) {
    const color=projectileColors[direction];
    const estimated=kind==='estimated';
    if (killIndex!==undefined) estimatedKills.add(killIndex);
    context.save(); context.globalAlpha = opacity;
    context.beginPath(); context.moveTo(x(points[0][1]),y(points[0][2]));
    for (const [,mapX,mapY] of points.slice(1)) context.lineTo(x(mapX),y(mapY));
    context.lineCap = 'round'; context.lineJoin = 'round';
    if (estimated) context.setLineDash([6,4]);
    else if (direction==='near') context.setLineDash([1,4]);
    context.lineWidth = 4; context.strokeStyle = '#1a2020'; context.stroke();
    context.lineWidth = 2; context.strokeStyle = color; context.stroke();
    const [,tipX,tipY]=points.at(-1);
    drawProjectileMarker(icon,kind,x(tipX),y(tipY),angle,color);
    context.restore();
  }

  visibleDeaths = [];
  const showDeaths = node('deaths').checked;
  for (const {event,index,source,target} of deathPoints) {
    if (event.time > time) break;
    const key = `kill:${index}`;
    const focused = key === selected;
    const px = x(target[1]), py = y(target[2]);
    const recent = time-event.time <= (focused ? 8500 : 5200);
    if (source && showLinks && !estimatedKills.has(index) && recent && (focused || follow < 0 || event.killer === follow || event.victim === follow)) {
      context.beginPath(); context.moveTo(x(source[1]),y(source[2])); context.lineTo(px,py);
      context.setLineDash([5,4]); context.lineWidth = focused ? 3 : 1.8; context.strokeStyle = focused ? '#fff3bc' : '#f8cb79'; context.stroke(); context.setLineDash([]);
    }
    if (!showDeaths || px < left || py < top || px > left+visibleWidth || py > top+visibleHeight) continue;
    context.save();
    context.globalAlpha = focused ? .88 : recent ? .48 : .27;
    drawIcon('death',px,py,focused ? 21 : recent ? 15 : 11,teamColorIndex(match.players[event.victim]?.team,viewerTeam));
    context.restore();
    visibleDeaths.push({px,py,key,time:event.time});
  }
  context.restore();
  showUnit(visibleUnits.find(entry => entry.track.id === hovered)?.track ?? visibleUnits.find(entry => entry.track.player === follow)?.track);
}

function showUnit(track) {
  const panel = node('map-readout');
  if (!track) { panel.hidden = true; return; }
  node('map-player').textContent = playerLabel(track.player);
  node('map-vehicle').textContent = track.model;
  node('map-contact').hidden = !activeContacts.has(track.id);
  panel.dataset.team = trackColorIndex(track, follow, viewerTeam);
  panel.hidden = false;
}

function syncControls() {
  node('elapsed').textContent = timeText(time);
  node('timeline').value = String(time);
  node('timeline').setAttribute('aria-valuetext', timeText(time));
  node('play').setAttribute('aria-label', nextFrame ? '暂停' : '播放');
  node('play-icon').src = nextFrame ? asset.icons.pause : asset.icons.play;
  syncFeed();
  syncOverlayTicks();
  render();
}

function stop() {
  if (nextFrame) window.cancelAnimationFrame(nextFrame);
  nextFrame = 0; lastTick = 0;
}

function tick(at) {
  if (lastTick) time = Math.min(match.duration, time + (at - lastTick) * playbackRates[playbackRateIndex]);
  lastTick = at;
  nextFrame = time < match.duration ? window.requestAnimationFrame(tick) : 0;
  syncControls();
}

function seek(value, key = null) {
  stop();
  time = Math.max(0, Math.min(match.duration, value));
  eventRowsByKey.get(selected)?.removeAttribute('aria-current');
  selected = key;
  syncControls();
  eventRowsByKey.get(key)?.setAttribute('aria-current','true');
}

function playerLabel(player) { return match.players[player]?.name ?? '未记录玩家'; }

function teamLabel(team) {
  if (viewerTeam) return team === viewerTeam ? '我方' : '敌方';
  return team === 1 ? '一队' : '二队';
}

function syncOverlayTicks() {
  const count = revealedKillCount(overlayTicks,time);
  const ticks = node('ticks');
  for (let index = overlayShown; index < count; index++) {
    const event = overlayTicks[index];
    if (!event.marker) {
      event.marker = document.createElement('i');
      event.marker.className = event.projectile ? 'projectile-tick' : event.point ? 'capture-tick' : event.track ? 'shot-tick' : 'spot-tick';
      if (event.point) event.marker.dataset.team = teamColorIndex(event.team,viewerTeam);
      event.marker.style.left = `${event.time/match.duration*100}%`;
    }
    ticks.append(event.marker);
  }
  for (let index = count; index < overlayShown; index++) overlayTicks[index].marker.remove();
  overlayShown = count;
}

function rosterCell(row, tag, label) {
  const element = document.createElement(tag);
  element.textContent = label;
  if (tag === 'th') element.scope = 'col';
  row.append(element);
  return element;
}

function resultIcon(name, alt = '') {
  const icon = document.createElement('img');
  icon.src = asset.icons[name]; icon.alt = alt;
  return icon;
}

const rosterDialog = node('battle-results');
const sortiePreview = node('sortie-preview');
let sortieAnchor = null, sortieToggle = null, sortiePinned = false, sortieDismissal = 0;

function closeSortiePreview() {
  clearTimeout(sortieDismissal);
  sortieAnchor?.removeAttribute('aria-describedby');
  sortieToggle?.setAttribute('aria-expanded','false');
  sortieAnchor = null; sortieToggle = null; sortiePinned = false;
  sortiePreview.hidden = true;
}

function positionSortiePreview() {
  if (!sortieAnchor) return;
  const anchor = sortieAnchor.getBoundingClientRect();
  const bounds = rosterDialog.getBoundingClientRect();
  const frame = node('roster').getBoundingClientRect();
  if (anchor.bottom <= frame.top || anchor.top >= frame.bottom || !sortieAnchor.isConnected) { closeSortiePreview(); return; }
  const {width,height} = sortiePreview.getBoundingClientRect();
  const inset = 8;
  const left = Math.max(inset,Math.min(anchor.left-bounds.left,bounds.width-width-inset));
  const below = anchor.bottom-bounds.top+4;
  const above = anchor.top-bounds.top-height-4;
  const top = below+height <= bounds.height-inset ? below : Math.max(inset,above);
  sortiePreview.style.left = `${left-rosterDialog.clientLeft}px`;
  sortiePreview.style.top = `${top-rosterDialog.clientTop}px`;
}

function showSortiePreview(slot, anchor, toggle, sorties, pinned = false) {
  clearTimeout(sortieDismissal);
  if (sortiePinned && !pinned) return;
  if (sortieAnchor !== anchor) {
    closeSortiePreview();
    sortieAnchor = anchor; sortieToggle = toggle;
    anchor.setAttribute('aria-describedby',sortiePreview.id);
    toggle.setAttribute('aria-expanded','true');
    node('sortie-title').textContent = playerLabel(slot);
    const list = node('sortie-list');
    list.hidden = !sorties.length;
    list.replaceChildren(...sorties.map(({card,count}) => {
      const vehicle = match.vehicleCards[card];
      const item = document.createElement('li');
      const label = document.createElement('span'); label.textContent = vehicle.name;
      item.append(resultIcon(vehicle.icon),label);
      if (count > 1) {
        const times = document.createElement('small'); times.textContent = `×${count}`;
        times.setAttribute('aria-label',`出击 ${count} 次`);
        item.append(times);
      }
      return item;
    }));
    node('sortie-empty').hidden = Boolean(sorties.length);
    sortiePreview.hidden = false;
    sortiePreview.scrollTop = 0;
  }
  sortiePinned = pinned;
  positionSortiePreview();
}

function deferSortieClose() {
  if (sortiePinned) return;
  clearTimeout(sortieDismissal);
  sortieDismissal = setTimeout(closeSortiePreview,180);
}

function makeRoster() {
  closeSortiePreview();
  rosterRows = new Map();
  const final = match.final;
  node('missing-final').hidden = final !== null;
  const teams = viewerTeam === 2 ? [2,1] : [1,2];
  const entries = Object.entries(match.players).map(([slot, player]) => [Number(slot),player]);
  const tables = teams.map((team,index) => {
    const table = document.createElement('table');
    table.dataset.team = teamColorIndex(team, viewerTeam);
    const fields = index === 0 ? [...FINAL_FIELDS].reverse().concat('name') : ['name',...FINAL_FIELDS];
    const players = entries.filter(([,player]) => player.team === team).sort(([first],[second]) =>
      (final ? final[second].score - final[first].score : 0) || first - second);
    const label = document.createElement('span'); label.textContent = `${teamLabel(team)} · ${players.length} 人`;
    const emblem = resultIcon(index === 0 ? 'allies' : 'axis');
    table.createCaption().append(...(index === 0 ? [label,emblem] : [emblem,label]));
    const header = table.createTHead().insertRow();
    for (const field of fields) {
      const cell = rosterCell(header,'th',field === 'name' ? '玩家' : '');
      cell.dataset.field = field;
      if (field !== 'name') {
        cell.title = statLabels[field]; cell.setAttribute('aria-label',statLabels[field]);
        const glyph = document.createElement('span'); glyph.className = 'score-glyph';
        glyph.setAttribute('aria-hidden','true'); glyph.textContent = SCORE_GLYPHS[field]; cell.append(glyph);
      }
      if (field === 'score' && final) cell.setAttribute('aria-sort','descending');
    }
    const body = table.createTBody();
    for (const [slot,player] of players) {
      const row = body.insertRow();
      row.dataset.self = String(slot === match.viewer);
      const select = document.createElement('button');
      select.type = 'button'; select.className = 'roster-player';
      const name = document.createElement('span'); name.textContent = player.name;
      select.append(name);
      if (slot === match.viewer) {
        const badge = document.createElement('small'); badge.textContent = '我'; select.append(badge);
      }
      const sorties = playerSorties(match.tracks,slot);
      const toggle = document.createElement('button');
      toggle.type = 'button'; toggle.className = 'roster-sorties';
      toggle.setAttribute('aria-label',`查看 ${player.name} 的本局出击载具`);
      toggle.setAttribute('aria-controls',sortiePreview.id);
      toggle.setAttribute('aria-expanded','false');
      toggle.append(resultIcon('medium'));
      row.addEventListener('pointerenter',event => { if (event.pointerType === 'mouse' || event.pointerType === 'pen') showSortiePreview(slot,select,toggle,sorties); });
      row.addEventListener('pointerleave',() => { if (sortieAnchor === select) deferSortieClose(); });
      select.addEventListener('focus',() => { if (select.matches(':focus-visible')) showSortiePreview(slot,select,toggle,sorties); });
      select.addEventListener('blur',() => { if (sortieAnchor === select) deferSortieClose(); });
      toggle.addEventListener('click',event => {
        event.stopPropagation();
        if (sortiePinned && sortieToggle === toggle) closeSortiePreview();
        else showSortiePreview(slot,select,toggle,sorties,true);
      });
      row.addEventListener('click', () => { setFollow(slot); rosterDialog.close(); });
      for (const field of fields) {
        const cell = rosterCell(row,'td',field === 'name' ? '' : String(final?.[slot]?.[field] ?? '—'));
        cell.dataset.field = field;
        if (field === 'name') {
          const controls = document.createElement('div'); controls.className = 'roster-name-cell';
          controls.append(select,toggle);
          const approvedName = !demo && recentStatsHref && replayStatsNickname(player);
          if (approvedName) {
            const stats = document.createElement('a');
            stats.href = recentStatsHref(approvedName); stats.target = '_blank'; stats.rel = 'noopener noreferrer';
            stats.className = 'roster-stats'; stats.textContent = '查看战绩 ↗';
            stats.setAttribute('aria-label',`在新标签页查看 ${approvedName} 的最近战绩`);
            stats.addEventListener('click',event => event.stopPropagation());
            controls.append(stats);
          }
          cell.append(controls);
        }
      }
      rosterRows.set(slot,{row,select});
    }
    return table;
  });
  node('roster').replaceChildren(...tables);
  node('results-subtitle').textContent = `${map.mode} · ${map.name} · ${timeText(match.duration)}`;
  syncRosterSelection();
}

function syncRosterSelection() {
  node('clear-follow').disabled = follow < 0;
  node('follow-label').textContent = follow < 0 ? '' : `跟踪：${playerLabel(follow)}`;
  node('stop-following').hidden = follow < 0;
  node('full-trail-control').hidden = follow < 0;
  node('focus-fire-control').hidden = follow < 0;
  node('full-trail').disabled = !node('trails').checked;
  syncProjectileNavigation();
  for (const [slot,{row,select}] of rosterRows) {
    const active = slot === follow;
    row.dataset.followed = String(active);
    select.setAttribute('aria-pressed',String(active));
  }
}

function syncProjectileNavigation() {
  const onlyFocused = node('focus-fire').checked && follow >= 0;
  node('other-projectiles').hidden = onlyFocused;
  node('outgoing-projectiles').hidden = follow < 0;
  node('incoming-projectiles').hidden = follow < 0;
  node('near-projectiles').hidden = follow < 0;
  const button = node('next-projectile');
  visibleProjectiles = projectilesForFocus(match.projectiles,follow,onlyFocused);
  button.disabled = !visibleProjectiles.length;
  button.textContent = button.disabled ? '暂无相关弹道' : '下一段弹道';
  const counts = {outgoing:0,incoming:0,near:0,other:0};
  for (const projectile of visibleProjectiles) counts[projectileDirection(projectile,follow)]++;
  button.title = follow >= 0 ? `当前范围 · 射出 ${counts.outgoing} · 命中本车 ${counts.incoming} · 近掠 ${counts.near}` : '';
  const incoming = node('next-incoming');
  incoming.hidden = follow < 0;
  incoming.disabled = follow < 0 || counts.incoming+counts.near===0;
  incoming.textContent = incoming.disabled ? '暂无可辨识来弹' : '下一发来弹';
  incoming.title = `命中本车 ${counts.incoming} · 近掠 ${counts.near}`;
}

function setFollow(slot) {
  follow = slot;
  hovered = undefined;
  syncRosterSelection();
  render();
}

const vehiclePreview = node('vehicle-preview');
const previewImage = node('vehicle-preview-image');
let previewTrigger = null, previewDismissal = 0, touchTrigger = null;

function closeVehiclePreview() {
  clearTimeout(previewDismissal);
  previewTrigger?.removeAttribute('aria-describedby');
  previewTrigger = null; touchTrigger = null; vehiclePreview.hidden = true;
}

function positionVehiclePreview() {
  if (!previewTrigger) return;
  const anchor = previewTrigger.getBoundingClientRect();
  const frame = node('events').getBoundingClientRect();
  const {innerWidth,innerHeight} = window;
  if (!previewTrigger.isConnected || anchor.bottom <= Math.max(0,frame.top) || anchor.top >= Math.min(innerHeight,frame.bottom)) { closeVehiclePreview(); return; }
  const {width,height} = vehiclePreview.getBoundingClientRect();
  const gutter = 8;
  const left = Math.max(gutter,Math.min(anchor.left,innerWidth-width-gutter));
  const top = anchor.bottom + gutter + height <= innerHeight - gutter ? anchor.bottom + gutter : Math.max(gutter,anchor.top - height - gutter);
  vehiclePreview.style.left = `${left}px`; vehiclePreview.style.top = `${top}px`;
}

function showVehiclePreview(trigger, card) {
  clearTimeout(previewDismissal);
  if (previewTrigger === trigger) { positionVehiclePreview(); return; }
  closeVehiclePreview();
  previewTrigger = trigger;
  trigger.setAttribute('aria-describedby',vehiclePreview.id);
  node('vehicle-preview-name').textContent = card.name;
  node('vehicle-preview-icon').src = asset.icons[card.icon];
  const metadata = [card.country,card.category,card.rank && `${card.rank} 级`,card.br !== null && `陆战历史 BR ${card.br.toFixed(1)}`].filter(Boolean);
  node('vehicle-preview-meta').textContent = metadata.join(' · ');
  node('vehicle-preview-meta').hidden = !metadata.length;
  previewImage.hidden = true;
  if (card.image) {
    previewImage.src = card.image;
    if (previewImage.complete && previewImage.naturalWidth) previewImage.hidden = false;
  } else previewImage.removeAttribute('src');
  vehiclePreview.hidden = false;
  positionVehiclePreview();
}

function deferVehiclePreviewClose() {
  clearTimeout(previewDismissal);
  previewDismissal = setTimeout(() => {
    if (!touchTrigger && !previewTrigger?.matches(':focus-visible,:hover') && !vehiclePreview.matches(':hover')) closeVehiclePreview();
  },160);
}

previewImage.addEventListener('load',() => {
  if (!previewTrigger || !previewImage.naturalWidth) return;
  previewImage.hidden = false;
});
previewImage.addEventListener('error',() => { previewImage.hidden = true; });
vehiclePreview.addEventListener('pointerenter',() => clearTimeout(previewDismissal));
vehiclePreview.addEventListener('pointerleave',deferVehiclePreviewClose);
window.addEventListener('resize',positionVehiclePreview,{signal});
window.addEventListener('scroll',positionVehiclePreview,{capture:true,passive:true,signal});
root.addEventListener('keydown',event => { if (event.key === 'Escape') closeVehiclePreview(); },{signal});
root.addEventListener('pointerdown',event => {
  if (previewTrigger && !previewTrigger.contains(event.target) && !vehiclePreview.contains(event.target)) closeVehiclePreview();
},{signal});

function participant(player, cardIndex, side, showVehicle = true) {
  const details = document.createElement('span'); details.className = 'participant';
  details.dataset.side = side;
  details.dataset.team = teamColorIndex(match.players[player]?.team,viewerTeam);
  const name = document.createElement('b'); name.textContent = playerLabel(player);
  details.append(name);
  if (!showVehicle) return details;
  const card = match.vehicleCards[cardIndex];
  const vehicle = document.createElement(card ? 'button' : 'span'); vehicle.className = 'event-vehicle';
  if (card) {
    vehicle.type = 'button';
    vehicle.append(resultIcon(card.icon),card.name);
    vehicle.addEventListener('pointerenter',event => { if (event.pointerType === 'mouse') showVehiclePreview(vehicle,card); });
    vehicle.addEventListener('pointerleave',() => { if (previewTrigger === vehicle) deferVehiclePreviewClose(); });
    vehicle.addEventListener('focus',() => { if (vehicle.matches(':focus-visible')) showVehiclePreview(vehicle,card); });
    vehicle.addEventListener('blur',() => { if (previewTrigger === vehicle) deferVehiclePreviewClose(); });
    vehicle.addEventListener('click',event => {
      if (event.pointerType === 'mouse' || event.detail === 0) { showVehiclePreview(vehicle,card); return; }
      if (touchTrigger === vehicle) { closeVehiclePreview(); return; }
      showVehiclePreview(vehicle,card); touchTrigger = previewTrigger;
    });
  } else vehicle.textContent = '车型未记录';
  details.append(vehicle);
  return details;
}

function makeEvent(event) {
  const item = document.createElement('li'); item.className = 'event';
  item.dataset.kind = event.kind;
  item.dataset.award = String(isCombatAward(event));
  const button = document.createElement('button'); button.type = 'button'; button.className = 'event-time';
  const stamp = document.createElement('time'); stamp.textContent = timeText(event.time);
  const label = combatLabel(event);
  const victim = event.victim === null ? '' : ` ${playerLabel(event.victim)}`;
  button.setAttribute('aria-label',`跳转至 ${stamp.textContent}：${playerLabel(event.killer)} ${label}${victim}`);
  button.append(stamp);
  const action = document.createElement('span'); action.className = 'event-action';
  const text = document.createElement('strong'); text.textContent = label;
  if (event.kind === 'kill' || event.kind === 'airKill') action.append(resultIcon('kill'));
  if (isCombatAward(event)) {
    const badge = renderAwardIcon(event,asset.awardIcons,label,{ownerDocument:document,assetURL:asset.resolveAwardURL});
    if (badge) action.append(badge);
  }
  action.append(text);
  if (event.weapon) { const weapon = document.createElement('small'); weapon.textContent = event.weapon; action.append(weapon); }
  if (event.key.startsWith('combat:') && damageProjectileIndices.has(Number(event.key.slice(7)))) {
    const estimate = document.createElement('small'); estimate.textContent = '已估算炮弹'; action.append(estimate);
  }
  item.append(button,participant(event.killer,event.attackerCard,'attacker',!isCombatAward(event)),action);
  if (event.victim !== null) item.append(participant(event.victim,event.victimCard,'victim'));
  item.addEventListener('click',click => { if (!click.target.closest('.event-vehicle')) seek(event.time,event.key); });
  const marker = document.createElement('i'); marker.style.left = `${event.time / match.duration * 100}%`;
  return {item,marker};
}

function syncFeed(filterChanged = false) {
  const count = revealedKillCount(battleEvents, time);
  if (count === revealed && !filterChanged) return;
  const list = node('events'), ticks = node('ticks');
  const atTop = filterChanged || list.scrollTop < 3;
  for (let index = revealed; index < count; index++) {
    if (!eventRows[index]) {
      const event = battleEvents[index];
      const {item,marker} = makeEvent(event);
      eventRows[index] = item; eventTicks[index] = marker;
      eventRowsByKey.set(event.key,item);
    }
    eventRows[index].hidden = !battleEventMatches(battleEvents[index],eventFilterKinds);
    list.prepend(eventRows[index]); ticks.append(eventTicks[index]);
  }
  for (let index = count; index < revealed; index++) {
    if (previewTrigger && eventRows[index].contains(previewTrigger)) closeVehiclePreview();
    eventRows[index].remove(); eventTicks[index].remove();
  }
  revealed = count;
  if (filterChanged) for (let index = 0; index < count; index++) eventRows[index].hidden = !battleEventMatches(battleEvents[index],eventFilterKinds);
  const visibleCount = revealedBattleEventCount(eventsByType,eventFilterKinds,time);
  node('kill-count').textContent = String(visibleCount);
  node('empty-events').textContent = eventFilterKinds.size === 0 ? '请选择要显示的消息类型' : eventFilterKinds.size === eventFilterOptions.length ? '当前时间暂无对战记录' : '当前时间暂无此类消息';
  node('empty-events').hidden = visibleCount > 0;
  list.hidden = visibleCount === 0;
  if (atTop) list.scrollTop = 0;
  positionVehiclePreview();
}

function choose(index) {
  closeVehiclePreview();
  stop();
  match = matches[index]; map = asset.maps[match.map]; tracks = new Map(match.tracks.map(track => [track.id, track]));
  trackTrails = new Map(match.tracks.map(track=>[track.id,trailSegments(track.points)]));
  viewerTeam = match.players[match.viewer]?.team ?? ([1, 2].includes(match.selfTeam) ? match.selfTeam : 0);
  pressureFrame = null; pressurePick = null;
  camera = defaultMapCamera(); drag = undefined;
  syncCameraControls();
  node('pressure-readout').hidden = true;
  mapImage = image(map.image); selected = null; follow = match.viewer ?? -1; deployment = firstDeployment(match.tracks); time = deployment; full = false; hovered = undefined;
  deathPoints = mapDeathPoints(match.kills,tracks);
  hitPoints = verifiedHitLocations(match,tracks);
  damageLinks = verifiedDamageLinks(match.combat,tracks);
  damageProjectileIndices = new Set(match.projectiles.filter(projectile=>projectile.damageIndex!==undefined).map(projectile=>projectile.damageIndex));
  const estimatedKills = match.projectiles.filter(projectile=>projectile.killIndex!==undefined).length;
  node('projectile-summary').textContent = `本局估算炮弹 ${estimatedKills+damageProjectileIndices.size} 发（击毁 ${estimatedKills} · 击伤 ${damageProjectileIndices.size}）`;
  node('deployment').style.setProperty('--wt-deployment',`${deployment/match.duration*100}%`);
  node('deployment').textContent = `首车进场 ${timeText(deployment)}`;
  node('deployment').title = `跳到首辆地面载具进场（${(deployment/1000).toFixed(2)} 秒）`;
  node('map-name').textContent = map.name;
  node('map-mode').textContent = map.mode;
  if (root === document) document.title = `${map.name} · 战雷工作台`;
  const official = node('official-replay');
  official.hidden = demo;
  const decoderSource = node('decoder-source');
  if (decoderSource && asset.decoderSource) {
    decoderSource.href = asset.decoderSource;
    decoderSource.hidden = false;
  }
  if (!demo) {
    const roomId = BigInt(`0x${match.session}`).toString(10);
    official.href = `https://warthunder.com/en/tournament/replay/${roomId}`;
    official.textContent = `录像 ID ${roomId} ↗`;
  }
  node('demo-tag').hidden = !demo;
  node('full-map').textContent = '全图'; node('full-map').setAttribute('aria-pressed', 'false');
  node('duration').textContent = timeText(match.duration);
  node('timeline').max = String(match.duration); node('timeline').step = '1';
  node('pressure-ally').textContent = `${teamLabel(viewerTeam || 1)}靠近`;
  node('pressure-enemy').textContent = `${teamLabel(viewerTeam === 2 ? 1 : 2)}靠近`;
  makeRoster();
  battleEvents = orderedBattleEvents(match,tracks);
  eventsByType = battleEventIndex(battleEvents);
  eventRows = []; eventTicks = []; eventRowsByKey = new Map();
  const projectileTicks = match.projectiles.map(projectile=>({time:projectile.kind==='estimated' ? projectile.points.at(-1)[0] : projectile.points[0][0],projectile:true}));
  overlayTicks = [...match.contacts,...match.captures,...match.shots,...projectileTicks].map(event=>({...event})).sort((first,second)=>first.time-second.time);
  overlayShown = 0;
  node('events').replaceChildren(); node('events').scrollTop = 0; node('ticks').replaceChildren();
  revealed = 0;
  node('kill-count').textContent = '0'; node('empty-events').hidden = false; node('events').hidden = true;
  syncFeed(true);
  syncControls();
}

node('play').addEventListener('click', () => {
  if (!match) return;
  if (nextFrame) stop();
  else { if (time >= match.duration) seek(deployment); lastTick = 0; nextFrame = window.requestAnimationFrame(tick); }
  syncControls();
});
node('restart').addEventListener('click', () => seek(deployment));
node('speed-down').addEventListener('click', () => playbackRateChange(-1));
node('speed-up').addEventListener('click', () => playbackRateChange(1));
node('zoom-in').addEventListener('click', () => changeZoom(camera.zoom*1.25));
node('zoom-out').addEventListener('click', () => changeZoom(camera.zoom/1.25));
node('zoom-reset').addEventListener('click', () => changeZoom(1));
const zoomControls = node('map-zoom'), zoomHome = zoomControls.parentElement;
const compactLayout = window.matchMedia('(width < 700px), (height < 530px) and (pointer: coarse)');
function placeZoomControls() {
  const target = compactLayout.matches ? canvas.parentElement : zoomHome;
  if (zoomControls.parentElement === target) return;
  const focused = root.activeElement;
  target.append(zoomControls);
  if (zoomControls.contains(focused)) focused.focus({preventScroll:true});
}
compactLayout.addEventListener('change',placeZoomControls,{signal});
placeZoomControls();
node('deployment').addEventListener('click', () => seek(deployment));
node('timeline').addEventListener('input', event => seek(Number(event.currentTarget.value)));
node('open-roster').addEventListener('click',() => {
  closeVehiclePreview(); stop(); syncControls();
  node('battle-results').showModal(); node('roster').scrollTop = 0;
});
rosterDialog.addEventListener('close',closeSortiePreview);
rosterDialog.addEventListener('cancel',event => {
  if (!sortieAnchor) return;
  event.preventDefault(); closeSortiePreview();
});
rosterDialog.addEventListener('pointerdown',event => {
  if (sortiePinned && !sortieToggle.contains(event.target) && !sortiePreview.contains(event.target)) closeSortiePreview();
});
sortiePreview.addEventListener('pointerenter',() => clearTimeout(sortieDismissal));
sortiePreview.addEventListener('pointerleave',deferSortieClose);
node('roster').addEventListener('scroll',positionSortiePreview,{passive:true});
window.addEventListener('resize',positionSortiePreview,{signal});
node('close-roster').addEventListener('click',() => rosterDialog.close());
node('clear-follow').addEventListener('click',() => { setFollow(-1); node('battle-results').close(); });
node('trails').addEventListener('change',()=>{ node('full-trail').disabled = !node('trails').checked; render(); });
node('full-trail').addEventListener('change',render);
node('stop-following').addEventListener('click',()=>{ setFollow(-1); node('open-roster').focus(); });
node('links').addEventListener('change', render);
node('deaths').addEventListener('change',()=>{ canvas.style.cursor = ''; render(); });
const eventFilter = node('event-filter'), eventFilterAll = node('event-filter-all');
const eventFilterInputs = eventFilterOptions.map(([kind,text])=>{
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'checkbox'; input.value = kind; input.checked = true;
  label.append(input,text); node('event-filter-options').append(label);
  return input;
});
eventFilter.addEventListener('change',event=>{
  if (event.target === eventFilterAll) for (const input of eventFilterInputs) input.checked = eventFilterAll.checked;
  eventFilterKinds.clear();
  for (const input of eventFilterInputs) if (input.checked) eventFilterKinds.add(input.value);
  const count = eventFilterKinds.size;
  eventFilterAll.checked = count === eventFilterOptions.length;
  eventFilterAll.indeterminate = count > 0 && !eventFilterAll.checked;
  node('event-filter-status').textContent = eventFilterAll.checked ? '全部消息' : count ? `已选 ${count} 类` : '未选消息';
  closeVehiclePreview(); syncFeed(true);
});
eventFilter.addEventListener('keydown',event=>{
  if (event.key !== 'Escape' || !eventFilter.open) return;
  event.preventDefault(); eventFilter.open = false; node('event-filter-summary').focus();
});
root.addEventListener('click',event=>{
  if (eventFilter.open && !eventFilter.contains(event.target)) eventFilter.open = false;
},{signal});
const layerMenu = node('layer-menu'), layerOptions = node('replay-layer-options');
const isLayerMenuOpen = () => layerMenu.getAttribute('aria-expanded') === 'true';
const setLayerMenu = open => layerMenu.setAttribute('aria-expanded',String(open));
layerMenu.addEventListener('click',() => setLayerMenu(!isLayerMenuOpen()));
root.addEventListener('click',event=>{
  if (isLayerMenuOpen() && !layerMenu.contains(event.target) && !layerOptions.contains(event.target)) setLayerMenu(false);
},{signal});
root.addEventListener('keydown',event=>{
  if (event.key !== 'Escape' || !isLayerMenuOpen() || event.defaultPrevented ||
      (!layerOptions.contains(event.target) && !layerMenu.contains(event.target))) return;
  event.preventDefault(); setLayerMenu(false); layerMenu.focus();
},{signal});
node('shots').addEventListener('change',render);
node('hits').addEventListener('change',render);
node('focus-fire').addEventListener('change',()=>{ if (match) syncProjectileNavigation(); render(); });
node('projectiles').addEventListener('change',render);
function jumpToProjectile(onlyIncoming) {
  const cues=visibleProjectiles.filter(projectile=>!onlyIncoming || ['incoming','near'].includes(projectileDirection(projectile,follow)))
    .map(projectile=>({projectile,time:projectileCue(projectile,follow)})).sort((first,second)=>first.time-second.time);
  const next=cues.find(cue=>cue.time>time) ?? cues[0];
  if (!next) return;
  const {projectile:{points,kind},time:target}=next;
  const tip=points[lowerBound(points,target+1)-1];
  const [left,top,right,bottom] = map.crop;
  if (!full && (kind==='estimated' ? points : [tip]).some(([,mapX,mapY])=>mapX<left || mapX>right || mapY<top || mapY>bottom)) node('full-map').click();
  node('projectiles').checked = true;
  seek(target);
}
node('next-projectile').addEventListener('click',()=>jumpToProjectile(false));
node('next-incoming').addEventListener('click',()=>jumpToProjectile(true));
for (const mode of ['icons','names']) {
  node(`mode-${mode}`).addEventListener('click', () => {
    markerMode = mode;
    node('mode-icons').setAttribute('aria-pressed', String(mode === 'icons'));
    node('mode-names').setAttribute('aria-pressed', String(mode === 'names'));
    render();
  });
}
canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !event.isPrimary) return;
  suppressMapClick = false;
  if (camera.zoom <= 1) return;
  drag = {id:event.pointerId,x:event.clientX,y:event.clientY,active:false};
});
canvas.addEventListener('wheel',event => {
  if (!match || event.deltaY === 0) return;
  event.preventDefault();
  if (gestureScale !== undefined) return;
  const bounds = canvas.getBoundingClientRect();
  changeZoom(mapWheelZoom(camera.zoom,event.deltaY,event.deltaMode,bounds.height,event.ctrlKey),...mapEventPoint(event,bounds));
},{passive:false});
canvas.addEventListener('gesturestart',event=>{
  if (!match) return;
  event.preventDefault(); gestureScale = 1;
},{passive:false});
canvas.addEventListener('gesturechange',event=>{
  if (gestureScale === undefined || !Number.isFinite(event.scale) || event.scale <= 0) return;
  event.preventDefault();
  changeZoom(camera.zoom*event.scale/gestureScale,...mapEventPoint(event));
  gestureScale = event.scale;
},{passive:false});
window.addEventListener('gestureend',()=>{ gestureScale = undefined; },{signal});
canvas.addEventListener('pointermove', event => {
  mapPointer = mapEventPoint(event);
  if (drag?.id === event.pointerId) {
    const deltaX = event.clientX-drag.x, deltaY = event.clientY-drag.y;
    if (drag.active || Math.hypot(deltaX,deltaY) >= 5) {
      if (!drag.active) canvas.setPointerCapture(event.pointerId);
      drag = {...drag,x:event.clientX,y:event.clientY,active:true};
      hovered = undefined;
      canvas.style.cursor = 'grabbing';
      camera.panX += deltaX; camera.panY += deltaY;
      render();
      return;
    }
  }
  const bounds = canvas.getBoundingClientRect();
  const near = ({px,py}) => Math.hypot(px - (event.clientX - bounds.left),py - (event.clientY - bounds.top)) <= 12;
  const unit = visibleUnits.findLast(near);
  canvas.style.cursor = unit || visibleDeaths.some(near) ? 'pointer' : (camera.zoom > 1 ? 'grab' : '');
  hovered = unit?.track.id;
  showUnit(unit?.track ?? visibleUnits.find(entry => entry.track.player === follow)?.track);
});
for (const type of ['pointerup','pointercancel','lostpointercapture','pointerleave']) canvas.addEventListener(type,event => {
  if (drag?.id === event.pointerId && (type !== 'pointerleave' || !drag.active)) {
    suppressMapClick = drag.active;
    drag = undefined;
  }
  if (type === 'pointerleave') { canvas.style.cursor = ''; hovered = undefined; showUnit(visibleUnits.find(entry => entry.track.player === follow)?.track); }
});
canvas.addEventListener('click',event => {
  if (suppressMapClick) { suppressMapClick = false; return; }
  const bounds = canvas.getBoundingClientRect();
  const near = ({px,py})=>Math.hypot(px-(event.clientX-bounds.left),py-(event.clientY-bounds.top)) <= 12;
  const unit = visibleUnits.findLast(near);
  if (unit && match.players[unit.track.player]) { setFollow(unit.track.player); return; }
  const marker = visibleDeaths.findLast(near);
  if (marker) { seek(marker.time,marker.key); return; }
  if (!pressureEnabled || !pressureGrid) return;
  const {originX,originY,scale,left,top,visibleWidth,visibleHeight} = mapProjection(currentCrop(),bounds.width,bounds.height,camera);
  const pixelX = event.clientX-bounds.left, pixelY = event.clientY-bounds.top;
  if (pixelX < left || pixelY < top || pixelX > left+visibleWidth || pixelY > top+visibleHeight) return;
  const mapX = (pixelX-originX)/scale, mapY = (pixelY-originY)/scale;
  pressurePick = lookupBattlefieldPressure(pressureGrid,mapX,mapY,viewerTeam) ? [mapX,mapY] : null;
  render();
});
node('pressure').addEventListener('click',()=>{
  pressureEnabled = !pressureEnabled;
  pressurePick = null;
  node('pressure').setAttribute('aria-pressed',String(pressureEnabled));
  node('pressure-legend').hidden = !pressureEnabled;
  node('pressure-readout').hidden = true;
  syncCameraControls();
  render();
});
canvas.addEventListener('keydown',event=>{
  if (['+','=','-','0'].includes(event.key)) {
    event.preventDefault();
    changeZoom(event.key === '0' ? 1 : camera.zoom*(event.key === '-' ? 1/1.25 : 1.25));
    return;
  }
  const direction = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
  if (!direction) return;
  if (camera.zoom > 1 && (event.shiftKey || !pressureEnabled)) {
    event.preventDefault();
    camera.panX -= 45*direction[0]; camera.panY -= 45*direction[1];
    render();
    return;
  }
  if (!pressureEnabled || !pressureGrid) return;
  event.preventDefault();
  const {crop,cols,rows,stepU,stepV} = pressureGrid;
  const selectedCell = pressurePick ? lookupBattlefieldPressure(pressureGrid,...pressurePick,viewerTeam) : null;
  const col = Math.min(cols-1,Math.max(0,(selectedCell?.col ?? Math.floor(cols/2))+direction[0]));
  const row = Math.min(rows-1,Math.max(0,(selectedCell?.row ?? Math.floor(rows/2))+direction[1]));
  pressurePick = [crop[0]+(col+.5)*stepU,crop[1]+(row+.5)*stepV];
  render();
});
node('full-map').addEventListener('click', () => {
  full = !full; camera = defaultMapCamera(); drag = undefined;
  node('full-map').textContent = full ? '任务区' : '全图'; node('full-map').setAttribute('aria-pressed', String(full));
  syncCameraControls(); render();
});

if (basic) {
  const surface = root === document ? document.body : root.querySelector('[data-replay-surface]');
  surface.dataset.browserBasic = 'true';
  node('replay-notes').textContent = '本机解析版已接入路线、击杀与战绩；暂不显示占领过程、侦测、击伤和弹道。';
  for (const toggle of ['shots','hits','projectiles','links']) node(toggle).checked = false;
} else if (browserDetails) {
  node('replay-notes').textContent = '虚线为估算炮线，弹头指向飞行方向；弹种未知时使用通用炮弹图标。占领奖励能对应唯一且足够近的点位时，才更新归属颜色。';
}
if (onExit) {
  node('exit-replay').hidden = false;
  node('exit-replay').addEventListener('click',onExit,{signal});
}
for (const item of root.querySelectorAll('[data-icon]')) item.src = asset.icons[item.dataset.icon];
node('workspace').hidden = false; node('status').hidden = true;
playbackRateChange(0);
choose(Math.max(0,matches.findIndex(entry=>entry.session === initialSession)));
document.fonts?.ready.then(render);
const resize = new ResizeObserver(render);
resize.observe(canvas);
return () => {
  lifetime.abort(); resize.disconnect(); stop(); closeVehiclePreview(); closeSortiePreview();
};
}
