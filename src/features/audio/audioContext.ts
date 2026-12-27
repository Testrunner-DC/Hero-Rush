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
