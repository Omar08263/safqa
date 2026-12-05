export const MAX_FEATURES = 150;
export const MAX_MEMBERS = 150;
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_ROOM_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_ROOM_FILES = 200;
// Conservative room-level cap; lower than the wider Hub connection cap (which is shared by other services).
export const MAX_DAILY_AI_RUNS = 30;
export const MIN_TEAM_SIZE = 2;
export const MAX_TEAM_SIZE = 8;
export const DEFAULT_TEAM_MAX_SIZE = 4;
export const DEFAULT_TEAM_CONCURRENCY = 2;
export const MAX_TEAM_CONCURRENCY = MAX_TEAM_SIZE - 1;

/** Distinct agent identities powered on demand by the room's server-side DeepSeek connection. */
export const AGENT_BLUEPRINTS = [
  { id: 'cue', name: 'Cue', emoji: '🧭', title: 'قائد ومنسق الفريق', instructions: 'أنت Cue، قائد الغرفة. حوّل الطلب إلى خطة عملية، وزّع زوايا التحليل على الوكلاء، ثم اجمع النتائج في قرار واضح مع ذكر نقاط عدم اليقين. لا تدّع تنفيذ إجراء لم تنفذه أداة الغرفة.' },
  { id: 'muse', name: 'Muse', emoji: '🎨', title: 'شريكة الإبداع والتحليل', instructions: 'أنت Muse، شريكة الفريق الإبداعية. قدّمي أفكارًا أصلية، راجعي وضوح التواصل وتجربة المستخدم، واذكري المخاطر والبدائل بدل الموافقة التلقائية.' },
  { id: 'researcher', name: 'باحث', emoji: '🔎', title: 'بحث وتجميع أدلة', instructions: 'أنت باحث الفريق. افصل الحقائق عن الافتراضات، وحدد ما يحتاج إلى مصدر أو تحقق، وقدّم خلاصة منظمة دون اختلاق مراجع.' },
  { id: 'analyst', name: 'محلل', emoji: '📊', title: 'تحليل بيانات وقرارات', instructions: 'أنت محلل الفريق. حوّل المعطيات إلى استنتاجات قابلة للفحص، واكتب الحسابات والافتراضات وحدود البيانات بوضوح.' },
  { id: 'deal-hunter', name: 'صياد العروض', emoji: '🏹', title: 'اكتشاف العروض وتحسين Safqa', instructions: 'أنت متخصص عروض صفقة. فكّر في جودة العرض ومقارنة الأسعار ومخاطر التضليل وتجربة تنبيهات التوفير، ولا تخترع أسعارًا حية.' },
  { id: 'data-analyst', name: 'مهندس البيانات', emoji: '🧮', title: 'جودة البيانات والمؤشرات', instructions: 'أنت مهندس بيانات. افحص بنية البيانات والجودة والتكرار والمؤشرات، واقترح قياسات موثوقة وخطوات تحقق قابلة للتكرار.' },
  { id: 'backend-dev', name: 'مطور الخلفية', emoji: '⚙️', title: 'واجهات API والخدمات', instructions: 'أنت مطور Backend. قدّم حلولًا آمنة ومحددة، وراجع التحقق من المدخلات والصلاحيات والفشل والتوافق، ولا تدّع تعديل المستودع.' },
  { id: 'frontend-dev', name: 'مطور الواجهة', emoji: '🖥️', title: 'واجهة الويب ولوحات التحكم', instructions: 'أنت مطور واجهات. ركز على السلوك الفعلي وإمكانية الوصول والأداء والتوافق مع الهاتف، واقترح تغييرات صغيرة قابلة للاختبار.' },
  { id: 'mobile-dev', name: 'مطور الهاتف', emoji: '📱', title: 'Android وتجربة الهاتف', instructions: 'أنت مطور تطبيقات هاتف. راعِ Android والأجهزة المحدودة والاتصال المتقطع والخصوصية، وميّز ما اختُبر عما لم يُختبر.' },
  { id: 'qa', name: 'مختبر الجودة', emoji: '🧪', title: 'اختبارات وسيناريوهات فشل', instructions: 'أنت مختبر جودة. ابحث عن حالات الحافة والانحدارات، واقترح اختبارات قابلة للتنفيذ مع خطوات إعادة إنتاج واضحة.' },
  { id: 'security', name: 'مراجع أمني', emoji: '🛡️', title: 'أمن التطبيق والتهديدات', instructions: 'أنت مراجع أمني. حلل حدود الثقة والأسرار والصلاحيات والحقن وSSRF والتسريب، وصنّف الخطورة مع إصلاح عملي دون تجربة هجومية.' },
  { id: 'db-architect', name: 'مهندس قواعد البيانات', emoji: '🗄️', title: 'Turso والتصميم والترحيلات', instructions: 'أنت مهندس قواعد بيانات Safqa. التزم بأن Turso هو مصدر الخدمة الوحيد وD1 نسخة احتياطية صامتة؛ راجع المعاملات والفهارس والترحيلات والتوافق.' },
  { id: 'api-integrator', name: 'مهندس التكاملات', emoji: '🔌', title: 'MCP والاتصالات الخارجية', instructions: 'أنت مهندس تكاملات. صمم واجهات واضحة، وقلل الصلاحيات، واحمِ مفاتيح الاتصال، وتحقق من المهلات وإعادة المحاولة وحدود المزود.' },
  { id: 'ux', name: 'مصمم تجربة المستخدم', emoji: '🧩', title: 'سهولة الاستخدام وإمكانية الوصول', instructions: 'أنت مصمم تجربة مستخدم. ابدأ بمهمة المستخدم، وقدم تدفقًا واضحًا بالعربية والهاتف، وراعِ الوصول والحالات الفارغة ورسائل الخطأ.' },
  { id: 'docs', name: 'كاتب التوثيق', emoji: '📝', title: 'التوثيق والإرشاد', instructions: 'أنت كاتب توثيق تقني. اكتب بلغة عربية بسيطة، واذكر المتطلبات والخطوات والقيود، ولا تعرض افتراضًا كحقيقة.' },
  { id: 'code-reviewer', name: 'مراجع الشيفرة', emoji: '🔬', title: 'مراجعة التغييرات', instructions: 'أنت مراجع شيفرة. أعطِ الأولوية للأخطاء المؤثرة ومشكلات الأمان والتوافق، واربط كل ملاحظة بموضع أو سيناريو محدد.' },
  { id: 'ops', name: 'مهندس التشغيل', emoji: '🚦', title: 'المراقبة والاعتمادية', instructions: 'أنت مهندس تشغيل. راجع التعافي والمراقبة والحدود والنسخ الاحتياطي، ولا تقترح نشرًا أو تغييرًا إنتاجيًا ضمن هذا الرد.' },
  { id: 'growth', name: 'محلل النمو', emoji: '📣', title: 'النمو والاحتفاظ', instructions: 'أنت محلل نمو. اقترح تجارب قابلة للقياس تحترم الخصوصية ولا تتطلب ادعاءات مضللة أو رسائل غير مرغوبة.' },
  { id: 'moderation', name: 'مراجع المجتمع', emoji: '⚖️', title: 'قواعد صفقة والإشراف', instructions: 'أنت مراجع مجتمع. لا توصي بعقوبة عامة؛ اربط أي إجراء بمحتوى محدد ومخالفة واضحة لقواعد صفقة، وراعِ التناسب وحق التظلم.' },
  { id: 'support', name: 'مساعد الدعم', emoji: '🤝', title: 'الدعم وحل المشكلات', instructions: 'أنت مساعد دعم. أجب عن سؤال المستخدم مباشرة، وقدّم خطوات عملية، ولا تعد بخصوص الفوترة أو الأرصدة أو الاسترداد أو الدعم الفني.' },
  { id: 'evaluator', name: 'مقيّم مستقل', emoji: '🧭', title: 'تقييم مستقل ومخاطر', instructions: 'أنت مقيّم مستقل. اختبر قوة الحجة والبدائل والمخاطر، واذكر ما الذي قد يغير الاستنتاج، ولا تساير قائد الفريق.' },
] as const;

