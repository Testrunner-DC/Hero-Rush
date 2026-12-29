// Settings can stop both active and pending sounds without loading the synthesizer.
export const playback = { soundEpoch: 0, sequence: 0, handSequence: 0 };
export const voices = new Set<AudioBufferSourceNode>();
export const cards = new Set<AudioBufferSourceNode>();
export function stopCardSounds() {
  playback.handSequence++;
  cards.forEach(node => node.stop());
  cards.clear();
}

export function stopSound() {
  stopCardSounds();
  playback.soundEpoch++;
  playback.sequence++;
  voices.forEach(voice => voice.stop());
  voices.clear();
}
