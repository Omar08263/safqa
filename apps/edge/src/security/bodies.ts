// Write-body validation for EVERY API write (Wave 2, 2026-12-09) — valibot (vendored, MIT).
//
// Layer 1 (all 200+ POST/PUT/PATCH/DELETE routes): one structural schema. A JSON write body must be an object
// or array, nest at most 12 deep, hold at most 20k values, and never carry prototype-pollution keys
// (__proto__/constructor/prototype). Handlers keep their own field checks (str(), clamps) — this layer stops
// the shapes no handler was written for, before any handler runs.
// Layer 2 (the public, unauthenticated or high-value routes): per-route schemas. Loose objects (unknown keys
// pass, so old app builds keep working) with exact types and length caps on the fields the clients send.
//
// Scope: content-type *json, or text/plain whose body looks like JSON (sendBeacon). Multipart, binary
// uploads, webhooks (signature over the raw bytes) and bodies announced > 4 MB pass through untouched.
import * as v from '../vendor/valibot/index.mjs';

const MAX_DEPTH = 12;
const MAX_NODES = 20_000;
/** Authenticated bulk feeds (crawler batches, owner snapshot/sync, Hub/admin) legitimately send big bodies. */
const BULK =
  /^\/api\/(v5\/hunter\/batch$|v2\/(admin|hub|owner)\/|v2\/sync\/|v2\/agent-room\/)/;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Pure: structural problems of a parsed JSON value, or null. */
export function structureIssue(
  value: unknown,
  maxNodes = MAX_NODES,
  maxDepth = MAX_DEPTH,
): string | null {
  let nodes = 0;
  const walk = (x: unknown, depth: number): string | null => {
    if (++nodes > maxNodes) return 'too_many_values';
    if (depth > maxDepth) return 'too_deep';
    if (Array.isArray(x)) {
      for (const y of x) {
        const e = walk(y, depth + 1);
        if (e) return e;
      }
    } else if (x && typeof x === 'object') {
      for (const k of Object.keys(x)) {
        if (BAD_KEYS.has(k)) return 'forbidden_key';
        const e = walk((x as Record<string, unknown>)[k], depth + 1);
        if (e) return e;
      }
    }
    return null;
  };
  return walk(value, 0);
}

// Note: the structure walk runs on the RAW parsed value — valibot's record() output silently drops
// __proto__-style keys, so checking its output would hide exactly the keys we want to refuse.
const Structure = v.union(
  [v.record(v.string(), v.unknown()), v.array(v.unknown())],
  'body must be a JSON object or array',
);

const s = (max: number) => v.optional(v.pipe(v.string(), v.maxLength(max)));
const id = v.optional(
  v.pipe(
    v.union([v.string(), v.number()]),
    v.transform(String),
    v.string(),
    v.maxLength(120),
  ),
);
const Msg = v.looseObject({
  role: v.picklist(['user', 'assistant', 'system']),
  content: v.pipe(v.string(), v.maxLength(8000)),
});

