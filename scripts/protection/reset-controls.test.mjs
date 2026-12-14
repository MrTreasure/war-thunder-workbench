import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { parseHTML } from 'linkedom';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

// DOM/transport test only: no browser, GPU, screenshots or mock visual acceptance.
test('reset controls await the Worker, discard old damage, and restore the ability to fire',async t=>{
  const folder=await mkdtemp(new URL('../../artifacts/reset-controls-',import.meta.url).pathname);
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const bundle=await build({entryPoints:[new URL('../../previews/protection-result/analysis.js',import.meta.url).pathname],bundle:true,
    write:false,platform:'node',format:'esm',packages:'external',define:{ANALYSIS_WORKER_FILE:'"analysis-worker.js"'},
    plugins:[{name:'visual-transport-only',setup(b){
      b.onResolve({filter:/analysis-visuals\.js$/},()=>({path:'visuals',namespace:'test'}));
      b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export function createAnalysisVisuals(){return new Proxy({}, {get:()=>()=>{}})}',loader:'js'}));
    }}]});
  const file=folder+'/analysis.mjs';await writeFile(file,bundle.outputFiles[0].contents);
  const {window,document}=parseHTML('<html><body><main><div id="stage"><canvas></canvas></div></main></body></html>');
  Object.defineProperty(document,'baseURI',{value:'https://render.mrtreasure.cc/war-thunder-analysis/'});
  Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,
    get(){return [...this.options].find(o=>o.selected)?.value??this.options[0]?.value??'';},
    set(value){for(const o of this.options)o.removeAttribute('selected');[...this.options].find(o=>o.value===String(value))?.setAttribute('selected','');}});
  window.HTMLSelectElement.prototype.add=function(option){this.append(option);};
  Object.defineProperty(window.HTMLInputElement.prototype,'valueAsNumber',{configurable:true,get(){return Number(this.value);}});
  window.HTMLInputElement.prototype.checkValidity=function(){return Number.isFinite(this.valueAsNumber);};
  window.location={search:''};
  const capabilities={ammunition:[]};
  const messages=[];let transport;
  const globals={document,window,Option:function(text,value){const o=document.createElement('option');o.textContent=text;o.value=value;return o;},
    matchMedia:()=>({matches:false,addEventListener(){},removeEventListener(){}}),
    ResizeObserver:class{observe(){}disconnect(){}},
    Worker:class{
      constructor(){transport=this;}
      postMessage(message){messages.push(message);if(message.type==='init')queueMicrotask(()=>this.onmessage({data:{type:'ready',engine:capabilities,ammunition:capabilities.ammunition,damageEpoch:0}}));}
      terminate(){}
    }};
  const original=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const [key,value]of Object.entries(globals))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  t.after(()=>{for(const [key,descriptor]of original)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];});
  const data=JSON.parse(readFileSync(new URL('../../data/protection-analysis.json',import.meta.url)));
  const ammunition=JSON.parse(readFileSync(new URL('../../data/protection-ammunition.json',import.meta.url)));
  capabilities.ammunition=[...data.shells,...ammunition.shells].map(shell=>({ammoId:shell.id,path:{supported:true},damage:{supported:true},fragments:{supported:true},effects:{supported:true}}));
  const {attachAnalysis}=await import(pathToFileURL(file));
  const camera=new THREE.PerspectiveCamera(35,1,0.05,100);camera.position.set(10,2,0);camera.lookAt(0,1,0);camera.updateMatrixWorld();
  const canvas=document.querySelector('canvas'), controls=new THREE.EventDispatcher();
  const analysis=attachAnalysis({data,model:new THREE.Group(),frontalMapDisplay:{},interior:{},scene:new THREE.Scene(),effectScene:new THREE.Scene(),
    camera,canvas,controls,draw(){},drawEffects(){},metrics:{}});
  await analysis.whenReady;
  await t.test('map recomputation is independent of camera pose and map hover requests fixed-front readings',async()=>{
    analysis.activate();
    assert.equal(document.querySelector('#map-projection'),null);
    document.querySelector('#protection-map').onclick();
    const first=messages.find(m=>m.type==='map');assert(first);
    assert.equal(first.frame,undefined);assert.equal(first.origin,undefined);assert.equal(first.direction,undefined);
    const complete=message=>transport.onmessage({data:{type:'map',revision:message.revision,row:0,completed:1,done:true,progress:1,stride:1,
      frame:{width:1,height:1,minX:0,maxX:2,startX:3,maxY:1,minZ:0,step:1},texels:new Uint8Array([1,255,255,255]),surfaceTexels:new Uint8Array(4),margins:new Float32Array([1])}});
    complete(first);
    camera.position.set(-10,8,4);camera.lookAt(0,1,0);camera.updateMatrixWorld();controls.dispatchEvent({type:'change'});
    await new Promise(resolve=>setTimeout(resolve,150));
    assert.equal(messages.filter(m=>m.type==='map').length,1,'orbit only changes observation');
    const hover=messages.findLast(m=>m.type==='hit'&&!m.shot);assert.equal(hover.fixedFrontal,true);
    document.querySelector('#refresh-protection-map').onclick();
    const second=messages.findLast(m=>m.type==='map');assert.notEqual(second,first);
    const conditions=m=>({shell:m.shell,distance:m.distance,criterion:m.criterion,frame:m.frame});
    assert.deepEqual(conditions(second),conditions(first),'manual refresh uses the same fixed sampling frame after orbit');
    complete(second);
    const requestsBeforeToggle=messages.length,blocked=document.querySelector('#show-blocked-map');
    assert.equal(Boolean(blocked.checked),false);blocked.checked=true;blocked.onchange();
    assert.equal(messages.length,requestsBeforeToggle,'blocked-area highlighting is display-only and never resamples');
  });
  const reset=document.querySelector('#reset-damage'),fire=document.querySelector('#analysis-center'),toggle=document.querySelector('#simulate-shot');
  reset.onclick();
  const pending=messages.at(-1);assert.equal(pending.type,'reset-damage');
  assert.equal(reset.disabled,true);assert.equal(fire.disabled,true);
  fire.onclick();assert.equal(messages.at(-1),pending,'no shot while reset is pending');
  const fresh={epoch:7,shots:0,destroyed:false,parts:{},crewAlive:4,mobility:true,firepower:true};
  transport.onmessage({data:{type:'damage-state',damageEpoch:7,resetId:pending.resetId,damage:fresh}});
  assert.equal(fire.disabled,false);assert.equal(reset.disabled,false);assert.equal(toggle.getAttribute('aria-pressed'),'true');
  assert.match(toggle.textContent,/结束/);
  // Old committed HP cannot turn the fresh target back into a wreck.
  transport.onmessage({data:{type:'hit',revision:-1,id:-1,shot:true,damageEpoch:0,damage:{...fresh,epoch:0,destroyed:true}}});
  fire.onclick();
  const shot=messages.at(-1);assert.equal(shot.type,'hit');assert.equal(shot.shot,true);assert.equal(shot.damageEpoch,7);
  transport.onmessage({data:{type:'error',id:shot.id,revision:shot.revision,request:'hit',message:'test settled'}});
  fire.onclick();assert.equal(messages.at(-1).type,'hit');assert.notEqual(messages.at(-1).id,shot.id);
  // A failed reset remains retryable without disabling the entire engine.
  reset.onclick();const retry=messages.at(-1);
  transport.onmessage({data:{type:'error',request:'reset-damage',resetId:retry.resetId,message:'test reset failure'}});
  assert.equal(reset.disabled,false);reset.onclick();assert.equal(messages.at(-1).type,'reset-damage');
});
