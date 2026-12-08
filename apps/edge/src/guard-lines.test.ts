// Guard lines — the villain persona: sarcasm for exploiters only, escalating
// per offence, never for an innocent visitor. Context gating is the test.
import { describe, expect, it } from 'vitest';
import { DEMON_MOTTO, HOST, VILLAIN, hostLine, villainLine } from './guard-lines';

const BANNED = [/لعنة|حيوان|غبي|أحمق|كلب|حمار/i]; // no real personal insults, ever

describe('villain lines', () => {
  it('covers every abuse context with at least 3 escalating lines', () => {
    const ctxs = ['cheat', 'brokenWheel', 'riddleFast', 'darkRoom', 'cooldown', 'injection', 'priceInstant', 'fakeWin', 'returnBanned', 'honeypot'] as const;
    expect(Object.keys(VILLAIN).length).toBeGreaterThanOrEqual(10);
    for (const c of ctxs) {
      expect(VILLAIN[c].length).toBeGreaterThanOrEqual(3);
      for (const line of VILLAIN[c]) {
        expect(line.length).toBeGreaterThan(10);
        for (const re of BANNED) expect(line).not.toMatch(re);
      }
    }
    // ~15+ sarcastic lines minimum across contexts.
    const total = Object.values(VILLAIN).reduce((n, a) => n + a.length, 0);
    expect(total).toBeGreaterThanOrEqual(15);
  });
  it('escalates: offence 1 → line 0, 2 → line 1, 3+ → line 2', () => {
    expect(villainLine('cheat', 1)).toBe(VILLAIN.cheat[0]);
    expect(villainLine('cheat', 2)).toBe(VILLAIN.cheat[1]);
    expect(villainLine('cheat', 3)).toBe(VILLAIN.cheat[2]);
    expect(villainLine('cheat', 9)).toBe(VILLAIN.cheat[2]);
  });
  it('fills the exploiter number placeholder', () => {
    const line = villainLine('returnBanned', 1, { n: 47 });
    expect(line).toContain('47');
    expect(line).not.toContain('{n}');
  });
  it('motto is the guard’s signature', () => {
    expect(DEMON_MOTTO).toBe('أنا مش حارس بوابة، أنا كابوس المستغلين.');
  });
});

describe('host lines (honest visitors)', () => {
  it('every host context has kind, witty lines — no villain sarcasm leaks in', () => {
    const villainTexts = new Set(Object.values(VILLAIN).flat());
    for (const [ctx, lines] of Object.entries(HOST)) {
      expect(lines.length).toBeGreaterThanOrEqual(1);
      for (const line of lines) expect(villainTexts.has(line)).toBe(false);
    }
    // A random host line is never one of the villain lines.
    for (let i = 0; i < 20; i++) {
      const line = hostLine('wheelWin30');
      expect(villainTexts.has(line)).toBe(false);
    }
  });
});
