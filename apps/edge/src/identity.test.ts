// Guard v2 — identity + 20-point economy + path lock, on the fake in-memory D1.
// Proves the exact holes from the diagnosis are closed: a new fingerprint from
// the same IP inherits state; the same device from a new IP carries state;
// points never self-destruct; tamper deducts; the path lock is server-side.
import { describe, expect, it } from 'vitest';
import {
  GK_MSG_CAP, POINTS_TARGET, addPoints, applyTamperPenalty, choosePath, clearPathLock,
  countGuardMessage, enforcePath, markPathUsed, pointsForGame, pointsForScore,
  refundGuardMessage, resolveIdentity, setBanState, spendPointsForGrant, touchIdentity,
} from './identity';
import { FakeDb, fakeEnv } from './test-fake-db';

const FP1 = 'fnv1111111111111111';
const FP2 = 'fnv2222222222222222';
const IP1 = 'iphash-aaaa-00000001';
const IP2 = 'iphash-bbbb-00000002';

const pastSec = (days: number) => Math.floor(Date.now() / 1000) - days * 86400;

describe('points math (pure)', () => {
  it('judge score → points: 7→1, 8→2, 9→3, 10→4, below 7 → 0', () => {
    expect(pointsForScore(6)).toBe(0);
    expect(pointsForScore(6.9)).toBe(0);
    expect(pointsForScore(7)).toBe(1);
    expect(pointsForScore(8)).toBe(2);
    expect(pointsForScore(9)).toBe(3);
    expect(pointsForScore(10)).toBe(4);
    expect(pointsForScore(11)).toBe(4);
    expect(pointsForScore(Number.NaN)).toBe(0);
  });
  it('game win → points: wheel 7, wheel 1day 20, riddle 7, price 6', () => {
    expect(pointsForGame('wheel')).toBe(7);
    expect(pointsForGame('wheel', '30min')).toBe(7);
    expect(pointsForGame('wheel', '1day')).toBe(POINTS_TARGET);
    expect(pointsForGame('riddle')).toBe(7);
    expect(pointsForGame('price')).toBe(6);
  });
});

describe('identity union (fp ∪ IP)', () => {
  it('a new fingerprint from the same IP inherits the points', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await addPoints(env, FP1, IP1, 13, 'judge');
    const id = await resolveIdentity(env, FP2, IP1);
    expect(id.points).toBe(13);
  });
  it('the same device from a new IP carries its points with it', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await addPoints(env, FP1, IP1, 7, 'riddle');
    const id = await resolveIdentity(env, FP1, IP2);
    expect(id.points).toBe(7);
  });
  it('a brand-new fingerprint AND IP start at zero', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await addPoints(env, FP1, IP1, 7, 'riddle');
    const id = await resolveIdentity(env, FP2, IP2);
    expect(id.points).toBe(0);
  });
  it('points never self-destruct: earning again keeps the balance (no grant yet)', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await addPoints(env, FP1, IP1, 7, 'riddle');
    await addPoints(env, FP1, IP1, 6, 'price');
    expect((await resolveIdentity(env, FP1, IP1)).points).toBe(13);
  });
  it('writes add to the union balance (a shared CGNAT IP merges — documented limit)', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await addPoints(env, FP1, IP1, 7, 'riddle');
    // A second fingerprint on the same IP earns too: the union balance grows.
    await addPoints(env, FP2, IP1, 6, 'price');
    const id = await resolveIdentity(env, FP1, IP1);
    expect(id.points).toBe(13);
  });
  it('points expire after 7 days of inactivity', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await addPoints(env, FP1, IP1, 13, 'judge');
    for (const row of db.identities.values()) row.points_updated_at = pastSec(8);
    expect((await resolveIdentity(env, FP1, IP1)).points).toBe(0);
    for (const row of db.identities.values()) row.points_updated_at = pastSec(6);
    expect((await resolveIdentity(env, FP1, IP1)).points).toBe(13);
  });
  it('tamper deducts 5, floored at zero, and is written to the ledger', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await addPoints(env, FP1, IP1, 7, 'riddle');
    expect(await applyTamperPenalty(env, FP1, IP1)).toBe(2);
    expect(await applyTamperPenalty(env, FP1, IP1)).toBe(0);
    expect(await applyTamperPenalty(env, FP1, IP1)).toBe(0);
    const rows = db.ledger.filter((l) => l.reason === 'tamper');
    expect(rows).toHaveLength(3);
    expect(rows[0].delta).toBe(-5);
  });
  it('a stale linked row cannot resurrect deducted points', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await addPoints(env, FP1, IP1, 13, 'judge');
    await addPoints(env, FP2, IP1, 0, 'judge'); // link FP2 into the union
    await applyTamperPenalty(env, FP1, IP1); // 13 → 8 on every linked row
    expect((await resolveIdentity(env, FP2, IP1)).points).toBe(8);
  });
  it('reaching 20 grants, and spending the grant zeroes the balance with a ledger row', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    const r1 = await addPoints(env, FP1, IP1, 13, 'judge');
    expect(r1.granted).toBe(false);
    const r2 = await addPoints(env, FP1, IP1, 7, 'wheel');
    expect(r2.balance).toBe(20);
    expect(r2.granted).toBe(true);
    expect(await spendPointsForGrant(env, FP1, IP1)).toBe(20);
    expect((await resolveIdentity(env, FP1, IP1)).points).toBe(0);
    expect(db.ledger.some((l) => l.reason === 'grant' && l.delta === -20 && l.balance_after === 0)).toBe(true);
  });
});

