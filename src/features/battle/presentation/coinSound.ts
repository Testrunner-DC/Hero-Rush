// Single mono buffer, generated once on first use. Each impact excites
// non-harmonic metal modes. The two smaller contacts match the coin bounce.
export function coinBuffer(engine: AudioContext, duration: number) {
  const rate = engine.sampleRate;
  const buffer = engine.createBuffer(1, Math.ceil(rate * duration), rate);
  const samples = buffer.getChannelData(0);
  let seed = 53;
  const noise = () => ((seed = Math.imul(seed,1664525) + 1013904223 | 0) / 2147483648);
  function impact(at: number, gain: number, decay: number, weight: number) {
    const offset = Math.round(at * samples.length);
    const end = Math.min(samples.length - offset, Math.ceil(rate * decay * 7));
    for (let i=0;i<end;i++) {
      const t = i / rate;
      const phase = 2 * Math.PI * t;
      const ring = .33*Math.sin(phase*1655) + .22*Math.sin(phase*2771)
        + .14*Math.sin(phase*4595) + .08*Math.sin(phase*6681);
      const knock = .28*noise()*Math.exp(-t*245)
        + weight*Math.sin(phase*(104+57*Math.exp(-t*58)))*Math.exp(-t*35);
      samples[i+offset] += gain * (ring*Math.exp(-t/decay) + knock) * Math.min(1,i/12,(end-i)/85);
    }
  }
  impact(.035,.84,.14,.16);
  impact(.748,.9,.084,.51);
  impact(.884,.45,.053,.22);
  impact(.962,.24,.025,.12);
  let wind = 0;
  for (let i=0;i<samples.length;i++) {
    const t = i/samples.length;
    if (t > .75) break;
    wind += (noise()-wind)*.17;
    const sweep = Math.sin(Math.PI*t/.75);
    samples[i] += wind*sweep*(.11+.24*Math.pow(Math.cos(7*Math.PI*t/.75),4));
  }
  return buffer;
}
