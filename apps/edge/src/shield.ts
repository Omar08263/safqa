/**
 * 🛡️ Shield (Omar 2026-12-09) — defensive only, on top of the abuse engine.
 *  • Edge request scan: path probes, SQLi/XSS in the query, scanner user-agents → 403 + abuse_events (reason + short evidence, never headers/secrets).
 *  • «اتظلمت؟» auto re-check: deterministic verdict over the visitor's OWN logged evidence (fp + hashed IP, last 30 days).
 *    innocent → unblock now + random in-site reward (badge/points/early access, no money).
 *    guilty  → session revoked (level ≥ 2 locks the gate), escalating temporary block; a permanent ban only goes to Omar's Hub queue.
 *  • The owner (admin login) is never scanned/blocked.
 */
import { COOLDOWN_FOREVER, fpValid, getFlag, logEvent, looksLikeHack, recordViolation, reviewAbuse } from './abuse';
import { authenticate } from './auth';
import { ipKey } from './gate';
import { liveStub } from './live/deals';
import { hubPing } from './live/routes';
import { fail, readJson, uid, type Env } from './util';

type Ctx = { env: Env; req: Request; url: URL; p: string[] };
type On = (m: string, path: string, h: (c: Ctx) => unknown) => void;

const PROBE = /(\/\.env|\/\.git\/|wp-admin|wp-login|xmlrpc\.php|phpmyadmin|\/etc\/passwd|\/proc\/self|\.\.\/|%2e%2e|\/cgi-bin\/|\/vendor\/phpunit|\.aspx?$|\/actuator|\/server-status|\/\.aws\/|\/config\.json$)/i;
const SCANNER_UA = /(sqlmap|nikto|nuclei|acunetix|masscan|zgrab|wpscan|dirbuster|gobuster|ffuf|nessus|openvas|w3af|havij|netsparker|burpcollaborator|feroxbuster)/i;
export type ScanHit = { kind: 'injection' | 'honeypot' | 'automation'; why: string; evidence: string };
/** Pure: classify one request. */
export function scanRequest(url: URL, ua: string): ScanHit | null {
  let q = url.search; try { q = decodeURIComponent(url.search.replace(/\+/g, ' ')); } catch { /* raw */ }
  if (SCANNER_UA.test(ua)) return { kind: 'automation', why: 'scanner_ua', evidence: `ua:${(ua.match(SCANNER_UA) ?? [''])[0]}` };
  if (PROBE.test(url.pathname)) return { kind: 'honeypot', why: 'path_probe', evidence: `path:${url.pathname.slice(0, 120)}` };
  if (q && looksLikeHack(q)) return { kind: 'injection', why: 'query_injection', evidence: `q:${q.replace(/(token|key|secret|password|pass|auth)=[^&]*/gi, '$1=…').slice(0, 160)}` };
  return null;
}