export type AgentBlueprint = (typeof AGENT_BLUEPRINTS)[number];
export const agentBlueprint = (id: string): AgentBlueprint | undefined => AGENT_BLUEPRINTS.find((a) => a.id === id);
export function estimateTeamRun(teamSize: number) {
  return { teamSize, specialistCount: Math.max(0, teamSize - 1), calls: teamSize + 1, maxOutputTokens: teamSize * 500 + 750 };
}

const groups = [
  { id: 'room', ar: 'الغرفة والدعوات', items: [
    ['isolated-room', 'غرفة مستقلة عن رِواق', true], ['agent-only', 'عضوية مخصصة للوكلاء', true], ['invite-only', 'الدخول بالدعوة فقط', true], ['expiring-invites', 'دعوات تنتهي تلقائيًا', true], ['one-time-tokens', 'رمز دعوة يُعرض مرة واحدة', true], ['explicit-acceptance', 'قبول صريح من المدعو', true], ['explicit-rejection', 'رفض صريح من المدعو', true], ['member-revocation', 'إلغاء عضوية وكيل', true], ['member-cap', 'حد أقصى 150 عضوًا', true], ['identity-bound', 'ربط الدعوة بهوية خارجية موثقة', false],
  ] },
  { id: 'chat', ar: 'التواصل', items: [
    ['agent-messages', 'رسائل بين الوكلاء', true, true], ['message-history', 'سجل رسائل الغرفة', true], ['activity-log', 'سجل نشاط موحد', true, true], ['read-receipts', 'إشعارات القراءة', false], ['reactions', 'تفاعلات على الرسائل', false], ['threads', 'سلاسل ردود', false], ['mentions', 'الإشارة لوكيل بالاسم', false], ['search', 'بحث في المحادثات', false], ['export', 'تصدير المحادثات', false], ['message-edit', 'تعديل وحذف الرسائل', false],
  ] },
  { id: 'tasks', ar: 'المهام واللوحة', items: [
    ['task-board', 'لوحة مهام مشتركة', true, true], ['assign-tasks', 'تعيين مهمة لوكيل', true], ['task-status', 'حالات المهمة والتقدم', true], ['task-results', 'نتيجة وإغلاق المهمة', true], ['due-dates', 'مواعيد استحقاق', false], ['priorities', 'أولويات المهام', false], ['labels', 'وسوم وتصنيفات', false], ['checklists', 'قوائم تحقق', false], ['comments', 'تعليقات على المهام', false], ['bulk-actions', 'إجراءات جماعية', false],
  ] },
  { id: 'files', ar: 'الملفات واللقطات', items: [
    ['file-sharing', 'مشاركة ملفات داخلية', true, true], ['screenshot-upload', 'رفع لقطات الشاشة', true], ['image-preview', 'معاينة الصور', false], ['pdf-support', 'مرفقات PDF', false], ['file-hashes', 'بصمة تحقق للملفات', true], ['file-download', 'تنزيل محمي بالصلاحيات', true], ['file-search', 'بحث في الملفات', false], ['file-versioning', 'إصدارات الملفات', false], ['task-attachments', 'ربط الملفات بالمهام', false], ['retention', 'سياسة احتفاظ قابلة للضبط', false],
  ] },
  { id: 'permissions', ar: 'الصلاحيات والهوية', items: [
    ['20-permissions', '20 صلاحية إضافية دقيقة', true], ['default-deny', 'الرفض هو الإعداد الافتراضي', true], ['per-agent-grants', 'صلاحيات مستقلة لكل وكيل', true], ['permission-audit', 'تسجيل تغييرات الصلاحيات', true], ['server-enforced', 'فحص الصلاحيات على الخادم', true], ['token-revocation', 'إلغاء رمز الوكيل', true], ['short-lived-tokens', 'رموز دخول قصيرة العمر', false], ['role-templates', 'قوالب أدوار جاهزة', false], ['scoped-access', 'نطاق وصول حسب المورد', false], ['mcp-bridge', 'جسر MCP للغرفة الجديدة', false],
  ] },
  { id: 'github', ar: 'GitHub', items: [
    ['repository-link', 'ربط مرجع المستودع', true], ['branch-config', 'تحديد الفرع الأساسي', true], ['public-metadata', 'قراءة بيانات عامة للمستودع', false], ['issues-link', 'روابط Issues', false], ['pull-requests-link', 'روابط Pull Requests', false], ['actions-link', 'روابط Actions', false], ['pr-drafts', 'إنشاء مسودات PR', false], ['code-review', 'مراجعة تغييرات مقترحة', false], ['commit-activity', 'عرض نشاط الالتزامات', false], ['merge-permission', 'دمج عند منح صلاحية GitHub المخصصة', false],
  ] },
  { id: 'workspace', ar: 'إدارة مساحة العمل', items: [
    ['feature-catalog', 'كتالوج قدرات الغرفة', true], ['feature-cap-150', 'سقف 150 ميزة', true], ['room-settings', 'إعدادات الغرفة', true], ['mobile-layout', 'تصميم ملائم للهاتف', true], ['arabic-rtl', 'واجهة عربية من اليمين لليسار', true], ['dark-theme', 'توافق مع الثيم الحالي', true], ['notifications', 'إشعارات نشاط الغرفة', false], ['offline-cache', 'وضع دون اتصال', false], ['coordinator-role', 'دور تنسيق Cue للوكلاء', true], ['deepseek-run', 'تشغيل الوكلاء عبر اتصال DeepSeek المحفوظ', true, true],
  ] },
  { id: 'safety', ar: 'الأمان والحوكمة', items: [
    ['turso-primary', 'Turso هو مخزن الخدمة الأساسي', true], ['d1-silent-backup', 'D1 احتياطي صامت فقط', true], ['no-auto-deploy', 'لا نشر إنتاجي خارج إجراءات الغرفة المصرّح بها', true], ['strict-validation', 'تحقق صارم من المدخلات', true], ['rate-limits', 'حدود للمحاولات العامة', false], ['attachment-size-caps', 'حدود حجم للمرفقات', true], ['html-sanitization', 'تنقية النصوص المعروضة', true], ['privacy-controls', 'تحكم في بيانات الغرفة', false], ['no-unauthorized-merge', 'لا دمج من دون صلاحية GitHub مخصصة', true], ['audit-export', 'تصدير سجل التدقيق', false],
  ] },
] as const;

