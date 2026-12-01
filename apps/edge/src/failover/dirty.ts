// Catalog rows changed in this isolate since the last flush. Writers call markDirty(id); the request/cron path
// flushes the ids to the replica Durable Object in one RPC, so the replica refreshes only changed rows
// (primary-key reads) instead of re-scanning the 18k-row catalog.
const set = new Set<string>();
export function markDirty(id: string | null | undefined) { if (id && set.size < 5000) set.add(id); }
export function takeDirty(): string[] { const a = [...set]; set.clear(); return a; }
export const dirtyCount = () => set.size;
