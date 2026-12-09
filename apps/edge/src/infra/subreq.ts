// Subrequest accounting for scheduled handlers (Workers FREE plan: 50 outbound fetch() per invocation).
// The cron invocations used to run a dozen jobs back to back and die with
// "Too many subrequests" part-way through — later jobs (autopilot, home-deals, recrawl) silently starved.
// Every fetch in the isolate is counted; `step()` skips a job when too little budget is left (logged, so the
// skip is visible) and logs what each job really spent so the next tuning is measured, not guessed.
export const LIMIT = 50;
let used = 0;
let installed = false;
const trail: string[] = [];

/** Idempotent: wraps globalThis.fetch once so every outbound request is counted. */
export function installSubreqCounter(): void {
  if (installed) return;
  installed = true;
  const orig = globalThis.fetch.bind(globalThis);
  globalThis.fetch = ((...a: Parameters<typeof fetch>) => { used += 1; return orig(...a); }) as typeof fetch;
}

/** Start of a scheduled invocation. */
export function resetSubreq(): void { used = 0; trail.length = 0; }
export const subreqUsed = (): number => used;
export const subreqLeft = (): number => Math.max(0, LIMIT - used);

/** Run `fn` only if at least `need` subrequests remain; log the cost either way. Never throws for skips. */
export async function step<T>(name: string, need: number, fn: () => Promise<T>): Promise<T | undefined> {
  if (subreqLeft() < need) { trail.push(`${name}:skip@${used}`); return undefined; }
  const before = used;
  try { return await fn(); } finally { trail.push(`${name}:${used - before}`); }
}

/** One JSON line per invocation: total fetches + per-job cost + skips. */
export function summary(tag: string): string {
  return JSON.stringify({ subreq: tag, used, limit: LIMIT, jobs: trail.join(' ') });
}
