// Hub API for «🔌 الربط والمفاتيح». Owner only (needAdmin = admin email + Google + 2FA when on),
// write endpoints rate-limited, every change goes to the admin audit log (never with the key).
import { audit } from './admin';
import { buildConn, flushUsage, publicConn, PROVIDERS, PURPOSES, readDoc, testConn, USES, writeDoc, type Conn, type ConnInput } from './connections';
import { open } from './security/crypto';
import { allow } from './security/ratelimit';
import { type Env, fail, json } from './util';

type On = (m: string, path: string, h: (c: any) => unknown) => void;
const MAX = 30;

const capMsg = (e: unknown) => {
  if (/limit|exceeded|read.?only/i.test(String(e))) fail(503, 'write_cap', 'الحفظ متوقف لحد 2 بالليل بتوقيت القاهرة (حد D1 المجاني) — جرّب بعدها');
  throw e;
};
const brief = (c: Conn) => ({ id: c.id, name: c.name, provider: c.provider, enabled: c.enabled, uses: c.uses, purposes: c.purposes, priority: c.priority, dailyCap: c.dailyCap, rpm: c.rpm, host: new URL(c.baseUrl).hostname });
/** Fields that changed (names only — never values), for the audit trail. */
const changed = (a: Conn, b: Conn, keyChanged: boolean) => [...(Object.keys(b) as (keyof Conn)[]).filter((k) => !['keySealed', 'headersSealed', 'updatedAt', 'keyLast4'].includes(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k])), ...(keyChanged ? ['apiKey'] : []), ...(a.headersSealed !== b.headersSealed ? ['headers'] : [])];

