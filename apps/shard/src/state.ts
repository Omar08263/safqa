// kstate-only state store for the shard worker (same table/semantics as apps/edge/src/infra/state.ts).
import type { Env } from './util';

export async function sget(env: Env, key: string): Promise<string | null> {
  try {
    const r = await env.DB.prepare('SELECT value, exp FROM kstate WHERE key=?').bind(key).first<{ value: string; exp: number | null }>();
    if (r && (!r.exp || r.exp > Date.now())) return r.value;
    return null;
  } catch { return null; }
}
export async function sput(env: Env, key: string, value: string, ttlSec?: number) {
  await env.DB.prepare('INSERT INTO kstate (key,value,exp) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, exp=excluded.exp')
    .bind(key, value, ttlSec ? Date.now() + ttlSec * 1000 : null).run();
}
export async function memo<T>(env: Env, key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
  const hit = await sget(env, `memo:${key}`).catch(() => null);
  if (hit) { try { return JSON.parse(hit) as T; } catch { /* recompute */ } }
  const v = await fn();
  await sput(env, `memo:${key}`, JSON.stringify(v), ttlSec).catch(() => undefined);
  return v;
}
