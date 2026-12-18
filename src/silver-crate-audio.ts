import chooseAudio from "./assets/silver-crate/choose.mp3?inline";
import chestAudio from "./assets/silver-crate/chest_open.mp3?inline";
import endAudio from "./assets/silver-crate/roulette_end.mp3?inline";
import spinAudio from "./assets/silver-crate/roulette_spin.mp3?inline";
import startAudio from "./assets/silver-crate/roulette_start.mp3?inline";

type CueBank = readonly [start: AudioBuffer, spin: AudioBuffer, end: AudioBuffer];

export function createSilverCrateAudio() {
  let context: AudioContext | undefined;
  let opening: Promise<AudioBuffer> | undefined;
  let reveal: Promise<AudioBuffer> | undefined;
  let bank: Promise<CueBank> | undefined;
  const cues = new Set<AudioBufferSourceNode>();
  let playId = 0;
  let cutoff = 0;
  let shortened = false;
  let active:
    | {
        spin: AudioBufferSourceNode | undefined;
        end: AudioBufferSourceNode | undefined;
        endBuffer: AudioBuffer;
      }
    | undefined;

  function clear() {
    playId++;
    active = undefined;
    for (const cue of cues) cue.stop();
    cues.clear();
  }

  function playCue(audio: AudioContext, buffer: AudioBuffer, at: number, offset = 0) {
    if (offset >= buffer.duration) return undefined;
    const cue = audio.createBufferSource();
    cue.buffer = buffer;
    cue.connect(audio.destination);
    cue.onended = () => {
      cues.delete(cue);
      cue.disconnect();
    };
    cue.start(at, offset);
    cues.add(cue);
    return cue;
  }

  function rescheduleEnd(audio: AudioContext) {
    if (!active) return;
    const endTime = audio.currentTime + Math.max(0, cutoff - performance.now()) / 1000;
    active.spin?.stop(endTime);
    active.end?.stop();
    active.end = playCue(audio, active.endBuffer, endTime);
  }

  function decode(audio: AudioContext, file: string) {
    const bytes = Uint8Array.from(atob(file.slice(file.indexOf(",") + 1)), (part) =>
      part.charCodeAt(0),
    );
    return audio.decodeAudioData(bytes.buffer);
  }

  function unlock() {
    const BrowserAudio =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!BrowserAudio) return;
    const audio = (context ??= new BrowserAudio());
    const resumed = audio.state === "running" ? Promise.resolve() : audio.resume();
    return { audio, resumed };
  }

  return {
    openChest() {
      clear();
      cutoff = 0;
      try {
        const unlocked = unlock();
        if (!unlocked) return;
        const { audio, resumed } = unlocked;
        const id = playId;
        opening ??= decode(audio, chestAudio);
        void Promise.all([resumed, opening])
          .then(([, buffer]) => {
            if (id === playId) playCue(audio, buffer, audio.currentTime);
          })
          .catch(() => {
            opening = undefined;
          });
      } catch {
        return;
      }
    },
    revealPrize() {
      const audio = context;
      if (!audio || audio.state !== "running") return;
      const id = playId;
      reveal ??= decode(audio, chooseAudio);
      void reveal
        .then((buffer) => {
          if (id === playId) playCue(audio, buffer, audio.currentTime);
        })
        .catch(() => {
          reveal = undefined;
        });
    },
    play(rollTime: number, endImmediately = false) {
      clear();
      try {
        const unlocked = unlock();
        if (!unlocked) return;
        const { audio, resumed } = unlocked;
        const startedAt = performance.now();
        cutoff = startedAt + rollTime;
        shortened = false;
        const id = playId;
        bank ??= Promise.all([
          decode(audio, startAudio),
          decode(audio, spinAudio),
          decode(audio, endAudio),
        ] as const);
        void Promise.all([resumed, bank])
          .then(([, [start, spin, end]]) => {
            if (id !== playId) return;
            const now = audio.currentTime;
            const offset = (performance.now() - startedAt) / 1000;
            if (endImmediately) {
              playCue(audio, end, now);
              return;
            }
            if (performance.now() >= cutoff) {
              if (shortened && performance.now() - cutoff < 500) playCue(audio, end, now);
              return;
            }
            playCue(audio, start, now, offset);
            active = { spin: playCue(audio, spin, now, offset), end: undefined, endBuffer: end };
            rescheduleEnd(audio);
          })
          .catch(() => {});
      } catch {
        return;
      }
    },
    skip() {
      if (!cutoff) {
        clear();
        return;
      }
      if (performance.now() >= cutoff) return;
      shortened = true;
      cutoff = performance.now() + 10;
      if (context && active) rescheduleEnd(context);
    },
    dispose() {
      clear();
      if (context && context.state !== "closed") void context.close().catch(() => {});
    },
  };
}
