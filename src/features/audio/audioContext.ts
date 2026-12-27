// Music and battle cues share one output device, but have independent gain and mute.
let output: AudioContext | undefined;
export function unlockAudio() {
  if (typeof AudioContext === "undefined") return;
  try {
    if (!output || output.state === "closed") {
      try { output = new AudioContext({ sampleRate: 32000 }); }
      catch { output = new AudioContext(); }
    }
    if (output.state !== "running") void output.resume().catch(() => {});
    return output;
  } catch { return undefined; }
}

let music: GainNode | undefined;
export function musicBus(engine: AudioContext) {
  if (!music || music.context !== engine) {
    music = engine.createGain();
    music.connect(engine.destination);
  }
  return music;
}

// Transient attenuation on the shared music bus leaves the user's level untouched.
export function duckMusic(engine: AudioContext, volume: number) {
  if (!music || music.context !== engine) return;
  const level = music.gain;
  const now = engine.currentTime;
  const target = 1 - Math.min(volume / 100, 1) * .55;
  const value = level.value;
  level.cancelScheduledValues(now);
  level.setValueAtTime(value, now);
  level.linearRampToValueAtTime(target, now + .035);
  level.setValueAtTime(target, now + .18);
  level.linearRampToValueAtTime(1, now + .48);
}
