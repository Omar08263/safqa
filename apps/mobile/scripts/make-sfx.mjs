// Generates the app's UI sounds — synthesised from scratch (no samples, no third-party audio), released CC0-1.0.
// Each cue is rendered to a temporary WAV and encoded to a tiny mono AAC .m4a (< 10 KB each) with ffmpeg.
// Run: node scripts/make-sfx.mjs   (needs ffmpeg on PATH). The .m4a files in assets/sfx are what ships.
import { writeFileSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const SR = 44100;
function wav(samples) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => b.writeInt16LE(Math.max(-1, Math.min(1, s)) * 32767 | 0, 44 + i * 2));
  return b;
}
const env = (t, a, d) => (t < a ? t / a : Math.exp(-(t - a) / d));
function render(dur, fn) { const n = Math.round(dur * SR), out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = fn(i / SR); // soft reverb tail
  const taps = [[0.031, 0.25], [0.053, 0.18], [0.079, 0.12], [0.113, 0.08]]; const r = Float32Array.from(out); for (const [dl, g] of taps) { const k = Math.round(dl * SR); for (let i = k; i < n; i++) r[i] += out[i - k] * g; } return Array.from(r); }
const note = (f, t, t0, dur, g = 0.3, tone = 0) => (t < t0 ? 0 : g * env(t - t0, 0.004, dur) * (Math.sin(2 * Math.PI * f * (t - t0)) + tone * Math.sin(4 * Math.PI * f * (t - t0)) * 0.3));
const SFX = {
  tap: [0.12, (t) => note(1320 - 3000 * t, t, 0, 0.025, 0.22) + (Math.random() * 2 - 1) * 0.04 * env(t, 0.001, 0.008)],
  nav: [0.25, (t) => note(660 + 900 * t, t, 0, 0.06, 0.2, 1)],
  ok: [0.6, (t) => [784, 988, 1319].reduce((s, f, i) => s + note(f, t, i * 0.07, 0.18, 0.18), 0)],
  no: [0.32, (t) => note(330 - 150 * t, t, 0, 0.12, 0.3, 1)],
  alert: [0.55, (t) => note(880, t, 0, 0.08, 0.25) + note(1175, t, 0.16, 0.12, 0.25)],
  coin: [0.45, (t) => note(1568, t, 0, 0.04, 0.2, 1) + note(2093, t, 0.07, 0.15, 0.18, 1)],
  chime: [1.1, (t) => [523, 659, 784, 1047].reduce((s, f, i) => s + note(f, t, i * 0.09, 0.3, 0.14), 0)],
  // Favourite: warm two-note pluck.
  fav: [0.55, (t) => note(659, t, 0, 0.07, 0.22, 1) + note(880, t, 0.07, 0.16, 0.2) + note(1319, t, 0.13, 0.12, 0.1)],
  // Alert saved: a little bell that rings twice and settles upward.
  bell: [0.9, (t) => note(880, t, 0, 0.14, 0.2, 1) + note(880, t, 0.12, 0.16, 0.16, 1) + note(1319, t, 0.26, 0.2, 0.14)],
  // Toggle: two quick wooden ticks.
  toggle: [0.2, (t) => note(1100, t, 0, 0.02, 0.18, 1) + note(1480, t, 0.045, 0.025, 0.16, 1)],
  // Delete: a soft falling blip.
  del: [0.3, (t) => note(660 - 700 * t, t, 0, 0.08, 0.22, 1)],
};
const outDir = new URL('../assets/sfx/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'safqa-sfx-'));
for (const [k, [d, fn]] of Object.entries(SFX)) {
  const w = join(tmp, `${k}.wav`);
  writeFileSync(w, wav(render(d, fn)));
  const out = join(outDir, `${k}.m4a`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', w, '-ac', '1', '-ar', '24000', '-c:a', 'aac', '-b:a', '36k', '-movflags', '+faststart', out]);
  const kb = statSync(out).size / 1024;
  console.log(`${k}.m4a ${kb.toFixed(1)} KB`);
  if (kb >= 10) throw new Error(`${k}.m4a is ${kb.toFixed(1)} KB (limit 10 KB)`);
}
rmSync(tmp, { recursive: true, force: true });
