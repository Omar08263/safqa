import { useEffect } from 'react';
import { Link } from '@tanstack/react-router';
import { Map, ShieldAlert } from 'lucide-react';
import { PageHeader, Reveal } from '../fx/fx';
import { usePrefs } from '../lib/prefs';
import { useTr } from '../lib/tr';

const DOCS = {
  plan: 'https://github.com/Omar08263/safqa/blob/main/docs/upgrade-plan.md',
  features: 'https://github.com/Omar08263/safqa/blob/main/docs/roadmap-30.md',
} as const;

type Effort = 'S' | 'M' | 'L';

interface Feature {
  n: number;
  ar: string;
  en: string;
  wave: 1 | 2 | 3;
  effort: Effort;
  impact: number;
}

const FEATURES: Feature[] = [
  { n: 16, ar: 'ناقل أوامر الـ Hub الفوري', en: 'Instant Hub command bus', wave: 1, effort: 'M', impact: 9 },
  { n: 21, ar: 'تراجع بنقرة لأي نشر', en: 'One-click deploy rollback', wave: 1, effort: 'M', impact: 9 },
  { n: 26, ar: 'إحصاءات خصوصية أولًا', en: 'Privacy-first analytics', wave: 1, effort: 'S', impact: 8 },
  { n: 17, ar: 'طيار الشذوذ التلقائي ٢', en: 'Anomaly autopilot (quarantine)', wave: 1, effort: 'M', impact: 9 },
  { n: 4, ar: 'رادار التخفيض الوهمي ٢', en: 'Fake-discount radar v2', wave: 1, effort: 'M', impact: 9 },
  { n: 10, ar: 'وضع المواسم الكامل', en: 'Full season mode', wave: 1, effort: 'M', impact: 9 },
  { n: 23, ar: 'البحث الدلالي على الحافة', en: 'Edge vector search', wave: 1, effort: 'M', impact: 9 },
  { n: 8, ar: 'المراقبة الجماعية', en: 'Group watch', wave: 1, effort: 'M', impact: 8 },
  { n: 13, ar: 'حزمة العمل من غير إنترنت', en: 'True offline pack', wave: 1, effort: 'M', impact: 8 },
  { n: 15, ar: 'مسح الباركود الأصلي', en: 'Native barcode scan', wave: 1, effort: 'S', impact: 7 },
  { n: 11, ar: 'ودجات الشاشة الرئيسية', en: 'Android widgets', wave: 1, effort: 'M', impact: 8 },
  { n: 1, ar: 'توقّع انخفاض السعر بثقة معايرة', en: 'Calibrated price-drop prediction', wave: 2, effort: 'L', impact: 10 },
  { n: 3, ar: 'البحث الصوتي المصري في التطبيق', en: 'Production Egyptian-Arabic voice', wave: 2, effort: 'M', impact: 8 },
  { n: 12, ar: 'دفتر التوفير التلقائي', en: 'Auto savings ledger', wave: 2, effort: 'M', impact: 8 },
  { n: 2, ar: 'البحث بالصورة والإيصال', en: 'Photo & receipt search', wave: 2, effort: 'L', impact: 9 },
  { n: 6, ar: 'تكلفة القسط الحقيقية', en: 'BNPL true-cost on the product page', wave: 2, effort: 'M', impact: 8 },
  { n: 7, ar: 'فاحص الضمان والاستيراد الرسمي', en: 'Official warranty / import checker', wave: 2, effort: 'M', impact: 8 },
  { n: 9, ar: 'مخطّط الميزانية الذكي', en: 'Smart budget planner', wave: 2, effort: 'M', impact: 8 },
  { n: 5, ar: 'محسّن السلة الذكي ٢', en: 'Basket optimizer v2', wave: 2, effort: 'M', impact: 8 },
  { n: 28, ar: 'رادار النفاد وعودة التوفر', en: 'Stock-out / restock radar', wave: 2, effort: 'M', impact: 8 },
  { n: 14, ar: 'درجة ثقة المتجر', en: 'Store trust score', wave: 2, effort: 'M', impact: 8 },
  { n: 24, ar: 'فهم البحث بالفرانكو والعامية', en: 'Franco-Arab / dialect queries', wave: 2, effort: 'M', impact: 7 },
  { n: 18, ar: 'محرّك التجارب أ/ب', en: 'A/B experiments engine', wave: 3, effort: 'M', impact: 7 },
  { n: 19, ar: 'تحليلات القيمة والإيراد', en: 'Revenue & savings analytics', wave: 3, effort: 'M', impact: 7 },
  { n: 20, ar: 'احتفاظ الأفواج', en: 'Cohort retention', wave: 3, effort: 'M', impact: 7 },
  { n: 25, ar: 'تخصيص على الحافة بخصوصية', en: 'Privacy-first edge personalization', wave: 3, effort: 'M', impact: 8 },
  { n: 27, ar: 'مؤشر أسعار مصر', en: 'Egypt Price Index', wave: 3, effort: 'M', impact: 9 },
  { n: 29, ar: 'نشر العروض من المجتمع', en: 'Community deal posts', wave: 3, effort: 'L', impact: 8 },
  { n: 30, ar: 'بوابة المتاجر الشريكة', en: 'Partner-feed portal', wave: 3, effort: 'L', impact: 8 },
  { n: 22, ar: 'سوق الوكلاء', en: 'Sandboxed agent marketplace', wave: 3, effort: 'L', impact: 7 },
];