export function registerConnections(on: On, d: { needAdmin: (c: any) => Promise<string>; body: (c: any, max?: number) => Promise<Record<string, any>> }) {
  const view = async (env: Env, strict = false) => {
    const doc = await readDoc(env, strict, strict); // after a write the cache already holds the new doc
    return {
      kill: doc.kill, workersAiFallback: doc.wai, encryption: Boolean(env.FIELD_KEYS), max: MAX,
      items: doc.items.slice().sort((a, b) => a.priority - b.priority).map(publicConn),
      providers: PROVIDERS.map(({ id, emoji, nameAr, keyOnly, base, auth, authName, model, purposes, keyRequired, targetLabel, fromLabel, hint, aiKind }) => ({ id, emoji, nameAr, keyOnly, base: base ?? null, auth, authName: authName ?? null, model: model ?? '', purposes, keyRequired, targetLabel: targetLabel ?? null, fromLabel: fromLabel ?? null, hint, ai: Boolean(aiKind) })),
      uses: USES, purposes: PURPOSES,
    };
  };
  const guardWrite = async (c: any, who: string) => { if (!(await allow(c.env, 'RL_WRITE', `conn:${who}`))) fail(429, 'slow_down', 'استنى شوية — طلبات كتير'); };

  on('GET', '/api/v2/hub/connections', async (c) => { await d.needAdmin(c); await flushUsage(c.env, true).catch(() => undefined); return view(c.env, true); });

  on('POST', '/api/v2/hub/connections', async (c) => {
    const who = await d.needAdmin(c); await guardWrite(c, who);
    const input = (await d.body(c, 32_000)) as ConnInput;
    const doc = await readDoc(c.env, true, true);
    if (doc.items.length >= MAX) fail(400, 'too_many', `الحد الأقصى ${MAX} ربط`);
    const conn = await buildConn(c.env, null, input);
    try { await writeDoc(c.env, { ...doc, items: [...doc.items, conn] }); } catch (e) { capMsg(e); }
    await audit(c.env, who, 'connection.create', brief(conn)).catch(() => undefined);
    return { ok: true, id: conn.id, ...(await view(c.env)) };
  });

  on('PUT', '/api/v2/hub/connections/:id', async (c) => {
    const who = await d.needAdmin(c); await guardWrite(c, who);
    const input = (await d.body(c, 32_000)) as ConnInput;
    const doc = await readDoc(c.env, true, true);
    const old = doc.items.find((x) => x.id === c.p[0]);
    if (!old) fail(404, 'not_found', 'الربط مش موجود');
    const conn = await buildConn(c.env, old!, input);
    try { await writeDoc(c.env, { ...doc, items: doc.items.map((x) => (x.id === old!.id ? conn : x)) }); } catch (e) { capMsg(e); }
    const keyChanged = conn.keySealed !== old!.keySealed;
    await audit(c.env, who, conn.enabled !== old!.enabled && Object.keys(input).length === 1 ? `connection.${conn.enabled ? 'enable' : 'disable'}` : 'connection.update', { ...brief(conn), changed: changed(old!, conn, keyChanged) }).catch(() => undefined);
    return { ok: true, ...(await view(c.env)) };
  });

  on('DELETE', '/api/v2/hub/connections/:id', async (c) => {
    const who = await d.needAdmin(c); await guardWrite(c, who);
    const doc = await readDoc(c.env, true, true);
    const old = doc.items.find((x) => x.id === c.p[0]);
    if (!old) fail(404, 'not_found', 'الربط مش موجود');
    try { await writeDoc(c.env, { ...doc, items: doc.items.filter((x) => x.id !== old!.id) }); } catch (e) { capMsg(e); }
    await audit(c.env, who, 'connection.delete', brief(old!)).catch(() => undefined);
    return { ok: true, ...(await view(c.env)) };
  });

  on('POST', '/api/v2/hub/connections/:id/test', async (c) => {
    const who = await d.needAdmin(c);
    if (!(await allow(c.env, 'RL_OTP', `conntest:${who}`))) fail(429, 'slow_down', 'استنى دقيقة قبل تجربة تانية');
    const doc = await readDoc(c.env, true, true);
    const conn = doc.items.find((x) => x.id === c.p[0]);
    if (!conn) fail(404, 'not_found', 'الربط مش موجود');
    const r = await testConn(c.env, conn!);
    await flushUsage(c.env, true).catch(() => undefined);
    await audit(c.env, who, 'connection.test', { id: conn!.id, name: conn!.name, ok: r.ok, status: r.status }).catch(() => undefined);
    return { ...r, item: publicConn(conn!) };
  });

  // Reveal a stored key to the owner (super admin only — needAdmin). The value is decrypted on demand,
  // never cached (no-store), rate-limited, and every reveal is audited (who/when/which connection — never the value).
  on('POST', '/api/v2/hub/connections/:id/reveal', async (c) => {
    const who = await d.needAdmin(c);
    if (!(await allow(c.env, 'RL_OTP', `connreveal:${who}`))) fail(429, 'slow_down', 'استنى دقيقة قبل إظهار تاني');
    const doc = await readDoc(c.env, true, true);
    const conn = doc.items.find((x) => x.id === c.p[0]);
    if (!conn) fail(404, 'not_found', 'الربط مش موجود');
    if (!conn!.keySealed) fail(400, 'no_key', 'الربط ده من غير مفتاح');
    let key: string;
    try { key = await open(c.env.FIELD_KEYS, `conn:${conn!.id}`, conn!.keySealed!); } catch { fail(500, 'decrypt_failed', 'مش قادر أفك تشفير المفتاح دلوقتي'); }
    await audit(c.env, who, 'connection.reveal', { id: conn!.id, name: conn!.name, provider: conn!.provider }).catch(() => undefined);
    return json({ ok: true, id: conn!.id, key: key! }, 200, { 'cache-control': 'no-store' });
  });

  // Global kill switch (all connections off at once, instantly reversible) + Workers AI fallback switch.
  on('POST', '/api/v2/hub/connections/kill', async (c) => {
    const who = await d.needAdmin(c); await guardWrite(c, who);
    const b = await d.body(c, 2000);
    const doc = await readDoc(c.env, true, true);
    const next = { ...doc, kill: b.kill === undefined ? doc.kill : b.kill === true, wai: b.workersAiFallback === undefined ? doc.wai : b.workersAiFallback === true };
    try { await writeDoc(c.env, next); } catch (e) { capMsg(e); }
    await audit(c.env, who, 'connection.kill', { kill: next.kill, workersAiFallback: next.wai }).catch(() => undefined);
    return { ok: true, ...(await view(c.env)) };
  });
}