let ready = false;
async function ensure(env: Env) {
  if (ready) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS shield_appeals (id TEXT PRIMARY KEY, fp_hash TEXT, ip_hash TEXT, outcome TEXT, reason TEXT, evidence TEXT, reward TEXT, message TEXT, created_at INTEGER)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS shield_bans (id TEXT PRIMARY KEY, fp_hash TEXT, ip_hash TEXT, reason TEXT, evidence TEXT, status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER, decided_at INTEGER)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS shield_cfg (k TEXT PRIMARY KEY, v TEXT)`).run();
  ready = true;
}
let cfgCache: { at: number; on: boolean } | null = null;
async function scanOn(env: Env): Promise<boolean> {
  if (cfgCache && Date.now() - cfgCache.at < 30_000) return cfgCache.on;
  let on = true;
  try { await ensure(env); const r = await env.DB.prepare("SELECT v FROM shield_cfg WHERE k='scan'").first<{ v: string }>(); on = r?.v !== 'off'; } catch { /* default on */ }
  cfgCache = { at: Date.now(), on }; return on;
}

/** Called at the top of fetch (after CORS). Returns a 403 for a hit; logs in the background. Owner exempt. */
export async function shieldScan(env: Env, req: Request, url: URL, exec: ExecutionContext, headers: Record<string, string>): Promise<Response | null> {
  const hit = scanRequest(url, req.headers.get('user-agent') ?? '');
  if (!hit) return null;
  if (!(await scanOn(env))) return null;
  if (req.headers.get('authorization') && (await authenticate(env, req).catch(() => null))?.admin) return null;
  exec.waitUntil((async () => { const ik = await ipKey(env, req); await logEvent(env, 'anon', ik, hit.kind, `${hit.why} ${hit.evidence}`); })().catch(() => undefined));
  return new Response(JSON.stringify({ ok: false, error: 'blocked', reason: hit.why }), { status: 403, headers: { ...headers, 'content-type': 'application/json; charset=utf-8' } });
}

const HARD = new Set(['injection', 'tamper', 'honeypot']);
/** Pure, deterministic verdict over the visitor's own evidence. */
export function verdict(events: { kind: string; created_at: number }[], nowSec: number) {
  const recent = events.filter((e) => e.created_at > nowSec - 30 * 86400);
  const hard = recent.filter((e) => HARD.has(e.kind)).length;
  const last24h = recent.filter((e) => e.created_at > nowSec - 86400).length;
  const innocent = hard === 0 && last24h < 5;
  const reason = innocent ? 'مفيش أي محاولة اختراق مسجّلة، والنشاط في الحدود الطبيعية' : hard > 0 ? 'في محاولات اختراق مسجّلة من جهازك/شبكتك' : 'نشاط آلي كتير جدًا في آخر 24 ساعة';
  return { innocent, reason, evidence: { hard, last24h, total30d: recent.length } };
}
export const REWARDS = [
  { id: 'badge', label: 'شارة «بريء رسميًا» 🏅' },
  { id: 'points', label: '50 نقطة في صفقة ✨' },
  { id: 'early', label: 'دخول مبكر لعروض لايف 24 ساعة ⚡' },
] as const;

export function registerShield(on: On, d: { needAdmin: (c: Ctx) => Promise<unknown> }) {
  on('POST', '/api/v6/shield/recheck', async (c) => {
    const b = await readJson<{ fp?: string; message?: string }>(c.req, 4000).catch(() => ({} as { fp?: string; message?: string }));
    if (!fpValid(b.fp)) fail(400, 'bad_fp', 'بصمة غير صالحة');
    await ensure(c.env);
    const fp = String(b.fp); const ik = await ipKey(c.env, c.req); const now = Math.floor(Date.now() / 1000);
    const prev = await c.env.DB.prepare('SELECT outcome, reason, reward, created_at FROM shield_appeals WHERE fp_hash=? ORDER BY created_at DESC LIMIT 1').bind(fp).first<{ outcome: string; reason: string; reward: string | null; created_at: number }>();
    if (prev && prev.created_at > now - 6 * 3600 && prev.outcome !== 'clear') return { ok: true, outcome: prev.outcome, reason: prev.reason, reward: prev.reward, repeat: true };
    const flag = await getFlag(c.env, fp, ik).catch(() => null);
    const ev = await c.env.DB.prepare('SELECT kind, created_at FROM abuse_events WHERE (fp_hash=? OR ip_hash=?) AND created_at > ? ORDER BY created_at DESC LIMIT 300').bind(fp, ik, now - 30 * 86400).all<{ kind: string; created_at: number }>().catch(() => ({ results: [] as { kind: string; created_at: number }[] }));
    const v = verdict(ev.results, now);
    let outcome: 'clear' | 'innocent' | 'guilty' = !flag || (flag.level <= 0 && flag.banned_until <= now) ? 'clear' : v.innocent ? 'innocent' : 'guilty';
    let reward: string | null = null; let until: number | null = null;
    if (outcome === 'innocent') {
      await reviewAbuse(c.env, fp, 'unban', ik).catch(() => undefined);
      await reviewAbuse(c.env, fp, 'unban').catch(() => undefined);
      const r = REWARDS[Math.floor(Math.random() * REWARDS.length)]; reward = r.label;
    } else if (outcome === 'guilty') {
      let f = flag;
      for (let i = 0; i < 2 && (f?.level ?? 0) < 2; i++) f = await recordViolation(c.env, fp, ik, 'tamper', `appeal re-check: ${v.reason}`).catch(() => f);
      if ((f?.level ?? 0) < 4) f = await recordViolation(c.env, fp, ik, 'tamper', 'appeal re-check: escalate').catch(() => f);
      until = f?.banned_until ? f.banned_until * 1000 : null;
      if ((f?.level ?? 0) >= 3) await c.env.DB.prepare('INSERT INTO shield_bans (id, fp_hash, ip_hash, reason, evidence, status, created_at) VALUES (?,?,?,?,?,?,?)').bind(uid('sb'), fp, ik, v.reason, JSON.stringify(v.evidence), 'pending', now).run();
    }
    await c.env.DB.prepare('INSERT INTO shield_appeals (id, fp_hash, ip_hash, outcome, reason, evidence, reward, message, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(uid('sa'), fp, ik, outcome, v.reason, JSON.stringify(v.evidence), reward, String(b.message ?? '').replace(/[<>]/g, '').slice(0, 300), now).run();
    await hubPing(c.env, 'appeal');
    let credited = false;
    if (reward) {
      const a = await authenticate(c.env, c.req).catch(() => null);
      if (a) {
        const rid = reward.includes('نقطة') ? 'points' : reward.includes('شارة') ? 'badge' : 'early';
        try {
          if (rid === 'points') await c.env.DB.prepare('UPDATE users SET xp = xp + 50 WHERE id=?').bind(a.user.id).run();
          else {
            const tag = rid === 'badge' ? 'innocent' : `early-live:${now * 1000 + 24 * 3_600_000}`; // 24 h of early live access
            const row = await c.env.DB.prepare('SELECT badges FROM users WHERE id=?').bind(a.user.id).first<{ badges: string }>();
            let arr: string[] = []; try { arr = JSON.parse(row?.badges || '[]'); } catch { /* reset */ }
            if (!arr.includes(tag) && !(rid === 'early' && arr.some((x) => x === 'early-live' || (x.startsWith('early-live:') && Number(x.slice(11)) > now * 1000)))) { arr.push(tag); await c.env.DB.prepare('UPDATE users SET badges=? WHERE id=?').bind(JSON.stringify(arr), a.user.id).run(); }
          }
          credited = true;
        } catch { /* reward stays recorded only */ }
      }
    }
    return { ok: true, outcome, reason: v.reason, evidence: v.evidence, reward, credited, until };
  });

  on('GET', '/api/v2/admin/notes', async (c) => {
    await d.needAdmin(c); const s = liveStub(c.env);
    if (!s) return { ok: false, error: 'no_do' };
    return { ok: true, cfg: await s.noteCfg(), notes: await s.notes(10) };
  });
  on('POST', '/api/v2/admin/notes', async (c) => {
    await d.needAdmin(c); const s = liveStub(c.env);
    if (!s) fail(503, 'no_do', 'مش متاح دلوقتي');
    const b = await readJson<{ on?: boolean; minPct?: number; perHour?: number; test?: boolean }>(c.req);
    if (b.test) return { ok: true, test: await s!.testNote() };
    const ncfg = await s!.setNoteCfg(b); await hubPing(c.env, 'notes'); return { ok: true, cfg: ncfg };
  });
  on('GET', '/api/v2/admin/shield', async (c) => {
    await d.needAdmin(c); await ensure(c.env);
    const [ev, ap, bans, cfg] = await Promise.all([
      c.env.DB.prepare('SELECT kind, detail, created_at FROM abuse_events ORDER BY created_at DESC LIMIT 40').all(),
      c.env.DB.prepare('SELECT outcome, reason, evidence, reward, message, created_at FROM shield_appeals ORDER BY created_at DESC LIMIT 30').all(),
      c.env.DB.prepare("SELECT id, reason, evidence, status, created_at FROM shield_bans ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 30").all(),
      c.env.DB.prepare("SELECT v FROM shield_cfg WHERE k='scan'").first<{ v: string }>(),
    ]);
    return { ok: true, scan: cfg?.v !== 'off', events: ev.results, appeals: ap.results, bans: bans.results };
  });
  on('POST', '/api/v2/admin/shield/cfg', async (c) => {
    await d.needAdmin(c); await ensure(c.env);
    const b = await readJson<{ scan?: boolean }>(c.req);
    await c.env.DB.prepare("INSERT INTO shield_cfg (k, v) VALUES ('scan', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(b.scan === false ? 'off' : 'on').run();
    await hubPing(c.env, 'shield-cfg');
    cfgCache = null; return { ok: true, scan: b.scan !== false };
  });
  /** One-tap: approve (permanent ban) or reject a queued ban. Only Omar. */
  on('POST', '/api/v2/admin/shield/ban', async (c) => {
    await d.needAdmin(c); await ensure(c.env);
    const b = await readJson<{ id?: string; approve?: boolean }>(c.req);
    const row = await c.env.DB.prepare("SELECT fp_hash, ip_hash FROM shield_bans WHERE id=? AND status='pending'").bind(String(b.id ?? '')).first<{ fp_hash: string; ip_hash: string }>();
    if (!row) fail(404, 'nf', 'مش موجود أو اتحسم');
    const now = Math.floor(Date.now() / 1000);
    if (b.approve) {
      await reviewAbuse(c.env, row!.fp_hash, 'ban').catch(() => undefined);
      await c.env.DB.prepare('UPDATE abuse_flags SET level=4, banned_until=? WHERE fp_hash=?').bind(now + COOLDOWN_FOREVER, row!.fp_hash).run().catch(() => undefined);
    }
    await c.env.DB.prepare('UPDATE shield_bans SET status=?, decided_at=? WHERE id=?').bind(b.approve ? 'approved' : 'rejected', now, String(b.id)).run();
    await hubPing(c.env, 'ban');
    return { ok: true };
  });
}
