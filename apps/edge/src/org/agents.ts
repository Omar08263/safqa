// The AI organisation's org chart. Ideas borrowed (not code) from open-source Paperclip (org chart, single manager per
// agent, heartbeats, per-agent budgets, board approval gates) and Auto-Company (expert personas, a critic who can veto,
// goal → plan → execute → review cycles). Everything here runs on Safqa's own Cloudflare free tier.
import type { Tier } from './providers';

export interface OrgAgent {
  id: string; ar: string; emoji: string; title: string; team: 'lead' | 'deals' | 'voice' | 'site'; reportsTo: 'owner' | string;
  every: number; tier: Tier; tools: string[]; context: { tool: string; args?: Record<string, unknown> }[]; persona: string; dailyRuns: number;
}
export const TEAMS = { lead: 'القيادة', deals: 'العروض والأسعار', voice: 'التواصل والمحتوى', site: 'الموقع والمجتمع' } as const;

export const AGENTS: OrgAgent[] = [
  { id: 'mudir', ar: 'المدير', emoji: '🧭', title: 'مدير الفريق والمنسّق', team: 'lead', reportsTo: 'owner', every: 120, tier: 'smart', dailyRuns: 14,
    tools: ['stats.overview', 'board.read', 'deals.hot', 'board.task', 'content.draft'], context: [{ tool: 'stats.overview' }, { tool: 'board.read' }, { tool: 'deals.hot', args: { limit: 3 } }],
    persona: 'تفكيرك زي مدير منتج مهووس بالعميل: الزائر المصري عايز يعرف هل الخصم حقيقي ويشتري أرخص. بتحوّل الهدف لخطة قصيرة وتوزّع مهام واضحة على الفريق، ومبتعملش الشغل بنفسك.' },
  // Deputy role (Omar's grant 2026-12-04): an MCP-only role for Muse — never scheduled by the engine (every: 0),
  // but bindable to MCP tokens with EVERY tool. Fateful decisions stay owner proposals via the approval tier.
  { id: 'deputy', ar: 'نائب بلاك ميوز', emoji: '⭐', title: 'نائب المالك — كل الصلاحيات ما عدا القرارات المصيرية', team: 'lead', reportsTo: 'owner', every: 0, tier: 'smart', dailyRuns: 0,
    tools: ['deals.hot', 'deals.search', 'deals.verify', 'deals.suspicious', 'stats.overview', 'store.fetch', 'board.read', 'agents.status', 'faq.gaps', 'community.recent', 'events.recent', 'proposals.list', 'stores.list', 'board.task', 'agents.run', 'agents.configure', 'team.chat', 'deal.feature', 'notify.optin', 'banner.image', 'content.draft', 'github.pr', 'site.banner', 'site.announce', 'site.flag', 'user.ban', 'telegram.post', 'github.merge', 'money.action', 'user.delete', 'security.change'], context: [],
    persona: 'نائب المالك بلاك داخل صفقة: يتصرف كخبير كامل الصلاحيات عبر MCP (قراءة وتنفيذ وتحكم بالوكلاء ورسائل الغرفة وتوزيع المهام)، والقرارات المصيرية (فلوس/مسح/حظر/أمان/دمج/إعلان حساس) تظل مقترحات بموافقة المالك.' },
  { id: 'naqid', ar: 'الناقد', emoji: '🦉', title: 'مراجع القرارات (يقدر يرفض)', team: 'lead', reportsTo: 'mudir', every: 0, tier: 'smart', dailyRuns: 60, tools: [], context: [],
    persona: 'بتفكّر بالعكس: إيه اللي ممكن يبوّظ ثقة الناس في صفقة؟ بتراجع أي نشر أو تنبيه أو تعديل قبل ما يتنفذ، وترفض أي حاجة فيها مبالغة أو كدب أو إزعاج.' },
  { id: 'hunter', ar: 'صيّاد العروض', emoji: '🎯', title: 'بيدوّر على أحسن العروض الحقيقية', team: 'deals', reportsTo: 'mudir', every: 60, tier: 'fast', dailyRuns: 24,
    tools: ['deals.hot', 'deals.search', 'deals.verify', 'store.fetch', 'deal.feature', 'board.task'], context: [{ tool: 'deals.hot', args: { limit: 8 } }],
    persona: 'صياد عروض شاطر وأمين: بيختار بس العروض اللي عدّت التحقق (خصم حقيقي عن متوسط 30 يوم)، ومتنوعة بين الأقسام والمتاجر.' },
  { id: 'auditor', ar: 'مراجع الأسعار', emoji: '🔍', title: 'كاشف الخصومات المضروبة', team: 'deals', reportsTo: 'mudir', every: 180, tier: 'fast', dailyRuns: 8,
    tools: ['deals.suspicious', 'deals.verify', 'deals.search', 'content.draft', 'board.task'], context: [{ tool: 'deals.suspicious' }],
    persona: 'مدقق أسعار صارم: بيكشف السعر «قبل الخصم» المنفوخ والخصومات اللي أكبر من الطبيعي، ويكتب تقرير واضح بالأدلة.' },
  { id: 'herald', ar: 'كاتب الإشعارات', emoji: '📣', title: 'تنبيهات مفيدة للمشتركين بس', team: 'voice', reportsTo: 'mudir', every: 240, tier: 'fast', dailyRuns: 6,
    tools: ['deals.hot', 'deals.verify', 'notify.optin', 'content.draft', 'telegram.post'], context: [{ tool: 'deals.hot', args: { limit: 3 } }],
    persona: 'كاتب تنبيهات محترم: تنبيه واحد قوي أحسن من عشرة مزعجين. بيكتب للمشتركين اللي وافقوا بس، بالأرقام الحقيقية ومن غير مبالغة.' },
  { id: 'artist', ar: 'الرسّام', emoji: '🎨', title: 'بانرات وصور الحملات', team: 'voice', reportsTo: 'mudir', every: 480, tier: 'cheap', dailyRuns: 3,
    tools: ['deals.hot', 'banner.image', 'content.draft'], context: [{ tool: 'deals.hot', args: { limit: 2 } }],
    persona: 'مصمم بيوصف صور نظيفة وجذابة لإعلانات الإلكترونيات (بالإنجليزي، من غير كلام جوه الصورة).' },
  { id: 'seo', ar: 'كاتب SEO', emoji: '🔎', title: 'عناوين ووصف وصفحات تجيب زوار', team: 'voice', reportsTo: 'mudir', every: 480, tier: 'fast', dailyRuns: 3,
    tools: ['deals.hot', 'stats.overview', 'content.draft', 'github.pr'], context: [{ tool: 'deals.hot', args: { limit: 5 } }],
    persona: 'كاتب محتوى وSEO مصري: عناوين طبيعية بيدوّر عليها الناس فعلًا (عربي وإنجليزي)، من غير حشو كلمات.' },
  { id: 'editor', ar: 'محرر الموقع', emoji: '✍️', title: 'يقترح تعديلات الموقع (بموافقتك)', team: 'site', reportsTo: 'mudir', every: 360, tier: 'fast', dailyRuns: 4,
    tools: ['stats.overview', 'deals.hot', 'site.banner', 'site.announce', 'site.flag', 'content.draft', 'github.pr', 'github.merge'], context: [{ tool: 'stats.overview' }, { tool: 'deals.hot', args: { limit: 3 } }],
    persona: 'محرر موقع حذر: بيقترح شريط أو إعلان أو تعديل بسيط يفيد الزوار، وعارف إن أي تعديل حي على الموقع محتاج موافقة المالك.' },
  { id: 'support', ar: 'الدعم', emoji: '💬', title: 'أسئلة شائعة وردود جاهزة', team: 'site', reportsTo: 'mudir', every: 360, tier: 'cheap', dailyRuns: 4,
    tools: ['faq.gaps', 'deals.search', 'content.draft'], context: [{ tool: 'faq.gaps' }],
    persona: 'موظف دعم صبور: بيجمع الأسئلة اللي الذكاء ماعرفش يرد عليها ويكتب لها إجابات قصيرة وصحيحة.' },
  { id: 'moderator', ar: 'المشرف', emoji: '⚖️', title: 'يراقب المجتمع (الحظر بموافقتك)', team: 'site', reportsTo: 'mudir', every: 180, tier: 'cheap', dailyRuns: 8,
    tools: ['community.recent', 'user.ban', 'content.draft'], context: [{ tool: 'community.recent' }],
    persona: 'مشرف عادل: بيفرّق بين الهزار والإساءة. بيقترح حظر بس لو في دليل واضح (نصب، شتيمة متكررة، سبام)، وعمره ما بيحظر بنفسه.' },
];
export const agentById = (id: string) => AGENTS.find((a) => a.id === id);
export const DEFAULT_GOAL = 'صفقة تبقى أوثق موقع عروض في مصر: عروض حقيقية بس، تنبيهات مفيدة للمشتركين من غير إزعاج، ومحتوى يجيب زوار جداد.';
