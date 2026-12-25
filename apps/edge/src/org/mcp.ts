// Safqa as a remote MCP server (Streamable HTTP transport, JSON responses, stateless) on the edge Worker:
//   POST /mcp   Authorization: Bearer sfq_mcp_…   (owner-issued token, bound to a role, stored only as a SHA-256 hash in the OrgDO)
// Every client sees only the bound role's permitted tools. Read is the default; role auto/approval tools need «auto»;
// manager controls need the separate «control» scope. Approval tools ALWAYS only create a Hub proposal.
// Every call is logged to org_actions as agent «mcp:<client>», counted against the org's D1 read share, rate-limited per client.
import { type Env } from '../util';
import { orgCall } from './api';
import { mcpCanListTool } from './mcp-policy';
import { TOOLS } from './tools';

const PROTOCOL = '2025-06-18';
type Rpc = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Record<string, any> };
const ok = (id: Rpc['id'], result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result });
const err = (id: Rpc['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/** Loose JSON Schema from the example args string (all optional: the server re-validates every input). */
function schemaFor(args: string) {
  let ex: Record<string, unknown> = {};
  try { ex = JSON.parse(args); } catch { /* free-form */ }
  const properties = Object.fromEntries(Object.entries(ex).map(([k, v]) => [k, Array.isArray(v) ? { type: 'array', items: { type: typeof v[0] === 'number' ? 'number' : 'string' } } : { type: typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : 'string' }]));
  return { type: 'object', properties, additionalProperties: true };
}
export function mcpToolList(scopes: string[], allowedIds?: string[], agentId?: string) {
  const permitted = allowedIds ?? TOOLS.filter((t) => t.tier === 'read').map((t) => t.id);
  return TOOLS.filter((t) => mcpCanListTool(t.id, scopes, permitted, agentId)).map((t) => ({
    name: t.id.replace('.', '_'),
    title: t.ar,
    description: `${t.desc}${t.id === 'team.chat' || t.id === 'team.dm' || t.id === 'team.room' ? ' [read/list are available with read scope; writes require agent-control scope]' : t.tier === 'approval' ? ' [creates a proposal only; the owner approves in Safqa Hub]' : t.tier === 'auto' ? ' [writes; daily-capped; reversible]' : ' [read-only]'}`,
    inputSchema: schemaFor(t.args),
    annotations: { readOnlyHint: t.tier === 'read', destructiveHint: false, idempotentHint: t.tier === 'read', openWorldHint: t.id === 'store.fetch' },
  }));
}

export async function handleMcp(req: Request, env: Env): Promise<Response> {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type,mcp-protocol-version,mcp-session-id', 'access-control-allow-methods': 'POST,OPTIONS' };
  const out = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...cors } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method === 'GET') return out({ name: 'safqa', transport: 'streamable-http', docs: 'https://github.com/Omar08263/safqa/blob/main/docs/mcp.md' }, 405);
  const tok = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!/^sfq_mcp_[A-Za-z0-9_-]{20,80}$/.test(tok)) return new Response(JSON.stringify(err(null, -32001, 'unauthorized: Safqa MCP token required (Hub → فريق الذكاء الاصطناعي → عملاء MCP)')), { status: 401, headers: { 'content-type': 'application/json', 'www-authenticate': 'Bearer realm="safqa-mcp"', ...cors } });
  const auth = await orgCall(env, '/mcp-auth', { token: tok }).catch(() => null);
  if (!auth?.client) return out(err(null, -32001, 'invalid or revoked token'), 401);
  const client = auth.client as { id: string; name: string; scopes: string[]; agentId?: string; tools?: string[] };
  let body: Rpc | Rpc[];
  try { body = (await req.json()) as Rpc | Rpc[]; } catch { return out(err(null, -32700, 'parse error'), 400); }
  const one = async (m: Rpc) => {
    switch (m.method) {
      case 'initialize': return ok(m.id, { protocolVersion: PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'safqa', title: 'Safqa — صفقة', version: '1.0.0' }, instructions: 'Safqa (Egyptian electronics price comparison). Prices are real; never invent numbers. Approval tools only create proposals for the owner. Respect the daily caps.' });
      case 'ping': return ok(m.id, {});
      case 'tools/list': return ok(m.id, { tools: mcpToolList(client.scopes, client.tools, client.agentId) });
      case 'tools/call': {
        const name = String(m.params?.name ?? '').replace('_', '.');
        const r = await orgCall(env, '/mcp-call', { client: client.id, tool: name, args: m.params?.arguments ?? {} }).catch((e): Record<string, any> => { console.log('mcp tool error', name, String((e as Error).message ?? e).slice(0, 160)); return { ok: false, note: 'تعذّر تنفيذ الأداة' }; });
        return ok(m.id, { content: [{ type: 'text', text: JSON.stringify({ ok: r.ok, note: r.note, data: r.data ?? null }).slice(0, 60_000) }], isError: !r.ok });
      }
      default: return m.method?.startsWith('notifications/') ? null : err(m.id, -32601, `method not found: ${m.method}`);
    }
  };
  if (Array.isArray(body)) { const res = (await Promise.all(body.slice(0, 10).map(one))).filter(Boolean); return res.length ? out(res) : new Response(null, { status: 202, headers: cors }); }
  const res = await one(body);
  return res ? out(res) : new Response(null, { status: 202, headers: cors });
}
