import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SESSION_KEY, clearTempSession, formatHMS, isExpiringSoon, readTempSession, writeTempSession } from './session';

function installLs() {
  const store = new Map<string, string>();
  const ls = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
  vi.stubGlobal('localStorage', ls);
  return store;
}

describe('session countdown', () => {
  beforeEach(() => { installLs(); });
  it('formats HH:MM:SS and clamps at zero', () => {
    expect(formatHMS(30 * 60 * 1000)).toBe('00:30:00');
    expect(formatHMS((2 * 3600 + 5 * 60 + 9) * 1000)).toBe('02:05:09');
    expect(formatHMS(27 * 3600 * 1000)).toBe('27:00:00');
    expect(formatHMS(999)).toBe('00:00:00');
    expect(formatHMS(-5000)).toBe('00:00:00');
  });
  it('flags the last 5 minutes as expiring soon', () => {
    expect(isExpiringSoon(5 * 60 * 1000)).toBe(true);
    expect(isExpiringSoon(4 * 60 * 1000 + 999)).toBe(true);
    expect(isExpiringSoon(5 * 60 * 1000 + 1)).toBe(false);
    expect(isExpiringSoon(0)).toBe(false);
    expect(isExpiringSoon(-1000)).toBe(false);
  });
  it('round-trips the temp session meta and rejects junk', () => {
    expect(readTempSession()).toBeNull();
    writeTempSession({ exp: 1_800_000_000_000, via: 'guard' });
    expect(readTempSession()).toEqual({ exp: 1_800_000_000_000, via: 'guard' });
    clearTempSession();
    expect(readTempSession()).toBeNull();
    const store = installLs();
    store.set(SESSION_KEY, '{"exp":"soon","via":"guard"}');
    expect(readTempSession()).toBeNull();
    store.set(SESSION_KEY, '{"exp":123,"via":"owner"}');
    expect(readTempSession()).toBeNull();
    store.set(SESSION_KEY, 'not json{');
    expect(readTempSession()).toBeNull();
  });
});
