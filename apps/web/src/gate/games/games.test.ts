// Entry games — client-side unit tests (pure helpers only; the server decides
// every outcome, so the client tests assert the shapes that must match it).
// The vitest env is node, so lib/edge (which touches `window` at import time
// via auth-tokens) is mocked to a test URL.
import { describe, expect, it, vi } from 'vitest';
vi.mock('../../lib/edge', () => ({ EDGE_URL: 'https://edge.test' }));
import { appealUrl, expelUrl } from '../expel';
import { fnvHex, getFingerprint } from './fingerprint';
import { isSoundMuted, playBrowserError, playClick, playCountdownTick, playDemon, playGrant, playWheelSpin, playWinFanfare, setSoundMuted, soundLog } from './sounds';
import { WHEEL_LABELS } from './Wheel';

describe('fingerprint', () => {
  it('fnvHex is deterministic and stable-shaped', () => {
    expect(fnvHex('a|b|c')).toBe(fnvHex('a|b|c'));
    expect(fnvHex('a|b|c')).not.toBe(fnvHex('a|b|d'));
    expect(fnvHex('x')).toMatch(/^fnv[0-9a-f]{16}$/);
  });
  it('getFingerprint returns a stable hash', () => {
    const f = getFingerprint();
    expect(f).toMatch(/^fnv[0-9a-f]{16}$/);
    expect(getFingerprint()).toBe(f);
  });
  it('ignores any planted localStorage seed (Guard v2: no resettable id)', () => {
    const store = new Map<string, string>([['safqa.gfp', 'fnvdeadbeefdeadbeef']]);
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    } as Storage;
    expect(getFingerprint()).not.toBe('fnvdeadbeefdeadbeef');
    expect(getFingerprint()).toMatch(/^fnv[0-9a-f]{16}$/);
  });
});

describe('expel urls', () => {
  it('expelUrl points at the Worker expel chain', () => {
    expect(expelUrl('fnv0123456789abcdef')).toContain('/api/v6/access/expel?fp=fnv0123456789abcdef');
    expect(expelUrl()).toContain('/api/v6/access/expel');
  });
  it('appealUrl carries appeal=1', () => {
    expect(appealUrl('fnv0123456789abcdef')).toContain('appeal=1');
  });
});

describe('wheel labels', () => {
  it('8 segments matching the server WHEEL_SEGMENTS order', () => {
    const map: Record<string, string> = { '30 دقيقة': '30min', 'جرّب تاني': 'lose', 'هدية 🎁': 'gift', 'يوم كامل': '1day' };
    expect(WHEEL_LABELS).toHaveLength(8);
    expect(WHEEL_LABELS.map((l) => map[l])).toEqual(['30min', 'lose', '30min', 'gift', 'lose', '1day', 'lose', '30min']);
  });
});

describe('sounds (Web Audio, no files)', () => {
  it('every play is a silent no-op without an AudioContext (node) and never throws', () => {
    expect(() => {
      playClick(); playWheelSpin(); playWinFanfare(); playDemon();
      playBrowserError(); playCountdownTick(); playGrant();
    }).not.toThrow();
    expect(soundLog).toEqual([]);
  });
  it('mute preference round-trips through localStorage and silences plays', () => {
    const store = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    } as Storage;
    setSoundMuted(true);
    expect(isSoundMuted()).toBe(true);
    expect(store.get('safqa.sound.muted')).toBe('1');
    playClick();
    expect(soundLog).toEqual([]);
    setSoundMuted(false);
    expect(isSoundMuted()).toBe(false);
    expect(store.get('safqa.sound.muted')).toBe('0');
  });
});