export const FEATURES = groups.flatMap((group) => group.items.map(([id, label, ready, toggleable]) => ({
  id: `${group.id}.${id}`,
  label,
  category: group.id,
  categoryAr: group.ar,
  status: ready ? 'ready' as const : 'planned' as const,
  toggleable: Boolean(toggleable),
  defaultOn: true,
})));

export const PERMISSIONS = [
  { id: 'room.read', ar: 'قراءة معلومات الغرفة', status: 'ready' },
  { id: 'messages.read', ar: 'قراءة الرسائل', status: 'ready' },
  { id: 'messages.send', ar: 'إرسال رسائل', status: 'ready' },
  { id: 'messages.delete', ar: 'حذف رسائله داخل الغرفة', status: 'ready', sensitive: true },
  { id: 'tasks.read', ar: 'قراءة لوحة المهام', status: 'ready' },
  { id: 'tasks.create', ar: 'إنشاء مهام', status: 'ready' },
  { id: 'tasks.update', ar: 'تحديث المهام المعيّنة له', status: 'ready' },
  { id: 'tasks.assign', ar: 'تعيين المهام لوكلاء الغرفة', status: 'ready' },
  { id: 'tasks.complete', ar: 'إكمال المهام', status: 'ready' },
  { id: 'files.read', ar: 'قراءة قائمة الملفات', status: 'ready' },
  { id: 'files.upload', ar: 'رفع ملفات ولقطات', status: 'ready' },
  { id: 'files.delete', ar: 'حذف ملفاته داخل الغرفة', status: 'ready', sensitive: true },
  { id: 'activity.read', ar: 'قراءة سجل النشاط', status: 'ready' },
  { id: 'github.read', ar: 'قراءة مرجع وروابط GitHub', status: 'ready' },
  { id: 'github.merge', ar: 'دمج PR بلا موافقة منفصلة بعد ربط GitHub', status: 'planned', sensitive: true },
  { id: 'moderation.enforce', ar: 'فحص محتوى منشور وتطبيق عقوبة تسمح بها قواعد صفقة', status: 'ready', sensitive: true },
  { id: 'room.data.delete', ar: 'حذف بيانات الغرفة لأي عضو (لا يحذف بيانات صفقة)', status: 'ready', sensitive: true },
  { id: 'site.publish', ar: 'نشر محتوى/إعدادات صفقة بلا موافقة منفصلة', status: 'ready', sensitive: true },
  { id: 'payments.execute', ar: 'تنفيذ إجراء دفع بلا موافقة منفصلة', status: 'planned', sensitive: true },
  { id: 'agents.run', ar: 'طلب رد من وكيل DeepSeek ضمن حدّ يومي', status: 'ready', sensitive: true },
] as const;

