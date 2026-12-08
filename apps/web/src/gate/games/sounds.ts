// Programmatic sounds via Web Audio API — no external files, works offline,
// needs no assets. No autoplay before a user interaction (browser rules):
// the AudioContext is created/resumed on the first pointer/key interaction,
// and every play is a silent no-op until then. Mute preference persists in
// localStorage (`safqa.sound.muted`).
const MUTE_KEY = 'safqa.sound.muted';

let ctx: AudioContext | null = null;
let muted = false;
try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { /* no storage — sound on */ }

const listeners = new Set<(m: boolean) => void>();
export function isSoundMuted(): boolean { return muted; }
export function setSoundMuted(v: boolean): void {
  muted = v;
  try { localStorage.setItem(MUTE_KEY, v ? '1' : '0'); } catch { /* ignore */ }
  listeners.forEach((fn) => fn(v));
}
export function onSoundMutedChange(fn: (m: boolean) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Create/resume the AudioContext (call from a user gesture). */
export function unlockAudio(): void {
  try {
    if (typeof window === 'undefined') return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch { /* no audio — everything stays silent */ }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });
}

/** Live AudioContext, or null when muted / not yet unlocked / unavailable. */
function ac(): AudioContext | null {
  if (muted) return null;
  try {
    unlockAudio();
    if (!ctx || ctx.state !== 'running') return null;
    return ctx;
  } catch { return null; }
}

/** Debug/verification hook: every played sound is logged here (capped at 50). */
export const soundLog: string[] = [];
function log(name: string) {
  soundLog.push(name);
  if (soundLog.length > 50) soundLog.shift();
  try {
    (window as unknown as { __safqa_sounds?: string[] }).__safqa_sounds = soundLog;
    (window as unknown as { __safqa_audio_state?: () => string }).__safqa_audio_state = () => ctx?.state ?? 'none';
  } catch { /* ignore */ }
}

type ToneOpts = { f: number; f2?: number; dur: number; vol?: number; at?: number; type?: OscillatorType };
function toneAt(c: AudioContext, o: ToneOpts): void {
  const t0 = c.currentTime + (o.at ?? 0);
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f, t0);
  if (o.f2 != null) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f2), t0 + o.dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(o.vol ?? 0.2, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  osc.connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + o.dur + 0.05);
}

function noiseAt(c: AudioContext, o: { dur: number; vol?: number; at?: number; freq?: number; q?: number; type?: BiquadFilterType }): void {
  const t0 = c.currentTime + (o.at ?? 0);
  const len = Math.max(1, Math.floor(c.sampleRate * o.dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  const flt = c.createBiquadFilter();
  flt.type = o.type ?? 'bandpass';
  flt.frequency.value = o.freq ?? 1800;
  flt.Q.value = o.q ?? 1;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(o.vol ?? 0.12, t0 + 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  src.connect(flt).connect(g).connect(c.destination);
  src.start(t0);
  src.stop(t0 + o.dur + 0.05);
}

/** Button click — short high blip. */
export function playClick(): void {
  const c = ac(); if (!c) return;
  log('click');
  toneAt(c, { f: 1250, f2: 900, dur: 0.05, vol: 0.12, type: 'square' });
}

/** Wheel spin — ticking that accelerates, then a stop thud. */
export function playWheelSpin(durationMs = 4200): void {
  const c = ac(); if (!c) return;
  log('wheel-spin');
  const start = c.currentTime;
  const total = durationMs / 1000;
  let t = 0; let interval = 0.14;
  while (t < total - 0.15) {
    toneAt(c, { f: 2100, dur: 0.025, vol: 0.1, at: t, type: 'square' });
    t += interval;
    interval = Math.max(0.035, interval * 0.94);
  }
  toneAt(c, { f: 180, f2: 85, dur: 0.2, vol: 0.28, at: total - 0.08, type: 'sine' });
  void start;
}

/** Win fanfare — bright major arpeggio + final chord. */
export function playWinFanfare(): void {
  const c = ac(); if (!c) return;
  log('win-fanfare');
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((f, i) => toneAt(c, { f, dur: 0.22, vol: 0.2, at: i * 0.12, type: 'triangle' }));
  notes.forEach((f) => toneAt(c, { f, dur: 0.55, vol: 0.14, at: 0.5, type: 'triangle' }));
}

/** Demon appearance — low roar + whisper. */
export function playDemon(): void {
  const c = ac(); if (!c) return;
  log('demon');
  toneAt(c, { f: 70, f2: 34, dur: 0.35, vol: 0.4, type: 'sine' });
  toneAt(c, { f: 55, f2: 40, dur: 1.3, vol: 0.26, at: 0.05, type: 'sawtooth' });
  toneAt(c, { f: 58.5, f2: 43, dur: 1.3, vol: 0.2, at: 0.05, type: 'sawtooth' });
  noiseAt(c, { dur: 1.0, vol: 0.13, at: 0.25, freq: 1800, q: 2 });
  noiseAt(c, { dur: 0.7, vol: 0.08, at: 0.6, freq: 900, q: 3 });
}

/** Browser error — two descending dull tones (the «something broke» sound). */
export function playBrowserError(): void {
  const c = ac(); if (!c) return;
  log('browser-error');
  toneAt(c, { f: 220, dur: 0.14, vol: 0.2, type: 'square' });
  toneAt(c, { f: 174, dur: 0.26, vol: 0.2, at: 0.16, type: 'square' });
  toneAt(c, { f: 110, f2: 55, dur: 0.3, vol: 0.15, at: 0.05, type: 'sine' });
}

/** Countdown tick — short sharp tick (last 10 seconds of the timer). */
export function playCountdownTick(): void {
  const c = ac(); if (!c) return;
  log('countdown-tick');
  toneAt(c, { f: 1000, dur: 0.05, vol: 0.18, type: 'sine' });
}

/** Entry granted — rising chime. */
export function playGrant(): void {
  const c = ac(); if (!c) return;
  log('grant');
  const notes = [659.25, 783.99, 987.77, 1318.5];
  notes.forEach((f, i) => toneAt(c, { f, dur: 0.2, vol: 0.16, at: i * 0.09, type: 'sine' }));
  toneAt(c, { f: 1318.5, dur: 0.5, vol: 0.1, at: 0.36, type: 'sine' });
}
