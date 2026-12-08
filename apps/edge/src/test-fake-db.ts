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
  // products p JOIN offers o rows (the price challenge reads them raw).
  products: { id: string; title: string; title_ar: string | null; image: string | null; store: string; price: number }[] = [];

  prepare(sql: string) {
    const s = norm(sql);
    const self = this;
    const stmt = (args: unknown[]) => ({
      first: async <T>(): Promise<T | null> => self.first<T>(s, args),
      all: async <T>(): Promise<{ results: T[] }> => ({ results: self.all<T>(s, args) }),
      run: async (): Promise<{ success: boolean }> => { self.run(s, args); return { success: true }; },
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
    throw new Error(`FakeDb.first: unsupported SQL: ${s.slice(0, 80)}`);
  }

  private all<T>(s: string, a: unknown[]): T[] {
    if (s.startsWith('SELECT p.id, p.title')) {
      return this.products as unknown as T[];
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
    throw new Error(`FakeDb.all: unsupported SQL: ${s.slice(0, 80)}`);
  }

  private run(s: string, a: unknown[]): void {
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