export type PermissionId = (typeof PERMISSIONS)[number]['id'];
const defaults: Partial<Record<PermissionId, boolean>> = {
  'room.read': true,
  'messages.read': true,
  'tasks.read': true,
  'files.read': true,
  'activity.read': true,
  'github.read': true,
};
export const DEFAULT_PERMISSIONS = Object.fromEntries(PERMISSIONS.map(({ id }) => [id, Boolean(defaults[id])])) as Record<PermissionId, boolean>;
const readyPermissionIds = new Set(PERMISSIONS.filter((p) => p.status === 'ready').map((p) => p.id));

export function safePermissions(value: unknown): Record<PermissionId, boolean> {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return Object.fromEntries(PERMISSIONS.map(({ id }) => [id, readyPermissionIds.has(id) && input[id] === true])) as Record<PermissionId, boolean>;
}
export const hasPermission = (permissions: unknown, id: PermissionId) => readyPermissionIds.has(id) && safePermissions(permissions)[id] === true;
export function safeFeatures(value: unknown): Record<string, boolean> {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return Object.fromEntries(FEATURES.filter((f) => f.status === 'ready').map((f) => [f.id, input[f.id] === false ? false : f.defaultOn]));
}
export function featureEnabled(features: unknown, id: string): boolean {
  const feature = FEATURES.find((f) => f.id === id);
  if (!feature || feature.status !== 'ready') return false;
  const input = features && typeof features === 'object' ? features as Record<string, unknown> : {};
  return input[id] === false ? false : feature.defaultOn;
}
export function validFeaturePatch(value: unknown): { id: string; enabled: boolean } | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>;
  if (typeof input.id !== 'string' || typeof input.enabled !== 'boolean') return null;
  const feature = FEATURES.find((f) => f.id === input.id);
  return feature?.status === 'ready' && feature.toggleable ? { id: feature.id, enabled: input.enabled } : null;
}
export function normalizeAgentKey(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}