/** Per-route schemas (path regex → loose object). First match wins. */
export const ROUTE_SCHEMAS: [RegExp, v.GenericSchema][] = [
  [/^\/api\/v2\/rum$/, v.looseObject({ m: v.pipe(v.array(v.looseObject({ n: v.pipe(v.string(), v.maxLength(8)), v: v.number(), r: s(20) })), v.maxLength(8)), p: s(80), app: v.optional(v.union([v.literal(1), v.boolean()])) })],
  [
    /^\/api\/auth\/(login|register)$/,
    v.looseObject({
      email: s(320),
      password: s(1024),
      name: s(200),
      username: s(120),
    }),
  ],
  [/^\/api\/auth\/(refresh|logout)$/, v.looseObject({ refreshToken: s(4096) })],
  [
    /^\/api\/auth\/password$/,
    v.looseObject({ current: s(1024), password: s(1024), next: s(1024) }),
  ],
  [
    /^\/api\/auth\/me$/,
    v.looseObject({ name: s(200), locale: s(10), bio: s(2000), city: s(200) }),
  ],
  [
    /^\/api\/v6\/access\/gatekeeper$/,
    v.looseObject({
      messages: v.optional(v.pipe(v.array(Msg), v.maxLength(60))),
      sid: s(200),
      fp: s(200),
      cf: s(4096),
    }),
  ],
  [
    /^\/api\/v6\/access\/appeal$/,
    v.looseObject({ message: s(4000), fp: s(200), cf: s(4096) }),
  ],
  [
    /^\/api\/v2\/turnstile\/verify$/,
    v.looseObject({ cf: s(4096), action: s(64) }),
  ],
  [
    /^\/api\/v5\/vote$/,
    v.looseObject({ id, v: v.optional(v.union([v.number(), v.string()])) }),
  ],
  [
    /^\/api\/v2\/community\/posts$/,
    v.looseObject({
      text: s(20_000),
      groupId: s(200),
      productId: s(200),
      kind: s(20),
      attachments: v.optional(v.pipe(v.array(v.unknown()), v.maxLength(20))),
    }),
  ],
  [
    /^\/api\/v2\/community\/posts\/[^/]+\/comments$/,
    v.looseObject({
      text: s(10_000),
      attachments: v.optional(v.pipe(v.array(v.unknown()), v.maxLength(20))),
    }),
  ],
  [
    /^\/api\/v2\/community\/react$/,
    v.looseObject({ type: s(20), id, emoji: s(32) }),
  ],
];

export type Screen =
  | { ok: true }
  | { ok: false; code: 'invalid_json' | 'invalid_body'; issue: string };

/** Pure: validate one write body (text) for a path. Empty bodies pass (handlers default them). */
export function screenText(
  path: string,
  text: string,
  looseText = false,
): Screen {
  const t = text.trim();
  if (!t) return { ok: true };
  if (looseText && t[0] !== '{' && t[0] !== '[') return { ok: true }; // text/plain that is not JSON: not ours
  let value: unknown;
  try {
    value = JSON.parse(t);
  } catch {
    return looseText
      ? { ok: true }
      : { ok: false, code: 'invalid_json', issue: 'body is not valid JSON' };
  }
  const shape = BULK.test(path)
    ? structureIssue(value, 2_000_000, 32)
    : structureIssue(value);
  if (shape) return { ok: false, code: 'invalid_body', issue: shape };
  const base = v.safeParse(Structure, value);
  if (!base.success)
    return {
      ok: false,
      code: 'invalid_body',
      issue: base.issues[0]?.message ?? 'bad body',
    };
  const route = ROUTE_SCHEMAS.find(([re]) => re.test(path));
  if (route && !Array.isArray(value)) {
    const r = v.safeParse(route[1], value);
    if (!r.success) {
      const i = r.issues[0];
      const where = i?.path?.map((p) => String(p.key)).join('.') || 'body';
      return {
        ok: false,
        code: 'invalid_body',
        issue: `${where}: ${i?.message ?? 'invalid'}`.slice(0, 160),
      };
    }
  }
  return { ok: true };
}

const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SKIP_PATH = /webhook|\/upload|\/files$|\/csp-report$/;

/**
 * Read + validate the body of a write request. Returns the request to hand to the route (a re-built copy
 * with the same bytes when the body was read), or a failure for a 400. Never throws.
 */
export async function screenRequest(
  req: Request,
  path: string,
): Promise<{ req: Request; fail?: Exclude<Screen, { ok: true }> }> {
  if (!WRITE.has(req.method) || !req.body || SKIP_PATH.test(path))
    return { req };
  const ct = (req.headers.get('content-type') ?? '').toLowerCase();
  const isJson = ct.includes('json');
  const isText = ct.startsWith('text/plain') || ct === '';
  if (!isJson && !isText) return { req };
  if (Number(req.headers.get('content-length') ?? 0) > 4_000_000)
    return { req };
  let text: string;
  try {
    text = await req.clone().text();
  } catch {
    return { req };
  }
  const r = screenText(path, text, !isJson);
  return r.ok ? { req } : { req, fail: r };
}
