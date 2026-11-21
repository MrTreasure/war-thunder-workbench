// Original Web Audio profiles. No game recordings or third-party sound banks.
const EXTERIOR = {
  crackGain: .52, crackCutoff: 650, bodyGain: 1.2, bodyCutoff: 2200, bassGain: .7, tailGain: .85,
};
const SCOPED = {
  crackGain: .22, crackCutoff: 380, bodyGain: 1.0, bodyCutoff: 960, bassGain: .75, tailGain: .24,
};

export function createDriveAudio(Context = window.AudioContext || window.webkitAudioContext) {
  if (!Context) throw Error('此浏览器不支持合成音效');
  const context = new Context();
  const output = context.createGain(), limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.knee.value = 18;
  limiter.ratio.value = 4;
  limiter.attack.value = .003;
  limiter.release.value = .22;
  output.gain.value = .42;
  output.connect(limiter).connect(context.destination);

  const reverb = context.createConvolver(), wet = context.createGain(), tailFilter = context.createBiquadFilter();
  // Stereo diffusion is generated at session startup and reused for each shot.
  const impulse = context.createBuffer(2, Math.ceil(context.sampleRate * 1.65), context.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const samples = impulse.getChannelData(channel);
    let previous = 0;
    for (let i = 0; i < samples.length; i++) {
      const time = i / context.sampleRate;
      previous = (previous + Math.random() * 2 - 1) * .43;
      samples[i] = time < .035 ? 0 : previous * Math.exp(-time * 4.2) * .52;
    }
  }
  reverb.buffer = impulse;
  wet.gain.value = .22;
  tailFilter.type = 'lowpass';
  tailFilter.frequency.value = 1900;
  reverb.connect(tailFilter).connect(wet).connect(output);

  const engine = context.createGain(), filter = context.createBiquadFilter();
  engine.gain.value = 0;
  filter.type = 'lowpass';
  filter.frequency.value = 450;
  engine.connect(filter).connect(output);
  const continuous = [], voices = new Map();
  let disposed = false, enabled = false;
  for (const [multiple, volume, type] of [[1, .6, 'sawtooth'], [2, .22, 'triangle'], [3, .13, 'triangle']]) {
    const oscillator = context.createOscillator(), gain = context.createGain();
    oscillator.type = type;
    gain.gain.value = volume;
    oscillator.frequency.value = 32 * multiple;
    oscillator.connect(gain).connect(engine);
    oscillator.start();
    continuous.push({ oscillator, gain, multiple });
  }
  const noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const samples = noise.getChannelData(0);
  let previous = 0;
  for (let i = 0; i < samples.length; i++) {
    previous = (previous + Math.random() * .22 - .11) / 1.02;
    samples[i] = previous * 3;
  }
  const crackBuffer = context.createBuffer(1, Math.ceil(context.sampleRate * .075), context.sampleRate);
  const crackSamples = crackBuffer.getChannelData(0);
  for (let i = 0; i < crackSamples.length; i++) crackSamples[i] = (Math.random() * 2 - 1) * Math.exp(-i / crackSamples.length * 8);
  const rumble = context.createBufferSource(), rumbleGain = context.createGain(), rumbleFilter = context.createBiquadFilter();
  rumble.buffer = noise;
  rumble.loop = true;
  rumbleFilter.type = 'bandpass';
  rumbleFilter.frequency.value = 180;
  rumbleGain.gain.value = .1;
  rumble.connect(rumbleFilter).connect(rumbleGain).connect(engine);
  rumble.start();

  function setActive(value) {
    if (disposed) return;
    enabled = value;
    try { (value ? context.resume() : context.suspend())?.catch(() => {}); } catch {}
  }
  function update(speed, turnRate, now) {
    if (disposed) return;
    const load = Math.min(1, Math.abs(speed) / 17 + Math.abs(turnRate) * .3), pulse = Math.sin(now * .026) * .8;
    for (const item of continuous) item.oscillator.frequency.setTargetAtTime((32 + load * 42 + pulse) * item.multiple, context.currentTime, .12);
    engine.gain.setTargetAtTime(enabled ? .12 + load * .1 : 0, context.currentTime, .1);
    filter.frequency.setTargetAtTime(320 + load * 700, context.currentTime, .1);
    rumbleGain.gain.value = .08 + load * .3;
  }
  function shot(scoped = false) {
    if (disposed || !enabled) return;
    const profile = scoped ? SCOPED : EXTERIOR, now = context.currentTime;
    const dry = context.createGain(), send = context.createGain();
    dry.connect(output);
    dry.connect(send).connect(reverb);
    send.gain.value = profile.tailGain;
    let remaining = 3;
    function play(source, chain, length, offset = 0) {
      let from = source;
      for (const node of chain) { from.connect(node); from = node; }
      from.connect(dry);
      function cleanup() {
        if (!voices.delete(source)) return;
        source.onended = null;
        source.disconnect();
        for (const node of chain) node.disconnect();
        if (--remaining === 0) { dry.disconnect(); send.disconnect(); }
      }
      source.onended = cleanup;
      voices.set(source, cleanup);
      source.start(now, offset);
      source.stop(now + length);
    }
    const crack = context.createBufferSource(), crackGain = context.createGain(), crackFilter = context.createBiquadFilter();
    crack.buffer = crackBuffer;
    crack.playbackRate.value = .96 + Math.random() * .08;
    crackFilter.type = 'highpass';
    crackFilter.frequency.value = profile.crackCutoff;
    crackGain.gain.value = profile.crackGain;
    play(crack, [crackFilter, crackGain], .08);

    const body = context.createBufferSource(), low = context.createBiquadFilter(), envelope = context.createGain();
    body.buffer = noise;
    low.type = 'lowpass';
    low.frequency.setValueAtTime(profile.bodyCutoff, now);
    low.frequency.exponentialRampToValueAtTime(95, now + .7);
    envelope.gain.setValueAtTime(.001, now);
    envelope.gain.linearRampToValueAtTime(profile.bodyGain, now + .007);
    envelope.gain.exponentialRampToValueAtTime(.001, now + .85);
    play(body, [low, envelope], .9, Math.random());

    const bass = context.createOscillator(), bassGain = context.createGain();
    bass.frequency.setValueAtTime(85, now);
    bass.frequency.exponentialRampToValueAtTime(24, now + .32);
    bassGain.gain.setValueAtTime(profile.bassGain, now);
    bassGain.gain.exponentialRampToValueAtTime(.001, now + .45);
    play(bass, [bassGain], .5);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    enabled = false;
    for (const { oscillator, gain } of continuous) { oscillator.stop(); oscillator.disconnect(); gain.disconnect(); }
    for (const [source, cleanup] of voices) { try { source.stop(); } catch {} cleanup(); }
    rumble.stop();
    for (const node of [rumble, rumbleFilter, rumbleGain, engine, filter, reverb, tailFilter, wet, limiter, output]) node.disconnect();
    reverb.buffer = null;
    context.close().catch(() => {});
  }
  setActive(false);
  return { setActive, update, shot, dispose };
}
