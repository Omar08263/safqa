/**
 * 💌 Named luxury invites (Omar 2026-12-09): the Hub types ONLY a person's name → a unique code + link
 * (/invite/<code>) that opens a 3D envelope card with the name and an Arabic welcome line.
 * Mode per invite: «مؤقت» (default; access ends `hours` after creation / after switching to temporary)
 * or «دائم» (owner's explicit choice). The mode lives in access_codes.expires_at, so the existing
 * per-request cid checks (access session + gate status) enforce a switch immediately, server-side.
 */
import { codeHash } from './access';
import { codePrefix, newCode } from './gate';
import { open, seal } from './security/crypto';
import { readJson, uid, fail, type Env } from './util';
import { SITE } from './gate-v3';

type Ctx = { env: Env; req: Request; url: URL; p: string[] };
type On = (m: string, path: string, h: (c: Ctx) => unknown) => void;

export const PERM_YEARS = 10;
export const HOUR_CHOICES = [1, 6, 24, 72, 168, 720] as const;
export const WELCOMES = [
  'اخترناك بالاسم… لأن الصفقات الحلوة تستاهل ناس مميّزة زيّك.',
  'الباب ده مش مفتوح لأي حد — بس إنت مش أي حد.',
  'أهلاً بيك في صفقة: هنا الأسعار بتتكشف قبل ما تتغيّر.',
  'دعوة خاصة بتوقيع عمر — ادخل واختار أحسن صفقة النهارده.',
  'مكانك محجوز… وأحسن العروض مستنياك.',
  'لأن ذوقك عالي، الدعوة دي معمولة لك مخصوص.',
];
export const inviteCardLink = (code: string) => `${SITE}/invite/${encodeURIComponent(code)}`;
export function pickWelcome(name: string): string {
  let h = 0; for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return WELCOMES[h % WELCOMES.length];
}
export function cleanName(v: unknown): string {
  return String(v ?? '').replace(/[<>"'`\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}
/** Pure: access end for a mode (seconds). */
export function modeExpiry(mode: 'temp' | 'perm', hours: number, nowSec: number): number {
  return mode === 'perm' ? nowSec + PERM_YEARS * 365 * 86400 : nowSec + snapHours(hours) * 3600;
}
export function snapHours(h: unknown): number {
  const n = Number(h); return (HOUR_CHOICES as readonly number[]).includes(n) ? n : 24;
}

let ready = false;
async function ensure(env: Env) {
  if (ready) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS gate_named (
    code_id TEXT PRIMARY KEY, name TEXT NOT NULL, welcome TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'temp',
    hours INTEGER NOT NULL DEFAULT 24, code_sealed TEXT, created_at INTEGER NOT NULL)`).run();
  // 6.7.0: per-invite style («classic» envelope with words, «silent» wordless 3D).
  try { await env.DB.prepare("ALTER TABLE gate_named ADD COLUMN style TEXT NOT NULL DEFAULT 'classic'").run(); } catch { /* already there */ }
  ready = true;
}

export function registerNamedInvites(on: On, d: { needAdmin: (c: Ctx) => Promise<unknown> }) {
  on('POST', '/api/v2/admin/invites/named', async (c) => {
    await d.needAdmin(c);
    await ensure(c.env);
    const b = await readJson<{ name?: string; mode?: string; hours?: number; style?: string }>(c.req);
    const style = b.style === 'silent' ? 'silent' : 'classic';
    const name = cleanName(b.name);
    if (name.length < 2) fail(400, 'name', 'اكتب اسم الشخص');
    const mode = b.mode === 'perm' ? 'perm' : 'temp';
    const hours = snapHours(b.hours);
    const now = Math.floor(Date.now() / 1000);
    const code = newCode(); const id = uid('ac'); const exp = modeExpiry(mode, hours, now);
    const welcome = pickWelcome(name);
    await c.env.DB.prepare('INSERT INTO access_codes (id, code_hash, prefix, label, src, expires_at, max_uses, uses, revoked, created_at, created_by) VALUES (?,?,?,?,?,?,?,0,0,?,?)')
      .bind(id, await codeHash(c.env, code), codePrefix(code), `💌 ${name}`.slice(0, 60), 'invite:named', exp, 3, now, 'owner').run();
    const sealed = await seal(c.env.FIELD_KEYS, `ni:${id}`, code).catch(() => null);
    await c.env.DB.prepare('INSERT INTO gate_named (code_id, name, welcome, mode, hours, code_sealed, created_at, style) VALUES (?,?,?,?,?,?,?,?)')
      .bind(id, name, welcome, mode, hours, sealed, now, style).run();
    return { ok: true, id, code, link: inviteCardLink(code), name, welcome, mode, hours, style, expiresAt: exp * 1000 };
  });

  on('GET', '/api/v2/admin/invites/named', async (c) => {
    await d.needAdmin(c);
    await ensure(c.env);
    const rows = await c.env.DB.prepare(`SELECT n.code_id AS id, n.name, n.welcome, n.mode, n.hours, n.style, n.code_sealed, n.created_at,
      a.prefix, a.uses, a.max_uses, a.expires_at, a.revoked, a.last_used_at FROM gate_named n JOIN access_codes a ON a.id = n.code_id
      ORDER BY n.created_at DESC LIMIT 100`).all<Record<string, unknown>>();
    const now = Date.now();
    const list = [];
    for (const r of rows.results) {
      let link: string | null = null;
      if (r.code_sealed) { try { link = inviteCardLink(await open(c.env.FIELD_KEYS, `ni:${r.id}`, String(r.code_sealed))); } catch { /* key rotated */ } }
      const exp = Number(r.expires_at) * 1000;
      const status = Number(r.revoked) === 1 ? 'revoked' : exp <= now ? 'expired' : Number(r.uses) > 0 ? 'active' : 'pending';
      list.push({ id: r.id, name: r.name, mode: r.mode, style: r.style === 'silent' ? 'silent' : 'classic', hours: Number(r.hours), prefix: r.prefix, uses: Number(r.uses), maxUses: Number(r.max_uses), expiresAt: exp, status, link, createdAt: Number(r.created_at) * 1000 });
    }
    return { ok: true, hours: HOUR_CHOICES, invites: list };
  });

  /** Switch Temporary ⇄ Permanent (or change the temporary duration). Enforced on the next 60 s revalidation. */
  on('POST', '/api/v2/admin/invites/mode', async (c) => {
    await d.needAdmin(c);
    await ensure(c.env);
    const b = await readJson<{ id?: string; mode?: string; hours?: number }>(c.req);
    const id = String(b.id ?? ''); const mode = b.mode === 'perm' ? 'perm' : 'temp'; const hours = snapHours(b.hours);
    const now = Math.floor(Date.now() / 1000); const exp = modeExpiry(mode, hours, now);
    const r = await c.env.DB.prepare('UPDATE gate_named SET mode=?, hours=? WHERE code_id=?').bind(mode, hours, id).run();
    if (Number(r.meta?.changes ?? 0) !== 1) fail(404, 'nf', 'الدعوة مش موجودة');
    await c.env.DB.prepare("UPDATE access_codes SET expires_at=? WHERE id=? AND src='invite:named'").bind(exp, id).run();
    return { ok: true, mode, hours, expiresAt: exp * 1000 };
  });

  /** Switch the look: «classic» (words) ⇄ «silent» (wordless 3D). Access/mode untouched. */
  on('POST', '/api/v2/admin/invites/style', async (c) => {
    await d.needAdmin(c);
    await ensure(c.env);
    const b = await readJson<{ id?: string; style?: string }>(c.req);
    const style = b.style === 'silent' ? 'silent' : 'classic';
    const r = await c.env.DB.prepare('UPDATE gate_named SET style=? WHERE code_id=?').bind(style, String(b.id ?? '')).run();
    if (Number(r.meta?.changes ?? 0) !== 1) fail(404, 'nf', 'الدعوة مش موجودة');
    return { ok: true, style };
  });

  /** Public: what the envelope shows. Reveals only the name + welcome line + validity for a valid code. */
  on('GET', '/api/v6/invite-card', async (c) => {
    const code = String(c.url.searchParams.get('c') ?? '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
    if (code.length < 6) return { ok: false };
    await ensure(c.env);
    const row = await c.env.DB.prepare(`SELECT n.name, n.welcome, n.mode, n.style, a.expires_at, a.revoked, a.uses, a.max_uses FROM access_codes a
      JOIN gate_named n ON n.code_id = a.id WHERE a.code_hash=? AND a.src='invite:named'`).bind(await codeHash(c.env, code)).first<Record<string, unknown>>();
    if (!row) return { ok: false };
    const exp = Number(row.expires_at) * 1000;
    const valid = Number(row.revoked) === 0 && exp > Date.now();
    const silent = row.style === 'silent';
    // Wordless style renders no words, so the name/line aren't even sent.
    return { ok: true, valid, style: silent ? 'silent' : 'classic', name: silent ? null : row.name, welcome: silent ? null : row.welcome, mode: row.mode, expiresAt: row.mode === 'perm' ? null : exp };
  });
}
