// In-memory D1 stand-in for the entry-games vitest suite. Supports exactly the
// SQL shapes the games/abuse/demon code issues (regex-dispatched on the
// normalized statement). Not a general SQL engine — unknown statements throw.
export type Row = Record<string, unknown>;

const norm = (sql: string) => sql.replace(/\s+/g, ' ').trim();

export class FakeDb {
  rate = new Map<string, { count: number; reset: number }>();
  gameChallenges = new Map<string, Row>();
  abuseFlags = new Map<string, Row>(); // by fp_hash
  abuseEvents: Row[] = [];
  appeals: Row[] = [];
  accessCodes: Row[] = [];
  // Guard v2: union identities + links + points ledger.
  identities = new Map<string, Row>();
  links: Row[] = [];
  ledger: Row[] = [];
  lastChanges = 1;
  // products p JOIN offers o rows (the price challenge reads them raw).
  products: { id: string; title: string; title_ar: string | null; image: string | null; store: string; price: number }[] = [];

  prepare(sql: string) {
    const s = norm(sql);
    const self = this;
    const stmt = (args: unknown[]) => ({
      first: async <T>(): Promise<T | null> => self.first<T>(s, args),
      all: async <T>(): Promise<{ results: T[] }> => ({ results: self.all<T>(s, args) }),
      run: async (): Promise<{ success: boolean; meta?: { changes: number } }> => { self.run(s, args); return { success: true, meta: { changes: self.lastChanges } }; },
    });
    // D1 statements are usable with or without .bind() (some queries have no params).
    return { bind: (...args: unknown[]) => stmt(args), ...stmt([]) };
  }

  private first<T>(s: string, a: unknown[]): T | null {
    // bump: INSERT INTO rate ... ON CONFLICT ... RETURNING count
    if (s.startsWith('INSERT INTO rate')) {
      const [key, reset2, now3] = a as [string, number, number];
      const ex = this.rate.get(key);
      if (!ex || ex.reset <= now3) this.rate.set(key, { count: 1, reset: reset2 });
      else this.rate.set(key, { count: ex.count + 1, reset: ex.reset });
      return { count: this.rate.get(key)!.count } as T;
    }
    if (s.startsWith('SELECT count FROM rate')) {
      const [key, now] = a as [string, number];
      const r = this.rate.get(key);
      return (r && r.reset > now ? { count: r.count } : null) as T | null;
    }
    if (s.startsWith('SELECT count, reset FROM rate')) {
      const [key] = a as [string];
      const r = this.rate.get(key);
      return (r ? { count: r.count, reset: r.reset } : null) as T | null;
    }
    if (s.startsWith('SELECT payload FROM game_challenges')) {
      const row = this.gameChallenges.get(String(a[0]));
      return (row ? { payload: row.payload } : null) as T | null;
    }
    if (s.startsWith('SELECT payload, expires_at, created_at FROM game_challenges')) {
      const row = this.gameChallenges.get(String(a[0]));
      if (!row || row.game !== a[1]) return null;
      return { payload: row.payload, expires_at: row.expires_at, created_at: row.created_at } as T;
    }
    if (s.startsWith('SELECT * FROM abuse_flags WHERE fp_hash=?')) {
      return (this.abuseFlags.get(String(a[0])) ?? null) as T | null;
    }
    if (s.startsWith('SELECT * FROM abuse_flags WHERE ip_hash=?')) {
      const rows = [...this.abuseFlags.values()].filter((r) => r.ip_hash === a[0]);
      rows.sort((x, y) => Number(y.level) - Number(x.level));
      return (rows[0] ?? null) as T | null;
    }
    if (s.startsWith('SELECT COUNT(*) AS n FROM abuse_flags WHERE ip_hash=?')) {
      const [ip, since] = a as [string, number];
      const n = [...this.abuseFlags.values()].filter(
        (r) => r.ip_hash === ip && Number(r.last_seen) >= since && Number(r.violations) > 0,
      ).length;
      return { n } as T;
    }
    if (s.startsWith('SELECT * FROM guard_identities WHERE id=?')) {
      return (this.identities.get(String(a[0])) ?? null) as T | null;
    }
    if (s.startsWith('SELECT id, expires_at, max_uses, uses, revoked FROM access_codes WHERE code_hash=?')) {
      const row = this.accessCodes.find((r) => r.code_hash === a[0]);
      return (row ? { id: row.id, expires_at: row.expires_at, max_uses: row.max_uses, uses: row.uses, revoked: row.revoked } : null) as T | null;
    }
    throw new Error(`FakeDb.first: unsupported SQL: ${s.slice(0, 80)}`);
  }

  /** How many batched `id IN (…)` identity reads ran (perf regression guard). */
  inQueries = 0;

