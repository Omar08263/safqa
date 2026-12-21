// Lightweight zero-dependency Sentry browser error reporter.
// Sends uncaught errors and unhandled promise rejections to Sentry without adding SDK bloat.
const DSN = String(import.meta.env.VITE_SENTRY_DSN ?? '').trim();
const MAX_EVENTS = 10;
let sent = 0;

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

function sendError(type: string, value: string, stack?: string): void {
  if (!DSN || sent >= MAX_EVENTS) return;
  const parsed = parseDsn(DSN);
  if (!parsed) return;
  sent += 1;
  try {
    const eventId = (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).replace(/-/g, '').slice(0, 32);
    const header = JSON.stringify({ event_id: eventId, dsn: DSN, sent_at: new Date().toISOString() });
    const itemHeader = JSON.stringify({ type: 'event' });
    const payload = JSON.stringify({
      event_id: eventId,
      timestamp: Date.now() / 1000,
      platform: 'javascript',
      level: 'error',
      environment: import.meta.env.MODE || 'production',
      request: { url: typeof location !== 'undefined' ? location.pathname : '' },
      exception: {
        values: [{ type, value: value.slice(0, 500), ...(stack ? { stacktrace: { frames: [{ filename: stack.slice(0, 400) }] } } : {}) }],
      },
    });
    const body = `${header}\n${itemHeader}\n${payload}`;
    const url = `${parsed.endpoint}?sentry_version=7&sentry_key=${encodeURIComponent(parsed.key)}`;
    void fetch(url, { method: 'POST', body, keepalive: true, credentials: 'omit', mode: 'cors' }).catch(() => undefined);
  } catch {
    // Telemetry must never break the app.
  }
}

export function installSentry(): void {
  if (!DSN || typeof window === 'undefined') return;
  window.addEventListener('error', (e) => {
    if (!e.message && !e.error) return;
    const err = e.error as Error | undefined;
    sendError(err?.name || 'Error', err?.message || e.message || 'Unknown error', err?.stack);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as Error | string | undefined;
    const msg = typeof r === 'string' ? r : r?.message || 'Unhandled promise rejection';
    const name = typeof r === 'object' && r?.name ? r.name : 'UnhandledRejection';
    sendError(name, msg, typeof r === 'object' ? r?.stack : undefined);
  });
}
