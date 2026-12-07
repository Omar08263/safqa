// Safqa Nexus OS — Agent2Agent (A2A) Protocol Gateway (Linux Foundation / Google A2A spec).
//   GET  /.well-known/agent.json       — public Agent Card for discovery by external A2A agents
//   GET  /.well-known/agent-card.json  — alias per A2A v0.2+
//   POST /a2a                          — JSON-RPC 2.0 endpoint (agent/card, tasks/send)
// External agents authenticate with an owner-issued Safqa MCP Bearer token so every role scope,
// rate limit, approval proposal gate, audit log entry, and global kill switch is enforced identically.
import { type Env, nowIso } from '../util';
import { AGENTS } from './agents';
import { orgCall } from './api';
import { baseUrlOk } from './providers';

const DEFAULT_ORIGIN = 'https://safqa-api.safqaeg.workers.dev';

export interface ExternalAgentCfg {
  id: string;
  kind: 'a2a' | 'mcp' | 'webhook';
  name: string;
  url: string;
  description: string;
  skills: string[];
  token?: string | null;
  enabled: boolean;
  addedAt: string;
  lastChecked?: { at: string; ok: boolean; note: string };
}

export function maskExternalAgent(a: ExternalAgentCfg) {
  const { token, ...rest } = a;
  return { ...rest, hasToken: Boolean(token) };
}

export function agentCard(origin = DEFAULT_ORIGIN) {
  const base = origin.replace(/\/+$/, '');
  return {
    name: 'Safqa Nexus OS',
    description: 'Autonomous Egyptian e-commerce price intelligence & multi-agent organization (Safqa Hub).',
    url: `${base}/a2a`,
    provider: { organization: 'Safqa', url: 'https://safqaeg.pages.dev' },
    version: '2.0.0',
    documentationUrl: 'https://github.com/Omar08263/safqa/blob/main/docs/safqa-nexus-blueprint.md',
    capabilities: { streaming: false, pushNotifications: false, stateTransitionHistory: false },
    authentication: { schemes: ['Bearer'] },
    defaultInputModes: ['text', 'application/json'],
    defaultOutputModes: ['application/json', 'text'],
    extensions: {
      mcp: { url: `${base}/mcp`, transport: 'streamable-http' },
      hub: { url: 'https://safqa-admin.pages.dev/#/hub' },
      agentCount: AGENTS.length,
    },
    skills: [
      { id: 'deals.hot', name: 'Hot Verified Deals', description: 'Return verified Egyptian store deals with real 30-day reference discounts.' },
      { id: 'deals.search', name: 'Catalog Search', description: 'Search live Egyptian electronics & retail catalog prices.' },
      { id: 'deals.verify', name: 'Verify Discount', description: 'Check whether a product discount is genuine or inflated.' },
      { id: 'stats.overview', name: 'Platform Overview', description: 'Read live Safqa catalog and system health overview.' },
      { id: 'board.task', name: 'Submit Task', description: 'Delegate a task onto the Safqa org board (requires auto scope).' },
      { id: 'team.chat', name: 'Agents Room', description: 'Read or post to the Safqa Agents Room (writes require control scope).' },
    ],
  };
}

export async function discoverExternalAgent(
  env: Env,
  rawUrl: string,
): Promise<{ ok: true; name: string; description: string; url: string; skills: string[] } | { ok: false; note: string }> {
  const chk = baseUrlOk(env, rawUrl);
  if (!chk.ok) return { ok: false, note: chk.why };
  const target = chk.url.endsWith('.json') ? chk.url : `${new URL(chk.url).origin}/.well-known/agent.json`;
  const targetChk = baseUrlOk(env, target);
  if (!targetChk.ok) return { ok: false, note: targetChk.why };
  try {
    const res = await fetch(targetChk.url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
    if (!res.ok) return { ok: false, note: `HTTP ${res.status}` };
    const card = (await res.json()) as Record<string, any>;
    const name = String(card.name ?? '').trim().slice(0, 60);
    if (!name) return { ok: false, note: 'ملف agent.json مفيهوش اسم الوكيل' };
    const description = String(card.description ?? '').trim().slice(0, 240);
    const endpoint = typeof card.url === 'string' && baseUrlOk(env, card.url).ok ? card.url.trim() : chk.url;
    const skills = Array.isArray(card.skills)
      ? card.skills.map((s: any) => String(s?.id ?? s?.name ?? '').trim().slice(0, 60)).filter(Boolean).slice(0, 12)
      : [];
    return { ok: true, name, description, url: endpoint, skills };
  } catch {
    return { ok: false, note: 'تعذّر قراءة Agent Card من الرابط' };
  }
}

type A2aRpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, any> };
const rpcOk = (id: A2aRpc['id'], result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result });
const rpcErr = (id: A2aRpc['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

const ALLOWED_SKILLS = new Set(['deals.hot', 'deals.search', 'deals.verify', 'stats.overview', 'board.task', 'team.chat', 'board.read', 'agents.status']);

export async function handleA2a(req: Request, env: Env): Promise<Response> {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization,content-type',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
  };
  const out = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...cors } });

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const origin = new URL(req.url).origin || DEFAULT_ORIGIN;
  if (req.method === 'GET') return out(agentCard(origin));

  let rpc: A2aRpc;
  try {
    rpc = (await req.json()) as A2aRpc;
  } catch {
    return out(rpcErr(null, -32700, 'parse error'), 400);
  }

  if (rpc.method === 'agent/card') return out(rpcOk(rpc.id, agentCard(origin)));
  if (rpc.method !== 'tasks/send') return out(rpcErr(rpc.id, -32601, `method not found: ${String(rpc.method ?? '')}`), 400);

  const tok = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!/^sfq_mcp_[A-Za-z0-9_-]{20,80}$/.test(tok)) {
    return out(rpcErr(rpc.id, -32001, 'unauthorized: Bearer sfq_mcp_... token required'), 401);
  }
  const auth = await orgCall(env, '/mcp-auth', { token: tok }).catch(() => null);
  if (!auth?.client) return out(rpcErr(rpc.id, -32001, 'invalid or revoked token'), 401);

  const client = auth.client as { id: string; name: string };
  const params = rpc.params ?? {};
  const taskId = String(params.id ?? `a2a_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`).slice(0, 64);
  const rawSkill = String(params.skill ?? params.metadata?.skill ?? 'stats.overview').trim();
  if (!ALLOWED_SKILLS.has(rawSkill)) {
    return out(rpcErr(rpc.id, -32602, `unsupported skill: ${rawSkill}`), 400);
  }
  const args = typeof params.args === 'object' && params.args && !Array.isArray(params.args)
    ? (params.args as Record<string, unknown>)
    : typeof params.message?.parts?.[0]?.text === 'string'
      ? { q: params.message.parts[0].text.slice(0, 200), text: params.message.parts[0].text.slice(0, 500) }
      : {};

  const r = await orgCall(env, '/mcp-call', { client: client.id, tool: rawSkill, args }).catch((): Record<string, any> => ({
    ok: false,
    note: 'تعذّر تنفيذ المهمة',
  }));
  return out(
    rpcOk(rpc.id, {
      id: taskId,
      status: { state: r.ok ? 'completed' : 'failed', timestamp: nowIso() },
      artifacts: [
        {
          name: rawSkill,
          parts: [{ type: 'data', data: { ok: Boolean(r.ok), note: String(r.note ?? ''), data: r.data ?? null } }],
        },
      ],
    }),
  );
}