describe('guard message cap (union)', () => {
  it('8 messages a day per identity; the 8th leaves zero; refund restores one', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    for (let i = 0; i < GK_MSG_CAP; i++) await countGuardMessage(env, FP1, IP1);
    const id = await resolveIdentity(env, FP1, IP1);
    expect(id.msgsUsed).toBe(8);
    expect(id.msgsLeft).toBe(0);
    await refundGuardMessage(env, FP1, IP1);
    expect((await resolveIdentity(env, FP1, IP1)).msgsLeft).toBe(1);
  });
  it('the cap follows the union: a new fingerprint on the same IP shares it', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    for (let i = 0; i < 5; i++) await countGuardMessage(env, FP1, IP1);
    for (let i = 0; i < 3; i++) await countGuardMessage(env, FP2, IP1);
    expect((await resolveIdentity(env, FP2, IP1)).msgsLeft).toBe(0);
  });
});

describe('path lock', () => {
  it('choosing a path locks it; switching inside the 5-minute grace is allowed', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    const c1 = await choosePath(env, FP1, IP1, 'games');
    expect(c1.ok).toBe(true);
    const c2 = await choosePath(env, FP1, IP1, 'guard');
    expect(c2.ok).toBe(true);
    expect((await resolveIdentity(env, FP1, IP1)).path).toBe('guard');
  });
  it('the first action hardens the lock immediately (grace ends)', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await choosePath(env, FP1, IP1, 'games');
    await markPathUsed(env, FP1, IP1);
    const c = await choosePath(env, FP1, IP1, 'guard');
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.path).toBe('games');
  });
  it('after the 5-minute grace, switching is refused even without any action', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await choosePath(env, FP1, IP1, 'games');
    for (const row of db.identities.values()) row.path_grace_until = pastSec(0) - 1;
    const c = await choosePath(env, FP1, IP1, 'guard');
    expect(c.ok).toBe(false);
  });
  it('the lock expires after 24h and the visitor can choose again', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await choosePath(env, FP1, IP1, 'games');
    await markPathUsed(env, FP1, IP1);
    for (const row of db.identities.values()) row.path_expires_at = pastSec(0) - 1;
    expect((await resolveIdentity(env, FP1, IP1)).path).toBeNull();
    const c = await choosePath(env, FP1, IP1, 'guard');
    expect(c.ok).toBe(true);
  });
  it('enforcePath: no path → path_required; wrong path → path_locked', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    const none = await touchIdentity(env, FP1, IP1);
    try { enforcePath(none, 'guard'); expect.unreachable(); } catch (e) { expect((e as { code?: string }).code).toBe('path_required'); }
    await choosePath(env, FP1, IP1, 'games');
    const locked = await resolveIdentity(env, FP1, IP1);
    try { enforcePath(locked, 'guard'); expect.unreachable(); } catch (e) { expect((e as { code?: string }).code).toBe('path_locked'); }
    expect(() => enforcePath(locked, 'games')).not.toThrow();
  });
  it('admin clear removes the lock from the whole union', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await choosePath(env, FP1, IP1, 'games');
    await markPathUsed(env, FP1, IP1);
    await clearPathLock(env, FP2, IP1); // admin clears via the IP side
    expect((await resolveIdentity(env, FP1, IP1)).path).toBeNull();
    const c = await choosePath(env, FP1, IP1, 'guard');
    expect(c.ok).toBe(true);
  });
});

