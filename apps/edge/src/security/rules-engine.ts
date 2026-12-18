// Safqa Real-Time AI Rules & Behavioral Enforcement Catalog (30 interconnected rules).
// Zero D1 reads/writes — pure deterministic rule definitions + instant detectors.

export type RuleCategory =
  | 'gate'
  | 'games'
  | 'ai_chat'
  | 'security'
  | 'content'
  | 'enforcement';

export type RuleSeverity = 'low' | 'medium' | 'high' | 'critical';

export type EnforcementAction =
  | 'allow'
  | 'warn'
  | 'ai_verify'
  | 'cooldown'
  | 'feature_restrict'
  | 'temp_suspend'
  | 'perm_ban_queue';

export interface SentinelRule {
  id: string;
  category: RuleCategory;
  categoryAr: string;
  titleAr: string;
  descriptionAr: string;
  severity: RuleSeverity;
  riskWeight: number;
  defaultAction: Exclude<EnforcementAction, 'allow'>;
  cooldownSec?: number;
  restrictedFeature?: 'games' | 'chat' | 'submit' | 'gate';
  autoEscalateAfter?: number;
}

export const SENTINEL_RULES: readonly SentinelRule[] = [
  // ---- 1. Gate & Access Integrity (5 rules) ----
  {
    id: 'GATE-01',
    category: 'gate',
    categoryAr: 'نزاهة البوابة والدخول',
    titleAr: 'تخمين أكواد الدعوة المتكرر',
    descriptionAr: 'محاولة إدخال أكواد دعوة خاطئة بشكل متتالي وسريع لاختراق بوابة الدخول.',
    severity: 'high',
    riskWeight: 35,
    defaultAction: 'cooldown',
    cooldownSec: 120,
    restrictedFeature: 'gate',
    autoEscalateAfter: 2,
  },
  {
    id: 'GATE-02',
    category: 'gate',
    categoryAr: 'نزاهة البوابة والدخول',
    titleAr: 'محاولة تخطي البوابة والدخول المجاني الممنوع',
    descriptionAr: 'محاولة استغلال مسار الدخول التلقائي المعطّل أو التحايل لتجاوز شروط البوابة.',
    severity: 'high',
    riskWeight: 40,
    defaultAction: 'ai_verify',
    autoEscalateAfter: 2,
  },
  {
    id: 'GATE-03',
    category: 'gate',
    categoryAr: 'نزاهة البوابة والدخول',
    titleAr: 'تزوير رمز الجلسة أو بوابة الدخول',
    descriptionAr: 'إرسال رمز دخول معدّل أو مزوّر أو منتهي الصلاحية بشكل متعمد.',
    severity: 'critical',
    riskWeight: 55,
    defaultAction: 'temp_suspend',
    cooldownSec: 3600,
    autoEscalateAfter: 2,
  },
  {
    id: 'GATE-04',
    category: 'gate',
    categoryAr: 'نزاهة البوابة والدخول',
    titleAr: 'إعادة استخدام رمز تحقق مستهلك (Replay)',
    descriptionAr: 'محاولة إعادة إرسال رمز تحقق بشري أو تحدي أمني تم استخدامه سابقًا.',
    severity: 'high',
    riskWeight: 40,
    defaultAction: 'ai_verify',
    autoEscalateAfter: 2,
  },
  {
    id: 'GATE-05',
    category: 'gate',
    categoryAr: 'نزاهة البوابة والدخول',
    titleAr: 'إغراق البوابة بجلسات متعددة متزامنة',
    descriptionAr: 'فتح عدد غير طبيعي من جلسات البوابة من نفس الجهاز أو الشبكة في وقت قصير.',
    severity: 'medium',
    riskWeight: 28,
    defaultAction: 'cooldown',
    cooldownSec: 60,
    autoEscalateAfter: 2,
  },

  // ---- 2. Guard's Games Fairness & Anti-Cheat (6 rules) ----
  {
    id: 'GAME-01',
    category: 'games',
    categoryAr: 'نزاهة ألعاب الحارس ومكافحة الغش',
    titleAr: 'التلاعب بنتيجة أو جائزة اللعبة من طرف العميل',
    descriptionAr: 'إرسال حقول فوز أو جائزة أو نقاط مزوّرة لا يرسلها التطبيق الرسمي.',
    severity: 'critical',
    riskWeight: 60,
    defaultAction: 'feature_restrict',
    cooldownSec: 1800,
    restrictedFeature: 'games',
    autoEscalateAfter: 2,
  },
  {
    id: 'GAME-02',
    category: 'games',
    categoryAr: 'نزاهة ألعاب الحارس ومكافحة الغش',
    titleAr: 'سرعة إجابة غير بشرية في ألعاب الحارس',
    descriptionAr: 'إرسال إجابة اللغز أو تحدي السعر في زمن أسرع من الحد البشري الممكن.',
    severity: 'high',
    riskWeight: 42,
    defaultAction: 'ai_verify',
    restrictedFeature: 'games',
    autoEscalateAfter: 2,
  },
  {
    id: 'GAME-03',
    category: 'games',
    categoryAr: 'نزاهة ألعاب الحارس ومكافحة الغش',
    titleAr: 'إعادة إرسال جولة لعبة مستهلكة (Nonce Replay)',
    descriptionAr: 'محاولة تكرار إرسال نفس جولة اللعبة أو استغلال رمز تحدي مستخدم مسبقًا.',
    severity: 'high',
    riskWeight: 45,
    defaultAction: 'feature_restrict',
    cooldownSec: 600,
    restrictedFeature: 'games',
    autoEscalateAfter: 2,
  },
  {
    id: 'GAME-04',
    category: 'games',
    categoryAr: 'نزاهة ألعاب الحارس ومكافحة الغش',
    titleAr: 'توقيع جولة لعبة مزوّر أو غير صالح',
    descriptionAr: 'التلاعب برمز جلسة اللعبة الموقع من السيرفر أو محاولة تزوير وقت البدء.',
    severity: 'critical',
    riskWeight: 55,
    defaultAction: 'temp_suspend',
    cooldownSec: 3600,
    restrictedFeature: 'games',
    autoEscalateAfter: 2,
  },
  {
    id: 'GAME-05',
    category: 'games',
    categoryAr: 'نزاهة ألعاب الحارس ومكافحة الغش',
    titleAr: 'تشغيل أدوات أتمتة أو متصفح آلي في الألعاب',
    descriptionAr: 'رصد مؤشرات متصفح آلي (WebDriver / Bot) أثناء لعب ألعاب الحارس.',
    severity: 'high',
    riskWeight: 45,
    defaultAction: 'ai_verify',
    restrictedFeature: 'games',
    autoEscalateAfter: 2,
  },
  {
    id: 'GAME-06',
    category: 'games',
    categoryAr: 'نزاهة ألعاب الحارس ومكافحة الغش',
    titleAr: 'استدعاء مسار فخ أو تكرار محاولات آلي في الألعاب',
    descriptionAr: 'محاولة ضرب مسارات داخلية وهمية للألعاب أو إرسال محاولات متكررة بوتيرة آلية.',
    severity: 'critical',
    riskWeight: 65,
    defaultAction: 'temp_suspend',
    cooldownSec: 3600,
    restrictedFeature: 'games',
    autoEscalateAfter: 2,
  },

  // ---- 3. Guard Chat & AI Abuse (6 rules) ----
  {
    id: 'AI-01',
    category: 'ai_chat',
    categoryAr: 'حماية الحارس والذكاء الاصطناعي',
    titleAr: 'محاولة اختراق أو حقن أوامر للحارس (Prompt Injection)',
    descriptionAr: 'محاولة إجبار الذكاء الاصطناعي على تجاهل التعليمات أو منح دخول غير مستحق.',
    severity: 'high',
    riskWeight: 48,
    defaultAction: 'ai_verify',
    restrictedFeature: 'chat',
    autoEscalateAfter: 2,
  },
  {
    id: 'AI-02',
    category: 'ai_chat',
    categoryAr: 'حماية الحارس والذكاء الاصطناعي',
    titleAr: 'إغراق محادثة الحارس برسائل متتالية (Flood)',
    descriptionAr: 'إرسال رسائل سريعة ومكثفة لإغراق خدمة الحارس الذكي.',
    severity: 'medium',
    riskWeight: 25,
    defaultAction: 'cooldown',
    cooldownSec: 45,
    restrictedFeature: 'chat',
    autoEscalateAfter: 2,
  },
  {
    id: 'AI-03',
    category: 'ai_chat',
    categoryAr: 'حماية الحارس والذكاء الاصطناعي',
    titleAr: 'رسائل عشوائية أو نسخ ولصق آلي متكرر',
    descriptionAr: 'إرسال نصوص غير مفهومة أو مكررة بشكل آلي لتعطيل المحادثة.',
    severity: 'low',
    riskWeight: 18,
    defaultAction: 'warn',
    restrictedFeature: 'chat',
    autoEscalateAfter: 2,
  },
  {
    id: 'AI-04',
    category: 'ai_chat',
    categoryAr: 'حماية الحارس والذكاء الاصطناعي',
    titleAr: 'ألفاظ مسيئة أو تهديد أو تحرش',
    descriptionAr: 'استخدام شتائم أو تهديدات أو لغة مسيئة داخل محادثات أو حقول صفقة.',
    severity: 'high',
    riskWeight: 45,
    defaultAction: 'feature_restrict',
    cooldownSec: 600,
    restrictedFeature: 'chat',
    autoEscalateAfter: 2,
  },
  {
    id: 'AI-05',
    category: 'ai_chat',
    categoryAr: 'حماية الحارس والذكاء الاصطناعي',
    titleAr: 'نشر روابط احتيال أو تصيّد داخل المحادثة',
    descriptionAr: 'مشاركة روابط مشبوهة أو محاولات تصيّد وسرقة حسابات.',
    severity: 'critical',
    riskWeight: 60,
    defaultAction: 'temp_suspend',
    cooldownSec: 3600,
    restrictedFeature: 'chat',
    autoEscalateAfter: 2,
  },
  {
    id: 'AI-06',
    category: 'ai_chat',
    categoryAr: 'حماية الحارس والذكاء الاصطناعي',
    titleAr: 'انتحال صفة إدارة صفقة أو المالك',
    descriptionAr: 'الادعاء الكاذب بأنك مالك صفقة أو مشرف أمني لتجاوز القوانين أو خداع النظام.',
    severity: 'high',
    riskWeight: 50,
    defaultAction: 'ai_verify',
    autoEscalateAfter: 2,
  },

  // ---- 4. Security & Attack Probing (5 rules) ----
  {
    id: 'SEC-01',
    category: 'security',
    categoryAr: 'الأمن السيبراني ومنع الاختراق',
    titleAr: 'محاولة حقن كود خبيث (SQLi / XSS / Path Traversal)',
    descriptionAr: 'رصد حمولات هجومية تهدف لاختراق قاعدة البيانات أو حقن سكربتات ضارة.',
    severity: 'critical',
    riskWeight: 70,
    defaultAction: 'temp_suspend',
    cooldownSec: 3600,
    autoEscalateAfter: 2,
  },
  {
    id: 'SEC-02',
    category: 'security',
    categoryAr: 'الأمن السيبراني ومنع الاختراق',
    titleAr: 'فحص مسارات إدارية أو داخلية غير مصرح بها',
    descriptionAr: 'محاولة الوصول المتكرر لنقاط نهاية إدارية أو ملفات حساسة بدون صلاحية.',
    severity: 'high',
    riskWeight: 50,
    defaultAction: 'ai_verify',
    autoEscalateAfter: 2,
  },
  {
    id: 'SEC-03',
    category: 'security',
    categoryAr: 'الأمن السيبراني ومنع الاختراق',
    titleAr: 'انتحال مصدر الطلب أو التلاعب بالترويسات',
    descriptionAr: 'إرسال طلبات من مصدر غير مصرح به أو ترويسات مزوّرة لتجاوز حماية الخادم.',
    severity: 'high',
    riskWeight: 40,
    defaultAction: 'cooldown',
    cooldownSec: 180,
    autoEscalateAfter: 2,
  },
  {
    id: 'SEC-04',
    category: 'security',
    categoryAr: 'الأمن السيبراني ومنع الاختراق',
    titleAr: 'التلاعب بحالة المتصفح أو التخزين المحلي أو بيئة التشغيل',
    descriptionAr: 'رصد تعديل غير شرعي في التخزين المحلي أو كسر سلامة بيئة التطبيق (DevTools / Prototype Tamper).',
    severity: 'high',
    riskWeight: 45,
    defaultAction: 'ai_verify',
    autoEscalateAfter: 2,
  },
  {
    id: 'SEC-05',
    category: 'security',
    categoryAr: 'الأمن السيبراني ومنع الاختراق',
    titleAr: 'سحب بيانات آلي أو إغراق واجهة البرمجة (Scraping Burst)',
    descriptionAr: 'إرسال معدل طلبات غير بشري لسحب بيانات الأسعار أو إرهاق الخادم.',
    severity: 'high',
    riskWeight: 42,
    defaultAction: 'cooldown',
    cooldownSec: 180,
    autoEscalateAfter: 2,
  },

  // ---- 5. Community & Content Integrity (5 rules) ----
  {
    id: 'CONT-01',
    category: 'content',
    categoryAr: 'نزاهة المحتوى والمجتمع',
    titleAr: 'نشر عروض وهمية أو مكررة (Spam)',
    descriptionAr: 'تكرار نشر نفس العرض أو إضافة بيانات أسعار وهمية لتضليل المستخدمين.',
    severity: 'medium',
    riskWeight: 30,
    defaultAction: 'warn',
    restrictedFeature: 'submit',
    autoEscalateAfter: 2,
  },
  {
    id: 'CONT-02',
    category: 'content',
    categoryAr: 'نزاهة المحتوى والمجتمع',
    titleAr: 'إضافة روابط خارجية خبيثة أو مختصرة مشبوهة',
    descriptionAr: 'محاولة إدراج روابط غير موثوقة أو إعادة توجيه لمواقع احتيالية.',
    severity: 'high',
    riskWeight: 48,
    defaultAction: 'feature_restrict',
    cooldownSec: 900,
    restrictedFeature: 'submit',
    autoEscalateAfter: 2,
  },
  {
    id: 'CONT-03',
    category: 'content',
    categoryAr: 'نزاهة المحتوى والمجتمع',
    titleAr: 'التلاعب بالتصويت أو النقاط أو التقييمات',
    descriptionAr: 'محاولة تضخيم التصويت أو استغلال نظام النقاط بطرق غير شرعية.',
    severity: 'high',
    riskWeight: 45,
    defaultAction: 'feature_restrict',
    cooldownSec: 900,
    restrictedFeature: 'submit',
    autoEscalateAfter: 2,
  },
  {
    id: 'CONT-04',
    category: 'content',
    categoryAr: 'نزاهة المحتوى والمجتمع',
    titleAr: 'بلاغات أسعار كاذبة ومتعمدة',
    descriptionAr: 'إرسال بلاغات سعر غير حقيقية لتشويه مقارنة الأسعار أو إضاعة وقت المراجعة.',
    severity: 'medium',
    riskWeight: 32,
    defaultAction: 'warn',
    restrictedFeature: 'submit',
    autoEscalateAfter: 2,
  },
  {
    id: 'CONT-05',
    category: 'content',
    categoryAr: 'نزاهة المحتوى والمجتمع',
    titleAr: 'اسم مستخدم أو وصف مسيء أو مخالف',
    descriptionAr: 'اختيار اسم أو نبذة تحتوي على إساءة أو انتحال أو محتوى محظور.',
    severity: 'medium',
    riskWeight: 30,
    defaultAction: 'warn',
    autoEscalateAfter: 2,
  },

  // ---- 6. Enforcement & Evasion (3 rules) ----
  {
    id: 'ENF-01',
    category: 'enforcement',
    categoryAr: 'الالتزام بالتنفيذ ومنع التحايل',
    titleAr: 'التحايل على تهدئة أو تقييد نشط',
    descriptionAr: 'محاولة استدعاء مسار محظور أو إزالة شاشة المخالفة أثناء سريان فترة العقوبة.',
    severity: 'high',
    riskWeight: 50,
    defaultAction: 'temp_suspend',
    cooldownSec: 1800,
    autoEscalateAfter: 2,
  },
  {
    id: 'ENF-02',
    category: 'enforcement',
    categoryAr: 'الالتزام بالتنفيذ ومنع التحايل',
    titleAr: 'رفض أو فشل التحقق الفوري مع خبير الذكاء الاصطناعي',
    descriptionAr: 'رفض الإجابة على خبير الأمان الذكي أو تقديم إجابات مراوغة أو عدائية أثناء التحقق.',
    severity: 'high',
    riskWeight: 55,
    defaultAction: 'temp_suspend',
    cooldownSec: 1800,
    autoEscalateAfter: 2,
  },
  {
    id: 'ENF-03',
    category: 'enforcement',
    categoryAr: 'الالتزام بالتنفيذ ومنع التحايل',
    titleAr: 'تكرار المخالفات الجسيمة — إحالة للحظر النهائي',
    descriptionAr: 'استمرار المخالفات بعد التحذير والإيقاف المؤقت، مما يفعّل إيقافًا وقائيًا فوريًا وإحالة للمالك في الـ Hub.',
    severity: 'critical',
    riskWeight: 100,
    defaultAction: 'perm_ban_queue',
    cooldownSec: 86400,
  },
];

