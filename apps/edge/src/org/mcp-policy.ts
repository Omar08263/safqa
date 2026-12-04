import { agentById } from './agents';
import type { Cfg, McpClient } from './engine';
import { mcpRoleById } from './mcp-roles';
import { TOOLS, toolById } from './tools';

export const MCP_CONTROL_TOOLS = ['agents.run', 'agents.configure'] as const;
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
  const role = mcpRoleById(client.agentId);
  if ((!agent || agent.every === 0) && !role) return [];
  const roleId = agent?.id ?? role?.id;
  const roleTools = agent?.tools ?? role?.tools;
  if (!roleId || !roleTools) return [];
  const roleAllowsTaskAssignment =
    role?.tools.some((toolId) => toolId === 'board.task') ?? false;
  const roleEnabled = cfg.agents[roleId]?.enabled !== false;
  const ids = [...roleTools];
  if (agent?.id === 'mudir') {
    ids.push(...MANAGER_READ_TOOLS);
    if (client.scopes.includes('control')) ids.push(...MCP_CONTROL_TOOLS);
  }
  return [...new Set(ids)].filter((id) => {
    const tool = toolById(id);
    // Keep task assignment hidden unless the independent role explicitly grants it.
    if (id === 'board.task' && !roleAllowsTaskAssignment) return false;
    // Disabling a role in Hub also removes its MCP execution powers; safe read tools remain available.
    if (!roleEnabled && tool?.tier !== 'read') return false;
    return Boolean(
      tool && isTier(tool.tier) && cfg.agents[roleId]?.perms?.[id] !== false,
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
