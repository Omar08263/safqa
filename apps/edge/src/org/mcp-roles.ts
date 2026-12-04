import { TOOLS } from './tools';

/**
 * MCP-only role profiles are deliberately separate from AGENTS: selecting a role
 * grants a client permissions, but never adds a scheduled/autonomous org agent.
 * The source tree does not contain the Muse deputy's permission matrix; this
 * profile follows the supplied Hub description: all non-approval capabilities.
 */
export const MCP_DEPUTY_CUE_ID = 'black_cue_deputy';

export const MCP_ROLE_PROFILES = [
  {
    id: MCP_DEPUTY_CUE_ID,
    ar: 'نائب بلاك كيو',
    emoji: '⭐',
    title: 'نائب المالك — كل الصلاحيات ما عدا القرارات المصيرية',
    // Default form state for a future client. The owner can still turn either
    // scope off before creating that client; no client/token is created here.
    defaultAuto: true,
    control: true,
    tools: TOOLS.filter((tool) => tool.tier !== 'approval').map(
      (tool) => tool.id,
    ),
  },
] as const;

export const mcpRoleById = (id: string) =>
  MCP_ROLE_PROFILES.find((role) => role.id === id);
