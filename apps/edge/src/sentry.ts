// Lightweight zero-dependency Sentry reporter for Cloudflare Workers.
// Set the DSN via: wrangler secret put SENTRY_DSN (silent no-op when unset).
function parseDsn(dsn: string): { endpoint: string; key: string } | null {
  try {
    const u = new URL(dsn);
    const key = u.username;
    const projectId = u.pathname.replace(/^\/+/, '');
    if (!key || !projectId || u.protocol !== 'https:') return null;
    return { endpoint: `${u.origin}/api/${projectId}/envelope/`, key };
  } catch {
    return null;
  }
}

export async function reportEdgeError(
  dsn: string | undefined,
  err: unknown,
  ctx: { path?: string; method?: string } = {},
): Promise<void> {
  if (!dsn) return;
  const parsed = parseDsn(dsn);
  if (!parsed) return;
  try {
    const e = err instanceof Error ? err : new Error(String(err));
    const eventId = (crypto.randomUUID?.() ?? `${Date.now()}`).replace(/-/g, '').slice(0, 32);
    const header = JSON.stringify({ event_id: eventId, dsn, sent_at: new Date().toISOString() });
    const itemHeader = JSON.stringify({ type: 'event' });
    const payload = JSON.stringify({
      event_id: eventId,
      timestamp: Date.now() / 1000,
      platform: 'javascript',
      level: 'error',
      environment: 'production',
      request: { url: ctx.path ?? '', method: ctx.method ?? '' },
      exception: {
        values: [{ type: e.name || 'Error', value: (e.message || 'Unknown error').slice(0, 500) }],
      },
    });
    const url = `${parsed.endpoint}?sentry_version=7&sentry_key=${encodeURIComponent(parsed.key)}`;
    await fetch(url, {
      method: 'POST',
      body: `${header}\n${itemHeader}\n${payload}`,
      signal: AbortSignal.timeout?.(3000),
    }).catch(() => undefined);
  } catch {
    // Telemetry must never break the API response.
  }
}
