import { agentById } from './agents';
import type { Cfg, McpClient } from './engine';
import { TOOLS, toolById } from './tools';

export const MCP_CONTROL_TOOLS = ['agents.run', 'agents.configure'] as const;
/** Owner's deputy role (Omar's grant 2026-12-04): every tool, incl. task assignment; fateful decisions stay proposals via the approval tier. */
export const DEPUTY_ID = 'deputy';
/** Roles that may hold the agent-control scope (run/configure agents + send room messages). */
export const isControlRole = (id?: string) => id === 'mudir' || id === DEPUTY_ID;
const MANAGER_READ_TOOLS = ['agents.status', 'team.chat'] as const;
const isTier = (tier: string) =>
  tier === 'read' || tier === 'auto' || tier === 'approval';

/** Unbound legacy clients fail closed to read-only tools; new clients must be bound to a Safqa role. */
export function mcpAllowedToolIds(
  client: Pick<McpClient, 'agentId' | 'scopes'>,
  cfg: Cfg,
): string[] {
  if (!client.agentId)
    return TOOLS.filter((t) => t.tier === 'read').map((t) => t.id);
  const agent = agentById(client.agentId);
  // The deputy is MCP-only (every: 0 = never scheduled) yet bindable; every other unscheduled agent stays unbindable.
  if (!agent || (agent.every === 0 && agent.id !== DEPUTY_ID)) return [];
  const roleEnabled = cfg.agents[agent.id]?.enabled !== false;
  // Deputy = all current and future tools (policy-level guarantee, not a frozen list).
  const ids = agent.id === DEPUTY_ID ? TOOLS.map((t) => t.id) : [...agent.tools];
  if (isControlRole(agent.id)) {
    ids.push(...MANAGER_READ_TOOLS);
    if (client.scopes.includes('control')) ids.push(...MCP_CONTROL_TOOLS);
  }
  return [...new Set(ids)].filter((id) => {
    const tool = toolById(id);
    // Task assignment is a delegation primitive; only the owner's deputy role may hold it.
    if (id === 'board.task' && agent.id !== DEPUTY_ID) return false;
    // Disabling a role in Hub also removes its MCP execution powers; safe read tools remain available.
    if (!roleEnabled && tool?.tier !== 'read') return false;
    return Boolean(
      tool && isTier(tool.tier) && cfg.agents[agent.id]?.perms?.[id] !== false,
    );
  });
}

export function mcpCanListTool(
  toolId: string,
  scopes: string[],
  allowedIds: string[],
  _agentId?: string,
): boolean {
  if (!allowedIds.includes(toolId)) return false;
  const tool = toolById(toolId);
  if (!tool || !isTier(tool.tier)) return false;
  if ((MCP_CONTROL_TOOLS as readonly string[]).includes(toolId))
    return scopes.includes('control');
  if (toolId === 'team.chat') return true; // read is available with read scope; send is checked at call time
  return tool.tier === 'read' || scopes.includes('auto');
}

/** Server-side enforcement; listing a tool is never treated as authorization to call it. */
export function mcpCanCall(
  toolId: string,
  args: Record<string, unknown>,
  scopes: string[],
  allowedIds: string[],
  _agentId?: string,
): boolean {
  if (!allowedIds.includes(toolId)) return false;
  const tool = toolById(toolId);
  if (!tool || !isTier(tool.tier)) return false;
  if ((MCP_CONTROL_TOOLS as readonly string[]).includes(toolId))
    return scopes.includes('control');
  if (toolId === 'team.chat')
    return args.action === 'read' || scopes.includes('control');
  return tool.tier === 'read' || scopes.includes('auto');
}