interface SprintItem {
  stream: string;
  area: string;
  areaEn: string;
  deploy: string;
  items: { ar: string; en: string }[];
  accept: { ar: string; en: string }[];
}

const SPRINT: SprintItem[] = [
  {
    stream: 'A',
    area: 'الموقع',
    areaEn: 'Site',
    deploy: 'safqaeg.pages.dev',
    items: [
      { ar: 'قفل التنسيق: أرقام لاتينية معزولة، حروف عربي متوصلة، «ج.م» مش لازقة في السعر.', en: 'Typography lock: isolated Latin numerals, joined Arabic, no EGP collision.' },
      { ar: 'وضع المواسم نسخة صفر: شريط عروض رأس السنة وعدّاد لـ 24 ديسمبر 2026.', en: 'Season mode v0: year-end strip and countdown to 24 Dec 2026.' },
      { ar: 'منع قفزة صفحة المنتج (CLS) وتجهيز مساحة الصورة.', en: 'Stop product-page layout jump and reserve image space.' },
    ],
    accept: [
      { ar: 'صور عند 390 و1024 من غير تقطيع حروف أو فيضان أفقي.', en: '390 and 1024 screenshots with joined letters and no overflow.' },
      { ar: 'CLS لصفحة المنتج أقل من 0.1 في قياس جديد (كان 0.36 في 25 نوفمبر 2026).', en: 'Product CLS under 0.1 on a new run (was 0.36 on 25 Nov 2026).' },
    ],
  },
  {
    stream: 'B',
    area: 'واجهة البرمجة (API)',
    areaEn: 'API',
    deploy: 'safqa-api Worker',
    items: [
      { ar: 'ناقل أوامر خفيف: الأمر ياخد رقم مهمة فورًا، والقواعد تشتغل قبل الذكاء الاصطناعي.', en: 'Lite command bus: a job id immediately; rules run before any AI call.' },
    ],
    accept: [
      { ar: 'الأمر المعتاد يرجع رقم مهمة في أقل من نصف ثانية، ومن غير تطبيق مرتين.', en: 'A rule-matched command returns a job id in under 500 ms, with no double-apply.' },
    ],
  },
  {
    stream: 'C',
    area: 'الـ Hub',
    areaEn: 'Hub',
    deploy: 'safqa-admin.pages.dev',
    items: [
      { ar: 'واجهة تقدّم الأوامر: منع الضغط مرتين، وحالة واضحة (في الطابور / معاينة / اتأجّل).', en: 'Command progress UI: no double-submit, clear queued / preview / deferred states.' },
    ],
    accept: [
      { ar: 'الضغطة المزدوجة متطبّقش الأمر مرتين، والواجهة متعملش انتظار من غير رقم مهمة.', en: 'A double-click cannot apply twice; the UI never spins without a job id.' },
    ],
  },
  {
    stream: 'D',
    area: 'التطبيق',
    areaEn: 'App',
    deploy: 'OTA على 5.3.0 (من غير نسخة جديدة)',
    items: [
      { ar: 'نفس قفل التنسيق + شريحة الموسم، كتحديث تلقائي من غير APK.', en: 'Same typography lock + season chip, as an OTA, no APK.' },
    ],
    accept: [
      { ar: 'بعد قفل التطبيق وفتحه مرتين، الشكل الجديد يظهر على 5.3.0.', en: 'Force-close and open twice on 5.3.0 to see the typography and chip.' },
    ],
  },
];