  private all<T>(s: string, a: unknown[]): T[] {
    if (s.startsWith('SELECT p.id, p.title')) {
      return this.products as unknown as T[];
    }
    if (s.includes('FROM catalog')) {
      const grouped = new Map<string, { id: string; title: string; title_ar: string | null; image: string | null; store: string; price: number; offers: { s: string; p: number; k: number }[] }>();
      for (const p of this.products) {
        let g = grouped.get(p.id);
        if (!g) {
          g = { id: p.id, title: p.title, title_ar: p.title_ar, image: p.image, store: p.store, price: p.price, offers: [] };
          grouped.set(p.id, g);
        }
        if (p.price < g.price) { g.price = p.price; g.store = p.store; }
        g.offers.push({ s: p.store, p: p.price, k: 1 });
      }
      return [...grouped.values()].map((g) => ({ ...g, offers: JSON.stringify(g.offers) })) as unknown as T[];
    }
    if (s.startsWith('SELECT kind, COUNT(DISTINCT fp_hash)')) {
      const weekAgo = Number(a[0]);
      const map = new Map<string, Set<string>>();
      for (const e of this.abuseEvents) {
        if (Number(e.created_at) > weekAgo) {
          const set = map.get(String(e.kind)) ?? new Set<string>();
          set.add(String(e.fp_hash));
          map.set(String(e.kind), set);
        }
      }
      return [...map.entries()].map(([kind, set]) => ({ kind, n: set.size })) as T[];
    }
    if (s.startsWith('SELECT * FROM abuse_flags ORDER BY')) {
      return [...this.abuseFlags.values()].sort((x, y) => Number(y.last_seen) - Number(x.last_seen)) as T[];
    }
    if (s.startsWith("SELECT id, fp_hash, kind, detail, created_at FROM abuse_events WHERE kind != 'demon'")) {
      return this.abuseEvents.filter((e) => e.kind !== 'demon').sort((x, y) => Number(y.created_at) - Number(x.created_at)) as T[];
    }
    if (s.startsWith('SELECT id, fp_hash, message, status, created_at FROM appeals')) {
      return [...this.appeals].sort((x, y) => Number(y.created_at) - Number(x.created_at)) as T[];
    }
    if (s.startsWith("SELECT id, fp_hash, detail, created_at FROM abuse_events WHERE kind = 'demon'")) {
      return this.abuseEvents.filter((e) => e.kind === 'demon').sort((x, y) => Number(y.created_at) - Number(x.created_at)) as T[];
    }
    if (s.startsWith('SELECT key, count FROM rate')) return [] as T[];
    if (s.startsWith('SELECT ip_hash FROM identity_links WHERE fp_hash=?')) {
      return this.links.filter((l) => l.fp_hash === a[0]).map((l) => ({ ip_hash: l.ip_hash })) as T[];
    }
    if (s.startsWith('SELECT fp_hash FROM identity_links WHERE ip_hash=?')) {
      return this.links.filter((l) => l.ip_hash === a[0]).map((l) => ({ fp_hash: l.fp_hash })) as T[];
    }
    if (s.startsWith('SELECT * FROM guard_identities WHERE id IN (')) {
      this.inQueries += 1;
      return a.map((id) => this.identities.get(String(id))).filter(Boolean) as T[];
    }
    if (s.startsWith('SELECT * FROM guard_identities ORDER BY')) {
      return [...this.identities.values()].sort((x, y) => Number(y.updated_at) - Number(x.updated_at)) as T[];
    }
    if (s.startsWith('SELECT id, fp_hash, ip_hash, delta, reason, balance_after, created_at FROM points_ledger')) {
      return [...this.ledger].sort((x, y) => Number(y.created_at) - Number(x.created_at)) as T[];
    }
    throw new Error(`FakeDb.all: unsupported SQL: ${s.slice(0, 80)}`);
  }