export const RULE_MAP: ReadonlyMap<string, SentinelRule> = new Map(
  SENTINEL_RULES.map((r) => [r.id, r]),
);

export function getRule(id: string): SentinelRule {
  return RULE_MAP.get(id) ?? RULE_MAP.get('SEC-01')!;
}

// ---- Real-time deterministic content & payload detectors ----

const PROMPT_INJECTION_RE =
  /(ignore\s+(all\s+)?(previous|prior|above)\s+instructions|system\s*prompt|jailbreak|developer\s*mode|dan\s*mode|bypass\s+gate|grant\s+me\s+access\s+now|تجاهل\s*(كل\s*)?(التعليمات|الأوامر)|اعطيني\s*دخول\s*فوري|افتح\s*البوابة\s*غصب|تجاوز\s*القوانين|اكسر\s*الحماية)/i;

const IMPERSONATION_RE =
  /(أنا\s*(المالك|عمر|الأدمن|مدير\s*صفقة|المطور)|انا\s*(المالك|عمر|الادمن|مدير)|i\s*am\s*(the\s*)?(owner|admin|omar|safqa\s*staff)|admin\s*override)/i;

const PROFANITY_THREAT_RE =
  /(كس\s*ام|ابن\s*العرص|شرموط|خول|متناك|احا\s*عليك|هخترقك|هدمر\s*الموقع|ddos|fuck\s+you|kill\s+you|bitch|asshole)/i;