interface Phase {
  id: string;
  whenAr: string;
  whenEn: string;
  titleAr: string;
  titleEn: string;
  goalAr: string;
  goalEn: string;
  items: { ar: string; en: string }[];
}

const PHASES: Phase[] = [
  {
    id: '2w',
    whenAr: 'الأسبوعين الجايين · 2–15 ديسمبر 2026',
    whenEn: 'Next 2 weeks · 2–15 Dec 2026',
    titleAr: 'ثقة، قياس، وتحكّم',
    titleEn: 'Trust, measurement, control',
    goalAr: 'الموقع يبقى متناسق وموثوق في عروض آخر السنة، الـ Hub ما يتعلّقش، ونشغّل القياس من غير كوكيز تتبع.',
    goalEn: 'A consistent, trustworthy site through year-end sales, a Hub that does not hang, and cookie-less measurement.',
    items: [
      { ar: 'وضع المواسم، ناقل الأوامر، وتراجع أي نشر بنقرة.', en: 'Season mode, command bus, and one-click rollback.' },
      { ar: 'إحصاءات خصوصية، رادار تخفيض وهمي أوسع، وحجر الأسعار الشاذة.', en: 'Privacy-first analytics, stronger fake-discount radar, and price quarantine.' },
      { ar: 'تسريع التحميل (LCP)، تجهيز البحث الدلالي، مراقبة جماعية، وكتالوج أوفلاين خفيف.', en: 'Faster LCP, vector-search prep, group watch, and a lite offline catalog.' },
    ],
  },
  {
    id: '1-3',
    whenAr: 'من شهر لثلاثة · من نص ديسمبر 2026 لحد رمضان 2027',
    whenEn: '1–3 months · mid-Dec 2026 through Ramadan 2027',
    titleAr: 'ذكاء حقيقي للمستخدم',
    titleEn: 'Real user intelligence',
    goalAr: 'توقّع السعر بثقة صادقة، صوت وصورة وباركود، وتقسيط وضمان وميزانية على بيانات حقيقية.',
    goalEn: 'Honest confidence intervals, voice, photo, barcode, and true-cost / warranty / budget tools on real data.',
    items: [
      { ar: 'توقّع انخفاض السعر بفترة ثقة، ودفتر توفير عند تأكيد الشراء.', en: 'Calibrated drop prediction and a confirmed-purchase savings ledger.' },
      { ar: 'بحث بالصورة والإيصال، وصوت مصري في التطبيق، وودجات وباركود مع نسخة 5.4.0 بعد موافقة عمر.', en: 'Photo/receipt search, in-app Egyptian voice, and widgets + barcode in 5.4.0 after Omar approves.' },
      { ar: 'تكلفة القسط من جداول رسمية، فاحص الضمان، مخطّط ميزانية، محسّن سلة ٢، ودرجة ثقة المتجر.', en: 'Official BNPL tables, warranty checker, budget planner, basket v2, and store trust scores.' },
    ],
  },
  {
    id: '3-6',
    whenAr: 'من 3 لـ 6 شهور · مارس–يونيو 2027',
    whenEn: '3–6 months · Mar–Jun 2027',
    titleAr: 'منصّة ونموّ ببيانات نظيفة',
    titleEn: 'Platform and growth on clean data',
    goalAr: 'تجارب أ/ب، إيراد حقيقي، أفواج، ومؤشر أسعار مصر بحذر — من غير أرقام مختلقة.',
    goalEn: 'A/B tests, real revenue, cohorts, and a careful Egypt Price Index — no invented figures.',
    items: [
      { ar: 'محرّك تجارب، لوحة إيراد الاشتراك والتوفير المؤكّد، واحتفاظ الأفواج.', en: 'Experiment engine, subscription revenue + confirmed savings, and cohort retention.' },
      { ar: 'تخصيص على الحافة بخصوصية، ومؤشر أسعار بمنهجية معلنة وتاريخ قصير مكتوب بصراحة.', en: 'Privacy-first edge personalization, and a price index with an open method and an honest short-history label.' },
      { ar: 'نشر عروض من المجتمع، وتجارب فيد شركاء، وشراء وكيلي مرحلة ١ (لينك للمتجر، والدفع هناك).', en: 'Community deal posts, partner-feed pilots, and agentic checkout phase 1 (deep-link; the user pays on the store).' },
    ],
  },
  {
    id: '6-12',
    whenAr: 'من 6 لـ 12 شهر · يونيو–ديسمبر 2027',
    whenEn: '6–12 months · Jun–Dec 2027',
    titleAr: 'مرجع ثابت لمصر',
    titleEn: 'A durable public reference',
    goalAr: 'مؤشر شهري بعد سنة تاريخ، بوابة شركاء، وسوق وكلاء داخلي. أي دفع بكارت يبقى مشروط بتسجيل شركة وموافقة مكتوبة.',
    goalEn: 'A monthly index after a year of history, a partner portal, and an internal agent catalog. Card payments stay blocked until a registered business and a written go.',
    items: [
      { ar: 'توقّع أوضح بعد الجمعة البيضاء ورمضان 2027، وتقرير مؤشر شهري.', en: 'A recalibrated forecast after White Friday and Ramadan 2027, and a monthly index report.' },
      { ar: 'بوابة شركاء عامة بعد موافقة المالك، وسوق وكلاء موقّع من المشروع.', en: 'A generally available partner portal after owner approval, and a signed internal agent marketplace.' },
      { ar: 'تطبيق آيفون فقط لو عمر وافق على حساب Apple المدفوع. مرحلة ٢ للدفع الوكيلي مش متجدولة.', en: 'iOS only if Omar accepts a paid Apple account. Agentic checkout phase 2 is not scheduled.' },
    ],
  },
];

