// ⚡ LiveDealsDO — one SQLite Durable Object (free plan) that holds the live-deal feed and fans new deals out to
// every open WebSocket with the hibernation API (idle sockets do not keep the object awake or billed;
// "ping"→"pong" is answered by the runtime itself via setWebSocketAutoResponse, so keep-alives never wake it).
// A KV copy ("live-deals") is written at most every 10 min as a cold fallback for GET when the DO is unreachable.
import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../util';
import type { LiveDeal } from './deals';

const KEEP = 150;
const KEEP_MS = 72 * 3_600_000;
const KV_EVERY_MS = 10 * 60_000;
export const LIVE_KV_KEY = 'live-deals';

export class LiveDealsDO extends DurableObject<Env> {
  private ready = false;
  private init() {
    if (this.ready) return;
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS deals (k TEXT PRIMARY KEY, seq INTEGER NOT NULL, at INTEGER NOT NULL, p REAL NOT NULL, j TEXT NOT NULL)');
    this.ctx.storage.sql.exec('CREATE INDEX IF NOT EXISTS deals_seq ON deals(seq)');
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)');
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, txt TEXT NOT NULL, k TEXT, test INTEGER NOT NULL DEFAULT 0)');
    try { this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); } catch { /* older runtime */ }
    this.ready = true;
  }
  private meta(k: string): number { const r = this.ctx.storage.sql.exec('SELECT v FROM meta WHERE k=?', k).toArray()[0]; return r ? Number(r.v) : 0; }
  private setMeta(k: string, v: number) { this.ctx.storage.sql.exec('INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, v); }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    this.init();
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    try { pair[1].send(JSON.stringify({ t: 'hello', seq: this.meta('seq') })); } catch { /* closed */ }
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  async webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    // Clients never push data; a resync request answers with what they missed.
    if (typeof msg !== 'string' || msg.length > 40) return;
    const m = /^since:(\d{1,9})$/.exec(msg);
    if (m) { const r = await this.list(Number(m[1])); try { ws.send(JSON.stringify({ t: 'sync', seq: r.seq, deals: r.deals })); } catch { /* closed */ } }
  }
  async webSocketClose(ws: WebSocket, code: number) { try { ws.close(code, 'bye'); } catch { /* already closed */ } }
  async webSocketError(ws: WebSocket) { try { ws.close(1011, 'error'); } catch { /* closed */ } }

  /** Insert/refresh deals; only genuinely new or cheaper ones get a new seq and are broadcast. */
  async publish(deals: LiveDeal[]): Promise<{ added: number; seq: number; sockets: number }> {
    this.init();
    let seq = this.meta('seq');
    const now = Date.now();
    const added: LiveDeal[] = [];
    for (const d of deals.slice(0, 60)) {
      if (!d?.key || !(d.p > 0)) continue;
      const cur = this.ctx.storage.sql.exec('SELECT p, at FROM deals WHERE k=?', d.key).toArray()[0];
      // Same product already live at this price or cheaper within 24 h → not news.
      if (cur && Number(cur.p) <= d.p * 1.005 && now - Number(cur.at) < 24 * 3_600_000) continue;
      seq++;
      const out: LiveDeal = { ...d, seq, publishedAt: new Date(now).toISOString() };
      this.ctx.storage.sql.exec('INSERT INTO deals (k,seq,at,p,j) VALUES (?,?,?,?,?) ON CONFLICT(k) DO UPDATE SET seq=excluded.seq, at=excluded.at, p=excluded.p, j=excluded.j', d.key, seq, now, d.p, JSON.stringify(out));
      added.push(out);
    }
    if (added.length) {
      this.setMeta('seq', seq);
      const day = Math.floor((now + 2 * 3_600_000) / 86_400_000); // Cairo day
      if (this.meta('day') !== day) { this.setMeta('day', day); this.setMeta('today', 0); }
      this.setMeta('today', this.meta('today') + added.length);
      this.setMeta('total', this.meta('total') + added.length);
      this.ctx.storage.sql.exec('DELETE FROM deals WHERE at < ?', now - KEEP_MS);
      this.ctx.storage.sql.exec('DELETE FROM deals WHERE k NOT IN (SELECT k FROM deals ORDER BY seq DESC LIMIT ?)', KEEP);
      const msg = JSON.stringify({ t: 'deals', seq, deals: added });
      for (const ws of this.ctx.getWebSockets()) try { ws.send(msg); } catch { /* closed */ }
      this.autoNotes(added, now);
      if (now - this.meta('kvAt') > KV_EVERY_MS) {
        this.setMeta('kvAt', now);
        const snap = await this.list(0);
        await this.env.KV.put(LIVE_KV_KEY, JSON.stringify({ seq: snap.seq, deals: snap.deals, at: new Date(now).toISOString() }), { expirationTtl: 3 * 86400 }).catch(() => undefined);
      }
    }
    return { added: added.length, seq, sockets: this.ctx.getWebSockets().length };
  }

  // ── auto notifications (templates only; real deals only; settings live in this DO — no KV writes) ──
  noteCfg(): { on: boolean; minPct: number; perHour: number } {
    this.init();
    return { on: this.meta('n_on') !== 2, minPct: this.meta('n_min') || 15, perHour: this.meta('n_ph') || 6 };
  }
  setNoteCfg(c: { on?: boolean; minPct?: number; perHour?: number }) {
    this.init();
    if (typeof c.on === 'boolean') this.setMeta('n_on', c.on ? 1 : 2);
    if (c.minPct != null) this.setMeta('n_min', Math.min(90, Math.max(5, Math.round(Number(c.minPct)) || 15)));
    if (c.perHour != null) this.setMeta('n_ph', Math.min(60, Math.max(1, Math.round(Number(c.perHour)) || 6)));
    return this.noteCfg();
  }
  notes(limit = 10): { at: number; txt: string; test: number }[] {
    this.init();
    return this.ctx.storage.sql.exec('SELECT at, txt, test FROM notes ORDER BY id DESC LIMIT ?', limit).toArray().map((r) => ({ at: Number(r.at), txt: String(r.txt), test: Number(r.test) }));
  }
  static noteText(d: Pick<LiveDeal, 't' | 'storeAr' | 'p' | 'pct' | 'proof'>): string {
    const name = String(d.t).replace(/\s+/g, ' ').slice(0, 48);
    const price = `${Math.round(d.p).toLocaleString('en-US')} ج`;
    if (d.proof === 'low') return `⚡ أقل سعر شفناه: ${name} بـ ${price} في ${d.storeAr}`;
    if (d.proof === 'drop') return `🔥 نزل ${Math.round(d.pct)}%: ${name} بقى ${price} في ${d.storeAr}`;
    return `💰 سعر أحسن من المعتاد: ${name} بـ ${price} في ${d.storeAr}`;
  }
  private autoNotes(added: LiveDeal[], now: number) {
    const c = this.noteCfg();
    if (!c.on) return;
    let sent = Number(this.ctx.storage.sql.exec('SELECT COUNT(*) AS n FROM notes WHERE test=0 AND at>?', now - 3_600_000).toArray()[0]?.n ?? 0);
    for (const d of added.sort((a, b) => b.pct - a.pct)) {
      if (sent >= c.perHour) break;
      if (!(d.pct >= c.minPct) || !(d.p > 0)) continue;
      const txt = LiveDealsDO.noteText(d);
      this.ctx.storage.sql.exec('INSERT INTO notes (at, txt, k, test) VALUES (?,?,?,0)', now, txt, d.key);
      const m = JSON.stringify({ t: 'note', txt, url: d.id ? `/p/${d.id}` : d.url, at: now });
      for (const ws of this.ctx.getWebSockets()) try { ws.send(m); } catch { /* closed */ }
      sent++;
    }
    this.ctx.storage.sql.exec('DELETE FROM notes WHERE id NOT IN (SELECT id FROM notes ORDER BY id DESC LIMIT 50)');
  }
  /** Owner test: recorded as a test, NOT broadcast — the Hub shows it in the owner's own open session. */
  testNote(): { txt: string; at: number } {
    this.init();
    const at = Date.now();
    const txt = '🧪 رسالة تجربة: ⚡ كده هتظهر لك إشعارات العروض اللايف';
    this.ctx.storage.sql.exec('INSERT INTO notes (at, txt, k, test) VALUES (?,?,?,1)', at, txt, 'test');
    return { txt, at };
  }

  async list(since: number, limit = 40): Promise<{ seq: number; deals: LiveDeal[]; sockets: number; stats: Record<string, number> }> {
    this.init();
    const rows = this.ctx.storage.sql.exec('SELECT j FROM deals WHERE seq > ? ORDER BY seq DESC LIMIT ?', Math.max(0, since), Math.min(limit, 60)).toArray();
    return {
      seq: this.meta('seq'), deals: rows.map((r) => JSON.parse(String(r.j)) as LiveDeal), sockets: this.ctx.getWebSockets().length,
      stats: { today: this.meta('day') === Math.floor((Date.now() + 2 * 3_600_000) / 86_400_000) ? this.meta('today') : 0, total: this.meta('total') },
    };
  }
}
