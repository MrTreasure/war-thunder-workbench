import test from 'node:test';
import assert from 'node:assert/strict';
import {createDriveAudio} from '../../previews/protection-result/test-drive-audio.mjs';

test('synth starts muted, resumes, pauses and releases every loop and transient once',()=>{
  const nodes=[],events=[];
  const parameter=()=>({value:0,setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){},setTargetAtTime(){}});
  class Context {
    constructor(){this.sampleRate=20;this.currentTime=0;this.destination={};}
    createNode(){const node={frequency:parameter(),gain:parameter(),threshold:parameter(),knee:parameter(),ratio:parameter(),attack:parameter(),release:parameter(),connect(){return this;},disconnect(){this.disconnected=true;},start(){this.started=true;},stop(){this.stopped=(this.stopped||0)+1;}};nodes.push(node);return node;}
    createDynamicsCompressor(){return this.createNode();}createConvolver(){return this.createNode();}createGain(){return this.createNode();}createOscillator(){return this.createNode();}createBiquadFilter(){return this.createNode();}createBufferSource(){return this.createNode();}
    createBuffer(){return {getChannelData(){return new Float32Array(40);}};}
    suspend(){events.push('suspend');return Promise.resolve();}resume(){events.push('resume');return Promise.resolve();}close(){events.push('close');return Promise.resolve();}
  }
  const audio=createDriveAudio(Context);assert.deepEqual(events,['suspend']);audio.shot();assert.equal(nodes.filter(n=>n.started).length,4);
  audio.setActive(true);audio.update(10,.2,100);audio.shot();assert.equal(nodes.filter(n=>n.started).length,7);
  audio.setActive(false);audio.dispose();audio.dispose();assert.deepEqual(events,['suspend','resume','suspend','close']);
  assert.ok(nodes.filter(n=>n.started).every(n=>n.stopped>=1));assert.ok(nodes.every(n=>n.disconnected));
});
