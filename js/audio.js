// Small synthesized sounds. No audio files. Sound starts after the first tap, as browsers require.
let ctx = null;
let master = null;
let muted = false;

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function setMuted(value) {
  muted = value;
  if (master) master.gain.value = muted ? 0 : 0.6;
}

function tone({ freq, to = freq, dur = 0.15, type = 'sine', vol = 0.2, delay = 0 }) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

let noiseBuf = null;
function noise({ dur = 0.1, vol = 0.2, freq = 1200, delay = 0 }) {
  if (!ctx || muted) return;
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t);
  src.stop(t + dur + 0.02);
}

export const sfx = {
  splash: (strength = 0.5) => noise({ dur: 0.14, vol: 0.05 + 0.12 * strength, freq: 1600 }),
  tick: () => tone({ freq: 520, dur: 0.12, type: 'square', vol: 0.07 }),
  go: () => tone({ freq: 880, dur: 0.4, type: 'square', vol: 0.09 }),
  bump: () => {
    tone({ freq: 120, to: 50, dur: 0.3, type: 'triangle', vol: 0.4 });
    noise({ dur: 0.15, vol: 0.2, freq: 500 });
  },
  fight: () => {
    tone({ freq: 110, to: 330, dur: 0.6, type: 'sawtooth', vol: 0.18 });
    tone({ freq: 165, to: 495, dur: 0.6, type: 'sawtooth', vol: 0.1 });
  },
  swing: () => noise({ dur: 0.09, vol: 0.06, freq: 3000 }),
  hit: () => {
    tone({ freq: 170, to: 60, dur: 0.18, type: 'triangle', vol: 0.35 });
    noise({ dur: 0.08, vol: 0.18, freq: 900 });
  },
  block: () => tone({ freq: 900, to: 600, dur: 0.09, type: 'square', vol: 0.08 }),
  ko: () => tone({ freq: 320, to: 60, dur: 0.5, type: 'sawtooth', vol: 0.18 }),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone({ freq: f, dur: 0.22, type: 'triangle', vol: 0.16, delay: i * 0.12 })),
  lose: () => [392, 330, 262].forEach((f, i) => tone({ freq: f, dur: 0.3, type: 'triangle', vol: 0.14, delay: i * 0.18 })),
};