describe('ban mirror (Guard v2 IP threshold — DESIGN.md §3)', () => {
  const BAN = { level: 2, bannedUntil: 1797311783, violations: 2 };
  it('one fingerprint\'s ban lands on the fp row only — the shared IP row stays clean', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await setBanState(env, FP1, IP1, BAN);
    const fpRow = db.identities.get(`fp:${FP1}`);
    expect(fpRow?.ban_level).toBe(2);
    expect(fpRow?.banned_until).toBe(1797311783);
    const ipRow = db.identities.get(`ip:${IP1}`);
    expect(ipRow?.ban_level ?? 0).toBe(0);
    expect(ipRow?.banned_until ?? 0).toBe(0);
    // The union still reports the fp's own ban (max over linked rows).
    expect((await resolveIdentity(env, FP1, IP1)).banLevel).toBe(2);
    // …but a different fingerprint from the same IP is NOT banned.
    expect((await resolveIdentity(env, FP2, IP1)).banLevel).toBe(0);
  });
  it('mirrorIp writes the IP row too (explicit IP ban)', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await setBanState(env, FP1, IP1, BAN, { mirrorIp: true });
    expect(db.identities.get(`ip:${IP1}`)?.ban_level).toBe(2);
    expect((await resolveIdentity(env, FP2, IP1)).banLevel).toBe(2);
  });
  it('a ban never lowers a higher ban already on the row', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await setBanState(env, FP1, IP1, { level: 3, bannedUntil: 1799292379, violations: 4 });
    await setBanState(env, FP1, IP1, BAN);
    expect(db.identities.get(`fp:${FP1}`)?.ban_level).toBe(3);
    expect(db.identities.get(`fp:${FP1}`)?.banned_until).toBe(1799292379);
  });
  it('a clear actually zeroes the mirror (unban works)', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await setBanState(env, FP1, IP1, BAN);
    expect((await resolveIdentity(env, FP1, IP1)).banLevel).toBe(2);
    await setBanState(env, FP1, IP1, { level: 0, bannedUntil: 0, violations: 0 });
    expect((await resolveIdentity(env, FP1, IP1)).banLevel).toBe(0);
    expect((await resolveIdentity(env, FP1, IP1)).bannedUntil).toBe(0);
  });
  it('an ip-only clear zeroes the IP row without touching the fp row', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as any;
    await setBanState(env, FP1, IP1, BAN, { mirrorIp: true });
    await setBanState(env, '', IP1, { level: 0, bannedUntil: 0, violations: 0 }, { mirrorIp: true });
    expect(db.identities.get(`ip:${IP1}`)?.ban_level).toBe(0);
    expect(db.identities.get(`fp:${FP1}`)?.ban_level).toBe(2);
  });
});

describe('identity lookup cost (2026-12-09)', () => {
  it('an IP linked to hundreds of fingerprints resolves with batched reads, not one query per row', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db);
    for (let i = 0; i < 250; i++) {
      const fp = `fnv${String(i).padStart(16, '0')}`;
      await touchIdentity(env, fp, IP1);
    }
    db.inQueries = 0;
    const id = await resolveIdentity(env, FP1, IP1);
    expect(id.linkedIds.length).toBeGreaterThan(100);
    expect(db.inQueries).toBeLessThanOrEqual(4);
  });
});