  private run(s: string, a: unknown[]): void {
    this.lastChanges = 1;
    if (s.startsWith('INSERT OR REPLACE INTO rate')) {
      // strictRateLimit binds (key, reset) — count is the literal 1 in the SQL.
      const [key, reset] = a as [string, number];
      this.rate.set(key, { count: 1, reset });
      return;
    }
    if (s.startsWith('UPDATE rate SET count=count+1')) {
      const r = this.rate.get(String(a[0]));
      if (r) r.count += 1;
      return;
    }
    if (s.startsWith('UPDATE access_codes SET uses=uses+1')) {
      const [last_used_at, id, now] = a as [number, string, number];
      const row = this.accessCodes.find((r) => r.id === id);
      if (row && row.revoked === 0 && Number(row.expires_at) > now && (row.max_uses == null || Number(row.uses) < Number(row.max_uses))) {
        row.uses = Number(row.uses) + 1;
        row.last_used_at = last_used_at;
        this.lastChanges = 1;
      } else {
        this.lastChanges = 0;
      }
      return;
    }
    if (s.startsWith('INSERT INTO access_codes')) {
      const [id, code_hash, prefix, label, src, expires_at, max_uses, uses, created_at, created_by] = a as [string, string, string, string, string, number, number | null, number, number, string];
      this.accessCodes.push({ id, code_hash, prefix, label, src, expires_at, max_uses, uses, revoked: 0, created_at, created_by });
      return;
    }
    if (s.startsWith('INSERT OR REPLACE INTO game_challenges') || s.startsWith('INSERT INTO game_challenges')) {
      const [id, fp_hash, game, payload, expires_at, created_at] = a as [string, string, string, string, number, number];
      this.gameChallenges.set(id, { id, fp_hash, game, payload, expires_at, created_at });
      return;
    }
    if (s.startsWith('INSERT INTO appeals')) {
      const [id, fp_hash, message, status, created_at] = a as [string, string, string, string, number];
      this.appeals.push({ id, fp_hash, message, status, created_at });
      return;
    }
    if (s.startsWith('INSERT INTO abuse_events')) {
      const [id, fp_hash, ip_hash, kind, detail, created_at] = a as [string, string, string, string, string, number];
      this.abuseEvents.push({ id, fp_hash, ip_hash, kind, detail, created_at });
      return;
    }
    if (s.startsWith('INSERT INTO abuse_flags')) {
      const [fp_hash, ip_hash, level, violations, seq_no, reason, banned_until, first_seen, last_seen, appeal_status, fake_win] = a as [string, string, number, number, number, string, number, number, number, string, number];
      this.abuseFlags.set(fp_hash, { fp_hash, ip_hash, level, violations, seq_no, reason, banned_until, first_seen, last_seen, appeal_status, fake_win });
      return;
    }
    if (s.startsWith('DELETE FROM abuse_flags')) {
      this.abuseFlags.delete(String(a[0]));
      return;
    }
    if (s.startsWith("UPDATE appeals SET status='approved'")) {
      const [reviewed_at, fp] = a as [number, string];
      for (const ap of this.appeals) if (ap.fp_hash === fp && ap.status === 'pending') { ap.status = 'approved'; ap.reviewed_at = reviewed_at; }
      return;
    }
    if (s.startsWith("UPDATE appeals SET status='rejected'")) {
      const [reviewed_at, fp] = a as [number, string];
      for (const ap of this.appeals) if (ap.fp_hash === fp && ap.status === 'pending') { ap.status = 'rejected'; ap.reviewed_at = reviewed_at; }
      return;
    }
    if (s.startsWith('UPDATE abuse_flags SET level=3')) {
      const [banned_until, fp] = a as [number, string];
      const f = this.abuseFlags.get(fp);
      if (f) { f.level = 3; f.banned_until = banned_until; }
      return;
    }
    if (s.startsWith('UPDATE abuse_flags SET level=0')) {
      const f = this.abuseFlags.get(String(a[0]));
      if (f) { f.level = 0; f.banned_until = 0; }
      return;
    }
    if (s.startsWith('UPDATE rate SET count')) return; // refundAttempt — best effort
    if (s.startsWith('INSERT INTO guard_identities')) {
      const [id, kind, points, points_updated_at, path, path_locked_at, path_expires_at, path_grace_until, path_used, msgs_day, msgs_count, banned_until, ban_level, violations, created_at, updated_at] = a as [string, string, number, number, string | null, number | null, number | null, number | null, number, string | null, number, number, number, number, number, number];
      this.identities.set(id, { id, kind, points, points_updated_at, path, path_locked_at, path_expires_at, path_grace_until, path_used, msgs_day, msgs_count, banned_until, ban_level, violations, created_at, updated_at });
      return;
    }
    if (s.startsWith('INSERT OR IGNORE INTO identity_links')) {
      const [fp_hash, ip_hash, first_seen, last_seen] = a as [string, string, number, number];
      if (!this.links.some((l) => l.fp_hash === fp_hash && l.ip_hash === ip_hash)) this.links.push({ fp_hash, ip_hash, first_seen, last_seen });
      return;
    }
    if (s.startsWith('UPDATE identity_links SET last_seen=?')) {
      const [last_seen, fp_hash, ip_hash] = a as [number, string, string];
      const l = this.links.find((x) => x.fp_hash === fp_hash && x.ip_hash === ip_hash);
      if (l) l.last_seen = last_seen;
      return;
    }
    if (s.startsWith('INSERT INTO points_ledger')) {
      const [id, fp_hash, ip_hash, delta, reason, balance_after, created_at] = a as [string, string, string, number, string, number, number];
      this.ledger.push({ id, fp_hash, ip_hash, delta, reason, balance_after, created_at });
      return;
    }
    throw new Error(`FakeDb.run: unsupported SQL: ${s.slice(0, 80)}`);
  }
}

/** Minimal Env for handler tests: fake D1 + a KV that answers nothing + test JWT secret. */
export function fakeEnv(db: FakeDb, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    DB: db,
    JWT_SECRET: 'test-secret-for-games-only',
    KV: { get: async () => null, put: async () => undefined, delete: async () => undefined },
    ...extra,
  };
}

/** Build a handler Ctx from a method + path + optional JSON body + headers. */
export function fakeCtx(env: any, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): { env: any; req: Request; url: URL; p: string[] } {
  const url = new URL(`https://edge.test${path}`);
  const init: RequestInit = { method, headers: { 'cf-connecting-ip': '203.0.113.7', ...headers } };
  if (body !== undefined) { init.body = JSON.stringify(body); init.headers = { ...init.headers, 'content-type': 'application/json' }; }
  return { env, req: new Request(url.toString(), init), url, p: [] };
}