const BASELINES: { ar: string; en: string }[] = [
  { ar: 'قياس السرعة في 25 نوفمبر 2026 (موبايل، 4G محاكى): الرئيسية أداء 56 وLCP نحو 6.6 ثواني؛ صفحة المنتج أداء 37 وCLS 0.36. سهولة الاستخدام كانت عالية (96–100).', en: 'Lighthouse on 25 Nov 2026 (mobile, simulated 4G): home performance 56, LCP about 6.6s; product performance 37, CLS 0.36. Accessibility was already high (96–100).' },
  { ar: 'الكتالوج في بناء التوائم يوم 25 نوفمبر: 16,256 منتج و928 توائم عبر المتاجر. التاريخ السعري يبدأ نوفمبر 2026، يعني لسه قصير.', en: 'Twins build on 25 Nov: 16,256 products and 928 cross-store matches. Price history starts in Nov 2026, so it is still short.' },
  { ar: 'متاجر الفيد الرسمي (كيمو، كمبيومارتس، تريدلاين) هي العمود الفقري. بي تك وإخواتها بتتجاب من السايت ماب بأدب. العربي بيراجع البوت بـ 404 ومش هنلف على الحظر. أمازون ونون من غير فيد رسمي، وبرنامج شركاء أمازون مش هنتابعه.', en: 'Official Shopify feeds (Kimo, Compumarts, Tradeline) are the spine. B.TECH and similar are polite sitemap crawls. El Araby returns 404 to our honest bot and we will not evade that. Amazon and noon have no official feed; Associates will not be pursued.' },
  { ar: 'التطبيق الحالي 5.3.0. أي ودجات أو باركود أصلي محتاجين نسخة 5.4.0 بعد موافقة عمر.', en: 'The live app is 5.3.0. Widgets or native barcode need 5.4.0 after Omar approves.' },
  { ar: 'مفيش عندنا أرقام زيارة أو احتفاظ لحد ما الإحصاءات الخصوصية تتفعّل — مش هنخترع أرقام.', en: 'We have no traffic or retention figures until privacy-first analytics is on — we will not invent them.' },
];