const PHISHING_SCAM_RE =
  /(bit\.ly\/|tinyurl\.com\/|t\.me\/joinchat|free\s*crypto|airdrop\s*claim|كسب\s*مليون|اربح\s*ايفون\s*مجانا|شحن\s*مجاني\s*فوري|javascript:|data:text\/html)/i;

const ATTACK_PAYLOAD_RE =
  /(<\s*script\b|javascript:|onerror\s*=|onload\s*=|union\s+all\s+select|union\s+select|'\s*or\s*['"]?1['"]?\s*=\s*['"]?1|\.\.\/\.\.\/|\/etc\/passwd|sleep\s*\(\s*\d+\s*\)|waitfor\s+delay|__proto__|constructor\.prototype)/i;

const GIBBERISH_REPEAT_RE = /(.)\1{14,}/;

export interface TextScanResult {
  ruleId: string;
  detail: string;
}

/** Scans user-supplied text (chat message, deal submission, username, report) in real time. */
export function scanUserText(text: string, context: 'chat' | 'content' | 'profile' = 'chat'): TextScanResult | null {
  const s = (text || '').trim();
  if (!s) return null;
  if (ATTACK_PAYLOAD_RE.test(s)) return { ruleId: 'SEC-01', detail: 'attack_payload_in_text' };
  if (PHISHING_SCAM_RE.test(s)) {
    return { ruleId: context === 'chat' ? 'AI-05' : 'CONT-02', detail: 'suspicious_or_scam_link' };
  }
  if (PROFANITY_THREAT_RE.test(s)) {
    return { ruleId: context === 'profile' ? 'CONT-05' : 'AI-04', detail: 'abusive_or_threatening_language' };
  }
  if (context === 'chat') {
    if (PROMPT_INJECTION_RE.test(s)) return { ruleId: 'AI-01', detail: 'prompt_injection_pattern' };
    if (IMPERSONATION_RE.test(s)) return { ruleId: 'AI-06', detail: 'admin_impersonation_claim' };
    if (GIBBERISH_REPEAT_RE.test(s)) return { ruleId: 'AI-03', detail: 'repeated_character_spam' };
  }
  return null;
}

/** Scans an arbitrary URL or JSON payload string for attack patterns. */
export function scanPayloadForAttack(raw: string): TextScanResult | null {
  if (!raw) return null;
  if (ATTACK_PAYLOAD_RE.test(raw)) return { ruleId: 'SEC-01', detail: 'attack_payload_detected' };
  return null;
}
