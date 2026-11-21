import test from 'node:test';
import assert from 'node:assert/strict';
import { createDriveAudio } from '../../previews/protection-result/test-drive-audio.mjs';

test('synth routes both views separately, releases a finished shot and disposes active voices', () => {
  const nodes = [], events = [];
  const parameter = () => ({
    value: 0, first: null,
    setValueAtTime(value) { this.first ??= value; },
    linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {},
  });
  class Context {
    constructor() { this.sampleRate = 20; this.currentTime = 0; this.destination = {}; }
    createNode(type) {
      const node = {
        type, outputs: [], frequency: parameter(), gain: parameter(), playbackRate: parameter(),
        threshold: parameter(), knee: parameter(), ratio: parameter(), attack: parameter(), release: parameter(),
        connect(next) { this.outputs.push(next); return next; },
        disconnect() { this.disconnected = true; }, start() { this.started = true; },
        stop() { this.stopped = (this.stopped || 0) + 1; },
      };
      nodes.push(node);
      return node;
    }
    createDynamicsCompressor() { return this.createNode('compressor'); }
    createConvolver() { return this.createNode('convolver'); }
    createGain() { return this.createNode('gain'); }
    createOscillator() { return this.createNode('oscillator'); }
    createBiquadFilter() { return this.createNode('filter'); }
    createBufferSource() { return this.createNode('buffer'); }
    createBuffer() { return { getChannelData() { return new Float32Array(40); } }; }
    suspend() { events.push('suspend'); return Promise.resolve(); }
    resume() { events.push('resume'); return Promise.resolve(); }
    close() { events.push('close'); return Promise.resolve(); }
  }
  const started = () => nodes.filter(n => n.started).length;
  const audio = createDriveAudio(Context);
  assert.deepEqual(events, ['suspend']);
  audio.shot();
  assert.equal(started(), 4);
  audio.setActive(true);
  audio.update(10, .2, 100);
  function play(scoped) {
    const begin = nodes.length;
    audio.shot(scoped);
    return nodes.slice(begin);
  }
  const exterior = play(false), scoped = play(true);
  assert.equal(started(), 10);
  const tail = group => group.find(n => n.outputs.some(next => next.type === 'convolver'));
  const lowpass = group => group.find(n => n.type === 'lowpass');
  assert.ok(tail(exterior)?.gain.value > tail(scoped)?.gain.value);
  assert.ok(lowpass(exterior)?.frequency.first > lowpass(scoped)?.frequency.first);
  for (const n of exterior.filter(n => n.started)) n.onended();
  assert.ok(exterior.every(n => n.disconnected));
  assert.ok(scoped.every(n => !n.disconnected));

  audio.setActive(false);
  audio.dispose();
  audio.dispose();
  assert.deepEqual(events, ['suspend', 'resume', 'suspend', 'close']);
  assert.ok(nodes.filter(n => n.started).every(n => n.stopped >= 1));
  assert.ok(nodes.every(n => n.disconnected));
});