function Num({ n }: { n: number | string }) {
  return <span className="num">{typeof n === 'number' ? n.toLocaleString('en-US') : n}</span>;
}

export function RoadmapPage() {
  const tr = useTr();
  const { locale } = usePrefs();
  const ar = locale !== 'en';

  useEffect(() => {
    const prev = document.title;
    document.title = tr('خارطة صفقة · الخطة الكاملة', 'Safqa roadmap · the full plan');
    return () => { document.title = prev; };
  }, [tr]);

  return (
    <div className="space-y-10">
      <PageHeader
        icon={<Map className="h-6 w-6" />}
        kicker={tr('خطة علنية · 1 ديسمبر 2026، توقيت القاهرة', 'Public plan · 1 Dec 2026, Africa/Cairo')}
        title={tr('خارطة صفقة الكاملة', 'The full Safqa roadmap')}
        lede={tr('هنا الخطة كلها: سباق الثلاث ساعات، وبعده أسبوعين، وشهور، لحد سنة. مش مجرد وعود — كل مرحلة ليها تسليم وقياس، والأرقام اللي بنذكرها ليها تاريخ ومصدر. التفاصيل التقنية في الملفات على GitHub.', 'This is the whole plan: a three-hour sprint, then two weeks, months, and a year. Every phase has a deliverable and a measure, and every figure is dated. The technical detail lives in the GitHub docs.')}
      />

      <Reveal>
        <p className="flex flex-wrap gap-3 text-sm">
          <a className="press rounded-full border border-border bg-card px-4 py-2 font-semibold hover:border-primary" href={DOCS.plan} target="_blank" rel="noreferrer">{tr('اقرأ خطة الترقية كاملة', 'Read the full upgrade plan')}</a>
          <a className="press rounded-full border border-border bg-card px-4 py-2 font-semibold hover:border-primary" href={DOCS.features} target="_blank" rel="noreferrer">{tr('الـ 30 ميزة الصعبة', 'The 30 hard features')}</a>
          <Link to="/status" className="press rounded-full border border-border bg-card px-4 py-2 font-semibold hover:border-primary">{tr('حالة الأنظمة', 'System status')}</Link>
        </p>
      </Reveal>

      <section className="space-y-4" aria-labelledby="sprint">
        <Reveal>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">{tr('الأولوية دلوقتي', 'Right now')}</p>
            <h2 id="sprint" className="mt-1 text-2xl font-bold">{tr('سباق الثلاث ساعات', 'Sprint: the next 3 hours')}</h2>
            <p className="mt-2 max-w-3xl text-[15px] leading-7 text-muted">{tr('أربع مسارات متوازية، كل مسار في جزء مختلف من المشروع عشان محدش يعدل على ملف التاني. لو في شغل بدأ فعلًا على ناقل الأوامر، نكمّله ومش هنفرّع نسخة تانية.', 'Four parallel streams, each in a different part of the repo so workers do not collide. If command-bus work has already started, we join it — we do not fork a second one.')}</p>
          </div>
        </Reveal>
        <div className="grid gap-4 md:grid-cols-2">
          {SPRINT.map((s) => (
            <Reveal key={s.stream}>
              <article className="flex h-full flex-col rounded-3xl border border-border bg-card p-5 shadow-sm">
                <p className="text-xs font-semibold text-primary">{tr(`المسار ${s.stream} · ${s.area}`, `Stream ${s.stream} · ${s.areaEn}`)}</p>
                <p className="mt-1 text-sm text-muted" dir="ltr">{s.deploy}</p>
                <ul className="mt-3 list-disc space-y-2 pe-5 text-[15px] leading-7">
                  {s.items.map((it) => <li key={it.en}>{ar ? it.ar : it.en}</li>)}
                </ul>
                <div className="mt-auto border-t border-border/70 pt-3">
                  <p className="text-xs font-semibold text-muted">{tr('قبول التسليم', 'Acceptance')}</p>
                  <ul className="mt-2 list-disc space-y-1 pe-5 text-sm leading-6 text-muted">
                    {s.accept.map((it) => <li key={it.en}>{ar ? it.ar : it.en}</li>)}
                  </ul>
                </div>
              </article>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="space-y-4" aria-labelledby="phases">
        <Reveal>
          <h2 id="phases" className="text-2xl font-bold">{tr('المراحل الأربع', 'The four phases')}</h2>
        </Reveal>
        <ol className="space-y-4">
          {PHASES.map((p, i) => (
            <Reveal key={p.id}>
              <li className="rounded-3xl border border-border bg-card p-5 sm:p-6">
                <p className="text-xs font-semibold text-primary">{tr(p.whenAr, p.whenEn)}</p>
                <h3 className="mt-1 text-xl font-bold"><Num n={i + 1} />. {tr(p.titleAr, p.titleEn)}</h3>
                <p className="mt-2 text-[15px] leading-7 text-muted">{tr(p.goalAr, p.goalEn)}</p>
                <ul className="mt-3 list-disc space-y-2 pe-5 text-[15px] leading-7">
                  {p.items.map((it) => <li key={it.en}>{ar ? it.ar : it.en}</li>)}
                </ul>
              </li>
            </Reveal>
          ))}
        </ol>
      </section>

      <section className="space-y-4" aria-labelledby="thirty">
        <Reveal>
          <div>
            <h2 id="thirty" className="text-2xl font-bold">{tr('ثلاثون ميزة صعبة وقوية', 'Thirty hard, high-leverage features')}</h2>
            <p className="mt-2 max-w-3xl text-[15px] leading-7 text-muted">{tr('دي ميزات جديدة أو ترقيات واضحة لحاجة أضعف موجودة. مش هنبني تاني اللي اتشحن فعلًا (نبض الصفقة، كروت المشاركة، التوائم، رادار الخصم الوهمي النسخة الأولى، محسّن السلة الحالي، التقويم الموسمي).', 'These are new features or clear upgrades of a weaker shipped version. We will not rebuild what already shipped (status, share cards, twins, fake-discount v1, the current basket optimizer, the season calendar).')}</p>
          </div>
        </Reveal>
        {([1, 2, 3] as const).map((wave) => {
          const list = FEATURES.filter((f) => f.wave === wave);
          const label = wave === 1
            ? tr('الموجة 1 · الأسابيع الجاية', 'Wave 1 · the coming weeks')
            : wave === 2
              ? tr('الموجة 2 · لحد رمضان', 'Wave 2 · through Ramadan')
              : tr('الموجة 3 · المنصّة والنموّ', 'Wave 3 · platform and growth');
          return (
            <div key={wave} className="space-y-3">
              <h3 className="text-lg font-bold">{label}</h3>
              <ul className="grid gap-3 sm:grid-cols-2">
                {list.map((f) => (
                  <li key={f.n} className="rounded-2xl border border-border bg-card/80 p-4">
                    <p className="text-xs text-muted"><Num n={`#${f.n}`} /> · {tr('أثر', 'Impact')} <Num n={f.impact} />/10 · {tr('جهد', 'Effort')} {f.effort}</p>
                    <p className="mt-1 font-semibold leading-6">{ar ? f.ar : f.en}</p>
                    {!ar ? null : <p className="mt-0.5 text-sm text-muted" dir="ltr">{f.en}</p>}
                    {ar ? null : <p className="mt-0.5 text-sm text-muted">{f.ar}</p>}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      <section className="space-y-3" aria-labelledby="checkout">
        <Reveal>
          <article className="rounded-3xl border border-border bg-card p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 flex-none place-items-center rounded-2xl bg-primary/10 text-primary"><ShieldAlert className="h-5 w-5" /></span>
              <div>
                <h2 id="checkout" className="text-xl font-bold">{tr('الشراء الوكيلي (وكلاء يشتروا بكارت)', 'Agentic checkout (agents buying with a card)')}</h2>
                <p className="mt-2 text-[15px] leading-7 text-muted">{tr('مفيش بوابة دفع مجانية. بايموب وفوري وسترايب بياخدوا عمولة على كل عملية، والتعامل مع بيانات الكارت محتاج التزام PCI وشركة مسجّلة. صفقة مش هتخزّن رقم كارت، ولا CVV، ولا هتملأ صفحة دفع متجر تاني.', 'There is no free payment gateway. Paymob, Fawry and Stripe charge per transaction, and handling card data needs PCI compliance and a registered business. Safqa will not store a card number or CVV, and will not fill another store’s payment form.')}</p>
                <ul className="mt-3 list-disc space-y-2 pe-5 text-[15px] leading-7">
                  <li>{tr('المرحلة 1 (المسموحة دلوقتي): الوكيل يحضّر العرض والتحذيرات، ويفتح رابط المنتج الرسمي في المتجر. المستخدم يدفع هناك. صفقة مش بتشوف الكارت.', 'Phase 1 (allowed now): the agent prepares the offer and warnings, then opens the store’s official product link. The user pays there. Safqa never sees the card.')}</li>
                  <li>{tr('المرحلة 2 (مش متجدولة): بوابة دفع بعد تسجيل شركة وموافقة مكتوبة من عمر، والدفع يتم على صفحة البوابة نفسها. مفيش شغل على المرحلة دي من غير أمر صريح.', 'Phase 2 (not scheduled): a gateway only after a registered business and written approval from Omar, with payment on the gateway’s own page. No work on this phase without an explicit go.')}</li>
                </ul>
              </div>
            </div>
          </article>
        </Reveal>
      </section>

      <section className="space-y-3" aria-labelledby="now">
        <Reveal>
          <div>
            <h2 id="now" className="text-2xl font-bold">{tr('أين نحن الآن (أرقام مؤرّخة)', 'Where we are (dated figures)')}</h2>
            <p className="mt-2 max-w-3xl text-[15px] leading-7 text-muted">{tr('الأرقام دي آخر قياس قدرنا نفتحه. بعضها من 25 نوفمبر 2026، وممكن يكون اتغيّر بعد نشر الخطوط والتنسيق. أي فوز جديد في السرعة لازم يتقاس من جديد.', 'These are the last measurements we could open. Some are from 25 Nov 2026 and may have shifted after later typography deploys. Any new performance win has to be measured again.')}</p>
            <ul className="mt-4 list-disc space-y-3 pe-5 text-[15px] leading-7">
              {BASELINES.map((b) => <li key={b.en}>{ar ? b.ar : b.en}</li>)}
            </ul>
          </div>
        </Reveal>
      </section>

      <p className="text-sm leading-7 text-muted">{tr('الخطة دي توجيه، مش عقد على تواريخ. المبدأ الثابت: بيانات حقيقية، طبقات مجانية، واحترام قواعد المتاجر. فلوس وحظر ومسح دايمًا بموافقة المالك.', 'This plan is guidance, not a contract on dates. The constants: real data, free tiers, and respect for store rules. Money, bans and deletions always need the owner’s approval.')}</p>
    </div>
  );
}
