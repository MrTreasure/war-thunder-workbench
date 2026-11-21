// Original synthesized sound design. No game recordings or third-party sound banks.
export function createDriveAudio(Context = window.AudioContext || window.webkitAudioContext) {
  if (!Context) throw Error('此浏览器不支持合成音效');
  const context = new Context(), output=context.createGain(), engine=context.createGain(), filter=context.createBiquadFilter();
  const limiter=context.createDynamicsCompressor(),reverb=context.createConvolver(),wet=context.createGain(),tailFilter=context.createBiquadFilter();
  limiter.threshold.value=-12;limiter.knee.value=18;limiter.ratio.value=4;limiter.attack.value=.003;limiter.release.value=.22;
  output.gain.value=.42;output.connect(limiter).connect(context.destination);
  // Original stereo diffusion impulse: no sampled room or copied game waveform.
  const impulse=context.createBuffer(2,Math.ceil(context.sampleRate*1.65),context.sampleRate);
  for(let channel=0;channel<2;channel++){const samples=impulse.getChannelData(channel);let previous=0;for(let i=0;i<samples.length;i++){const time=i/context.sampleRate;previous=(previous+Math.random()*2-1)*.43;samples[i]=time<.035?0:previous*Math.exp(-time*4.2)*.52;}}
  reverb.buffer=impulse;wet.gain.value=.22;tailFilter.type='lowpass';tailFilter.frequency.value=1900;reverb.connect(tailFilter).connect(wet).connect(output);
  engine.gain.value=0;filter.type='lowpass';filter.frequency.value=450;engine.connect(filter).connect(output);
  const continuous=[],voices=new Set();let disposed=false,enabled=false;
  for(const [multiple,volume,type] of [[1,.6,'sawtooth'],[2,.22,'triangle'],[3,.13,'triangle']]) {
    const oscillator=context.createOscillator(),gain=context.createGain();oscillator.type=type;gain.gain.value=volume;oscillator.frequency.value=32*multiple;oscillator.connect(gain).connect(engine);oscillator.start();continuous.push({oscillator,gain,multiple});
  }
  const noise=context.createBuffer(1,context.sampleRate*2,context.sampleRate),samples=noise.getChannelData(0);let previous=0;
  for(let i=0;i<samples.length;i++){previous=(previous+Math.random()*.22-.11)/1.02;samples[i]=previous*3;}
  const rumble=context.createBufferSource(),rumbleGain=context.createGain(),rumbleFilter=context.createBiquadFilter();rumble.buffer=noise;rumble.loop=true;rumbleFilter.type='bandpass';rumbleFilter.frequency.value=180;rumbleGain.gain.value=.1;rumble.connect(rumbleFilter).connect(rumbleGain).connect(engine);rumble.start();
  function setActive(value) {enabled=value;if(disposed)return;try{const promise=value?context.resume():context.suspend();promise?.catch(()=>{});}catch{}}
  function update(speed,turnRate,now) {if(disposed)return;const load=Math.min(1,Math.abs(speed)/17+Math.abs(turnRate)*.3),pulse=Math.sin(now*.026)*.8;for(const item of continuous)item.oscillator.frequency.setTargetAtTime((32+load*42+pulse)*item.multiple,context.currentTime,.12);engine.gain.setTargetAtTime(enabled?.12+load*.1:0,context.currentTime,.1);filter.frequency.setTargetAtTime(320+load*700,context.currentTime,.1);rumbleGain.gain.value=.08+load*.3;}
  function shot() {
    if(disposed||!enabled)return;
    const now=context.currentTime;
    const crackBuffer=context.createBuffer(1,Math.ceil(context.sampleRate*.075),context.sampleRate),crackSamples=crackBuffer.getChannelData(0);
    for(let i=0;i<crackSamples.length;i++)crackSamples[i]=(Math.random()*2-1)*Math.exp(-i/crackSamples.length*8);
    const crack=context.createBufferSource(),crackGain=context.createGain(),crackFilter=context.createBiquadFilter();crack.buffer=crackBuffer;crackFilter.type='highpass';crackFilter.frequency.value=650;crackGain.gain.value=.52;
    crack.connect(crackFilter).connect(crackGain);crackGain.connect(output);crackGain.connect(reverb);voices.add(crack);crack.onended=()=>{crack.disconnect();crackFilter.disconnect();crackGain.disconnect();voices.delete(crack);};crack.start();crack.stop(now+.08);
    const source=context.createBufferSource(),low=context.createBiquadFilter(),envelope=context.createGain();
    source.buffer=noise;low.type='lowpass';low.frequency.setValueAtTime(2200,now);low.frequency.exponentialRampToValueAtTime(95,now+.7);envelope.gain.setValueAtTime(.001,now);envelope.gain.linearRampToValueAtTime(1.2,now+.007);envelope.gain.exponentialRampToValueAtTime(.001,now+.85);source.connect(low).connect(envelope);envelope.connect(output);envelope.connect(reverb);voices.add(source);source.onended=()=>{source.disconnect();low.disconnect();envelope.disconnect();voices.delete(source);};source.start();source.stop(now+.9);
    const bass=context.createOscillator(),bassGain=context.createGain();bass.frequency.setValueAtTime(85,now);bass.frequency.exponentialRampToValueAtTime(24,now+.32);bassGain.gain.setValueAtTime(.7,now);bassGain.gain.exponentialRampToValueAtTime(.001,now+.45);bass.connect(bassGain);bassGain.connect(output);bassGain.connect(reverb);voices.add(bass);bass.onended=()=>{bass.disconnect();bassGain.disconnect();voices.delete(bass);};bass.start();bass.stop(now+.5);
  }
  function dispose(){if(disposed)return;disposed=true;enabled=false;for(const item of continuous){item.oscillator.stop();item.oscillator.disconnect();item.gain.disconnect();}for(const voice of voices){try{voice.stop();}catch{}voice.onended?.();voice.onended=null;voice.disconnect();}voices.clear();rumble.stop();rumble.disconnect();rumbleFilter.disconnect();rumbleGain.disconnect();engine.disconnect();filter.disconnect();reverb.disconnect();tailFilter.disconnect();wet.disconnect();limiter.disconnect();reverb.buffer=null;output.disconnect();context.close().catch(()=>{});}
  setActive(false);
  return {setActive,update,shot,dispose};
}
