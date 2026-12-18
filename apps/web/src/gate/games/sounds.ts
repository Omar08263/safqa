// Programmatic luxury sounds via Web Audio API — self-contained, zero external files, works offline.
// Automatically unlocks on first gesture on strict browsers and plays immediately in Android WebView
// (where setMediaPlaybackRequiresUserGesture(false) is enabled). No sound toggle button needed.
const MUTE_KEY = 'safqa.sound.muted';

let ctx: AudioContext | null = null;
let muted = false;
try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { /* sound on */ }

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

function getCtx(): AudioContext | null {
  try {
    if (typeof window === 'undefined') return null;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    if (!ctx) ctx = new AC();
    return ctx;
  } catch {
    return null;
  }
}

/** Create/resume the AudioContext cleanly. */
export function unlockAudio(): void {
  const c = getCtx();
  if (c && c.state === 'suspended') {
    void c.resume().catch(() => undefined);
  }
}

/** Run an audio synthesis callback once AudioContext is running (fixes dropped first-tap sounds). */
function withAudio(fn: (c: AudioContext) => void): void {
  if (muted) return;
  const c = getCtx();
  if (!c) return;
  if (c.state === 'running') {
    try { fn(c); } catch { /* ignore */ }
    return;
  }
  if (c.state === 'suspended') {
    void c.resume().then(() => {
      if (!muted && c.state === 'running') {
        try { fn(c); } catch { /* ignore */ }
      }
    }).catch(() => undefined);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('touchstart', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });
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
  g.gain.exponentialRampToValueAtTime(o.vol ?? 0.14, t0 + 0.008);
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
  g.gain.exponentialRampToValueAtTime(o.vol ?? 0.1, t0 + 0.04);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  src.connect(flt).connect(g).connect(c.destination);
  src.start(t0);
  src.stop(t0 + o.dur + 0.05);
}

let launchPlayed = false;
/** Subtle luxury gold chime on launch. */
export function playLaunchChime(): void {
  if (launchPlayed || muted) return;
  withAudio((c) => {
    if (launchPlayed) return;
    launchPlayed = true;
    log('launch');
    // Warm golden triad shimmer (D5 -> F#5 -> A5 -> D6)
    const notes = [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((f, i) => {
      toneAt(c, { f, dur: 0.34, vol: 0.055 - i * 0.006, at: i * 0.065, type: 'sine' });
      toneAt(c, { f: f * 2, dur: 0.18, vol: 0.018, at: i * 0.065, type: 'triangle' });
    });
  });
}

let launchArmed = false;
/** Plays the subtle opening chime immediately when autoplay is allowed (Android app), or once on first interaction on strict web browsers. */
export function armLaunchAudio(): void {
  if (launchArmed || typeof window === 'undefined') return;
  launchArmed = true;
  const c = getCtx();
  if (c && c.state === 'running') {
    playLaunchChime();
    return;
  }
  if (c && c.state === 'suspended') {
    void c.resume().then(() => {
      if (c.state === 'running') playLaunchChime();
    }).catch(() => undefined);
  }
  const onFirst = () => {
    window.removeEventListener('pointerdown', onFirst);
    window.removeEventListener('touchstart', onFirst);
    window.removeEventListener('keydown', onFirst);
    playLaunchChime();
  };
  window.addEventListener('pointerdown', onFirst, { passive: true, once: true });
  window.addEventListener('touchstart', onFirst, { passive: true, once: true });
  window.addEventListener('keydown', onFirst, { passive: true, once: true });
}

/** Tactile luxury button click — crisp, warm, never harsh. */
export function playClick(): void {
  withAudio((c) => {
    log('click');
    toneAt(c, { f: 920, f2: 620, dur: 0.032, vol: 0.075, type: 'triangle' });
  });
}

/** Wheel spin — ticking that accelerates, then a stop thud. */
export function playWheelSpin(durationMs = 4200): void {
  withAudio((c) => {
    log('wheel-spin');
    const total = durationMs / 1000;
    let t = 0; let interval = 0.14;
    while (t < total - 0.15) {
      toneAt(c, { f: 1900, dur: 0.022, vol: 0.07, at: t, type: 'triangle' });
      t += interval;
      interval = Math.max(0.035, interval * 0.94);
    }
    toneAt(c, { f: 180, f2: 85, dur: 0.2, vol: 0.22, at: total - 0.08, type: 'sine' });
  });
}

/** Win fanfare — bright major arpeggio + final chord. */
export function playWinFanfare(): void {
  withAudio((c) => {
    log('win-fanfare');
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => toneAt(c, { f, dur: 0.22, vol: 0.14, at: i * 0.11, type: 'triangle' }));
    notes.forEach((f) => toneAt(c, { f, dur: 0.5, vol: 0.09, at: 0.48, type: 'sine' }));
  });
}

/** Demon appearance — low roar + whisper. */
export function playDemon(): void {
  withAudio((c) => {
    log('demon');
    toneAt(c, { f: 70, f2: 34, dur: 0.35, vol: 0.32, type: 'sine' });
    toneAt(c, { f: 55, f2: 40, dur: 1.2, vol: 0.2, at: 0.05, type: 'sawtooth' });
    toneAt(c, { f: 58.5, f2: 43, dur: 1.2, vol: 0.15, at: 0.05, type: 'sawtooth' });
    noiseAt(c, { dur: 0.9, vol: 0.1, at: 0.25, freq: 1800, q: 2 });
    noiseAt(c, { dur: 0.6, vol: 0.06, at: 0.6, freq: 900, q: 3 });
  });
}

/** Browser error — two descending dull tones. */
export function playBrowserError(): void {
  withAudio((c) => {
    log('browser-error');
    toneAt(c, { f: 220, dur: 0.14, vol: 0.14, type: 'triangle' });
    toneAt(c, { f: 174, dur: 0.24, vol: 0.14, at: 0.16, type: 'triangle' });
    toneAt(c, { f: 110, f2: 55, dur: 0.28, vol: 0.12, at: 0.05, type: 'sine' });
  });
}

/** Countdown tick — short sharp tick (last 10 seconds of the timer). */
export function playCountdownTick(): void {
  withAudio((c) => {
    log('countdown-tick');
    toneAt(c, { f: 1000, dur: 0.045, vol: 0.12, type: 'sine' });
  });
}

/** Entry granted — refined rising golden chord. */
export function playGrant(): void {
  withAudio((c) => {
    log('grant');
    const notes = [659.25, 783.99, 987.77, 1318.5];
    notes.forEach((f, i) => toneAt(c, { f, dur: 0.22, vol: 0.11, at: i * 0.085, type: 'sine' }));
    toneAt(c, { f: 1318.5, dur: 0.55, vol: 0.08, at: 0.34, type: 'triangle' });
  });
}
