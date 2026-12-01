import { describe, expect, it } from 'vitest';
import { b64u, type Device, hmacB64, open, safetyNumber, seal, unb64u } from './e2e';

async function dev(id: string, scope: string): Promise<Device> {
  const p = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])) as CryptoKeyPair;
  return { scope, id, pub: b64u(await crypto.subtle.exportKey('raw', p.publicKey)), priv: p.privateKey };
}
describe('e2e', () => {
  it('round-trips to the recipient and the sender, and nobody else', async () => {
    const a = await dev('dvA', 'u:a'); const b = await dev('dvB', 'u:b'); const eve = await dev('dvE', 'u:e');
    const targets = [a, b].map((d) => ({ id: d.id!, owner: d.scope, pub: d.pub }));
    const s = await seal(a, 'dm_x', 'a', targets, { t: '  أهلاً 👋 السعر ده حقيقي؟ ' });
    const wire = { seq: 1, id: 'em1', sender: 'a', dev: s.dev, iv: s.iv, ct: s.ct, wraps: s.wraps, commit: s.commit, at: '' };
    const sd = { id: a.id!, owner: 'a', pub: a.pub };
    expect((await open(b, 'dm_x', wire, sd))?.t).toBe('أهلاً 👋 السعر ده حقيقي؟');
    expect((await open(a, 'dm_x', wire, sd))?.t).toBe('أهلاً 👋 السعر ده حقيقي؟');
    expect(await open(eve, 'dm_x', wire, sd)).toBeNull();
    expect(await open(b, 'dm_other', wire, sd)).toBeNull(); // bound to the conversation
    const bad = { ...wire, ct: wire.ct.slice(0, -2) + (wire.ct.endsWith('A') ? 'B' : 'A') };
    expect(await open(b, 'dm_x', bad, sd)).toBeNull();
  });
  it('franking: a revealed message verifies against the server commitment, a forged one does not', async () => {
    const a = await dev('dvA', 'u:a'); const b = await dev('dvB', 'u:b');
    const s = await seal(a, 'dm_x', 'a', [{ id: b.id!, owner: 'b', pub: b.pub }], { t: 'حوّل فودافون كاش 0101' });
    const env = await open(b, 'dm_x', { seq: 1, id: 'm', sender: 'a', dev: s.dev, iv: s.iv, ct: s.ct, wraps: s.wraps, commit: s.commit, at: '' }, { id: a.id!, owner: 'a', pub: a.pub });
    expect(await hmacB64(unb64u(env!.fk), env!.t)).toBe(s.commit);
    expect(await hmacB64(unb64u(env!.fk), 'نص متفبرك')).not.toBe(s.commit);
  });
  it('safety number is the same on both sides', async () => {
    expect(await safetyNumber(['x', 'y'], ['z'])).toBe(await safetyNumber(['z'], ['y', 'x']));
  });
});
