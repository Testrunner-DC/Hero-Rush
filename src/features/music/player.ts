import { musicBus, unlockAudio } from "../audio/audioContext";
import { tracks, type Track } from "./score";

type Voice = { name: Track; source: AudioBufferSourceNode; gain: GainNode; start: number };

// The only retained decoded track is the one being heard. During a crossfade the
// outgoing voice gets at most 650 ms more, even when navigating rapidly.
export class MusicPlayer {
  private audio?: AudioContext;
  private current?: Voice;
  private fading?: Voice;
  private wanted: Track | null = null;
  private loading?: AbortController;
  private level = 0;
  private hidden = false;
  private paused?: { name: Track; buffer: AudioBuffer; offset: number };
  private retryAfter = 0;
  private firstLoad?: ReturnType<typeof setTimeout>;

  unlock() {
    if (!this.wanted || !this.level || this.hidden) return;
    const initial = !this.audio;
    this.audio = unlockAudio();
    // Let an initial navigation gesture settle before fetching the first track.
    if (initial) this.firstLoad = setTimeout(() => {
      this.firstLoad = undefined;
      this.sync();
    }, 90);
    else this.sync();
  }

  change(name: Track | null, volume: number) {
    const level = Math.min(1, Math.max(0, volume / 100)) * .62;
    if (name !== this.wanted || !level) {
      this.cancelLoad();
      this.retryAfter = 0;
      if (name !== this.paused?.name || !level) this.paused = undefined;
    }
    this.wanted = name;
    this.level = level;
    if (!name || !level) {
      this.stop();
      return;
    }
    if (this.current) this.ramp(this.current, level, .08);
    this.sync();
  }

  visibility(hidden: boolean) {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    if (!hidden) {
      if (this.audio?.state === "suspended") void this.audio.resume().catch(() => {});
      this.sync();
      return;
    }
    const current = this.current;
    const buffer = current?.source.buffer;
    if (current && buffer && this.audio && current.name === this.wanted) {
      this.paused = { name: current.name, buffer, offset: (this.audio.currentTime - current.start) % buffer.duration };
    }
    this.stop();
  }

  dispose() {
    this.stop();
    this.paused = undefined;
    this.audio = undefined;
  }

  private ramp(voice: Voice, level: number, seconds: number) {
    const now = voice.gain.context.currentTime;
    const param = voice.gain.gain;
    const value = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(value, now);
    param.linearRampToValueAtTime(level, now + seconds);
  }

  private cancelLoad() {
    clearTimeout(this.firstLoad);
    this.firstLoad = undefined;
    this.loading?.abort();
    this.loading = undefined;
  }

  private stop() {
    this.cancelLoad();
    this.current?.source.stop();
    this.fading?.source.stop();
    this.current = this.fading = undefined;
  }

  private sync() {
    const engine = this.audio;
    const name = this.wanted;
    if (!engine || !name || !this.level || this.hidden || this.firstLoad || this.current?.name === name
      || this.loading || performance.now() < this.retryAfter) return;
    if (this.paused?.name === name) {
      const { buffer, offset } = this.paused;
      this.paused = undefined;
      this.play(engine, name, buffer, offset);
      return;
    }
    const pending = new AbortController();
    this.loading = pending;
    void fetch(tracks[name], { signal: pending.signal }).then(response => {
      if (!response.ok) throw Error("Music unavailable");
      return response.arrayBuffer();
    }).then(bytes => {
      if (pending.signal.aborted) return;
      return engine.decodeAudioData(bytes);
    }).then(buffer => {
      if (!buffer || pending.signal.aborted) return;
      this.play(engine, name, buffer, 0);
    }).catch(() => {
      if (pending.signal.aborted) return;
      this.retryAfter = performance.now() + 30000;
      this.fadeOut();
    }).finally(() => {
      if (this.loading === pending) this.loading = undefined;
    });
  }

  private fadeOut() {
    this.fading?.source.stop();
    const outgoing = this.current;
    this.current = undefined;
    this.fading = outgoing;
    if (!outgoing) return;
    this.ramp(outgoing, 0, .65);
    outgoing.source.stop(outgoing.gain.context.currentTime + .65);
  }

  private play(engine: AudioContext, name: Track, buffer: AudioBuffer, offset: number) {
    this.fadeOut();
    const source = engine.createBufferSource();
    const gain = engine.createGain();
    gain.gain.value = 0;
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain).connect(musicBus(engine));
    const voice = { source, gain, name, start: engine.currentTime - offset };
    source.onended = () => {
      if (this.fading === voice) this.fading = undefined;
      source.disconnect();
      gain.disconnect();
    };
    source.start(engine.currentTime, offset);
    this.current = voice;
    this.ramp(voice, this.level, this.fading ? .65 : .25);
  }
}
