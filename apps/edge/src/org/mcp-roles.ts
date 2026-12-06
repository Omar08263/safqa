/**
 * Exact tool list shown on the owner's «نائب بلاك ميوز» card, mapped to tool IDs.
 * Keep explicit: future tools must not silently expand this independent role.
 */
const BLACK_CUE_DEPUTY_TOOLS = [
  // Read-only capabilities.
  'deals.hot',
  'deals.search',
  'deals.verify',
  'deals.suspicious',
  'stats.overview',
  'store.fetch',
  'board.read',
  'agents.status',
  'faq.gaps',
  'community.recent',
  'events.recent',
  'proposals.list',
  'stores.list',
  // Direct execution capabilities.
  'board.task',
  'agents.run',
  'agents.configure',
  'team.chat',
  // Agents' Hall upgrade (Omar's order 2026-12-06): deliberate expansion — DM threads + team rooms.
  'team.dm',
  'team.room',
  'deal.feature',
  'notify.optin',
  'banner.image',
  'content.draft',
  'github.pr',
  // Owner-approval capabilities. Calls can only create proposals.
  'site.banner',
  'site.announce',
  'site.flag',
  'user.ban',
  'telegram.post',
  'github.merge',
  'money.action',
  'user.delete',
  'security.change',
] as const;

export const MCP_DEPUTY_CUE_ID = 'black_cue_deputy';

export const MCP_ROLE_PROFILES = [
  {
    id: MCP_DEPUTY_CUE_ID,
    ar: 'نائب بلاك كيو',
    emoji: '⭐',
    title: 'نائب المالك — كل الصلاحيات ما عدا القرارات المصيرية',
    // The pictured Muse role has both extra scopes enabled by default.
    defaultAuto: true,
    control: true,
    tools: BLACK_CUE_DEPUTY_TOOLS,
  },
] as const;

export const mcpRoleById = (id: string) =>
  MCP_ROLE_PROFILES.find((role) => role.id === id);
