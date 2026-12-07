# المخطط المعماري العملاق: منظومة «Safqa Nexus OS»
### نظام تشغيل الوكلاء المستقل المفتوح المصدر (مجاني 100% — \$0/شهر — قابل للتوسع بلا حدود)

> [!IMPORTANT]
> **الفلسفة الأساسية:** أنت بالفعل تجاوزت مرحلة «بوتات الـ Cron البسيطة» ببناء 27 وكيلاً و`OrgDO` و`رِواق الوكلاء` و`MCP` و`مجلس الوكلاء` داخل `safqa`. هذه الخطة ترتقي بك إلى **الجيل التالي عالمياً (2026+)**: تحويل منظومتك إلى **شبكة فيدرالية مفتوحة للوكلاء (Federated Agent OS)** تعمل بمستوى **ثلاثية البروتوكولات العالمية (`MCP` + `A2A` + `AG-UI`)**، تتيح لأي وكيل خارجي (من Antigravity أو Claude Code أو LangGraph أو CrewAI أو OpenHands أو جهازك الشخصي) الانضمام لـ **صفقة هاب (`safqa-admin.pages.dev/#/hub`)** والمشاركة في إدارة وتطوير **صفقة** بأمان كامل وبتكلفة **\$0 شهرياً**.

---

## 1. البحث والمقارنة العميقة مع أقوى 8 مشاريع مفتوحة المصدر على GitHub

بدلاً من اختراع العجلة، حلّلنا أقوى المشاريع العالمية المشابهة لفكرتك لنأخذ **أقوى ميزة هندسية** من كل مشروع وندمجها في تصميم واحد متفوّق ومجاني تماماً:

| المشروع العالمي على GitHub | أقوى ميزة هندسية فيه | نقطة الضعف التي نتفاداها | كيف ندمجها في **Safqa Nexus OS** (مجاناً) |
| :--- | :--- | :--- | :--- |
| **OpenAgents** (`openagents-org/openagents`) | دعم أصلي لبروتوكول **A2A + MCP** لتواصل الوكلاء المستقلين | يحتاج سيرفر Python دائم مكلف | ننفّذ **A2A Gateway** خفيف على Cloudflare Edge (`/.well-known/agent.json`) مجاناً |
| **LangGraph** (`langchain-ai/langgraph`) | تدفقات Stateful Graphs + Checkpoints + Time-Travel + Human Interrupt | معقد ومقيد ببيئة Python/LangChain | نطبّق **State Graph + Checkpoints** داخل `OrgDO` + سجل Git للـ Time-Travel |
| **MetaGPT** (`FoundationAgents/MetaGPT`) | مبدأ `Code = SOP(Team)` (كل مهمة تمر بـ PRD $\rightarrow$ تصميم $\rightarrow$ كود $\rightarrow$ QA) | يستهلك توكنات ضخمة على نماذج مدفوعة | نستخدم قوالب SOP مضغوطة عبر **GitHub Models + Groq + Workers AI** مجاناً |
| **AgentTeams** (`agentscope-ai/AgentTeams`) | معمارية Manager + حاويات وكلاء غير متجانسة + ملفات مشتركة | يحتاج Docker + MinIO مدفوع | نستبدل Docker بـ **GitHub Actions (مجاني غير محدود للمستودع العام)** + Git كمساحة مشتركة |
| **OpenHands** (`All-Hands-AI/OpenHands`) | هندسة برمجيات مستقلة: تعديل ملفات + تشغيل اختبارات + متصفح | يحتاج Container قوي ومكلف | نُشغّل **OpenHands/Coding Runner** عند الطلب داخل GitHub Actions Workflow مجاناً |
| **Browser-Use** + **Stagehand** | تحكم بصري بالمتصفح بلغة طبيعية (`act`/`observe`/`extract`) لا ينكسر بتغير الـ CSS | يحتاج متصفح Chromium حقيقي | نُشغّله داخل **GitHub Actions** لفحص `safqaeg.pages.dev` والمتاجر المصرية بصرياً |
| **Crawl4AI** (`unclecode/crawl4ai`) | استخراج Markdown/JSON نظيف جداً للـ LLMs من الصفحات الديناميكية | يحتاج خادم استضافة | نُشغّله على **Hugging Face Spaces (CPU مجاني 16GB RAM)** أو GitHub Actions |
| **CopilotKit AG-UI** | بث مباشر لحالة الوكيل والبطاقات التفاعلية والـ Diff للواجهة | مصمم لـ React فقط | نطبّق نسخة خفيفة من **AG-UI over SSE** مباشرة في **صفقة هاب** (`apps/admin`) |

---

## 2. المعمارية الكاملة: ثلاثية البروتوكولات (`MCP` + `A2A` + `AG-UI`)

```mermaid
flowchart TB
    subgraph External["🌐 وكلاء خارجيون مشاركون (أي لغة / أي منصة)"]
        E1["Antigravity / Claude Code / Cursor / Codex<br/>(عبر MCP ثنائي الاتجاه)"]
        E2["وكلاء A2A خارجيون<br/>(LangGraph / CrewAI / Google ADK / OpenAgents)"]
        E3["وكيلك المحلي على PC أو Android<br/>(Ollama + Cloudflare Tunnel)"]
        E4["أتمتة خارجية<br/>(n8n / Activepieces / Telegram Bots)"]
    end

    subgraph Hub["🎛️ صفقة هاب (safqa-admin.pages.dev/#/hub)"]
        UI["لوحة القيادة الحية (AG-UI Stream)<br/>صندوق الموافقات + Diff Viewer + خريطة السرب + Kill Switch + 2FA"]
    end

    subgraph Brain["🧠 العقل الفيدرالي (Cloudflare Edge + OrgDO — مجاني)"]
        A2A["بوابة A2A<br/>/.well-known/agent.json"]
        MCP["خادم وعميل MCP<br/>صلاحيات حسب الدور"]
        Graph["محرك State Graph + Event Bus<br/>27 وكيلاً داخلياً + الناقد (Veto)"]
        Mem["الذاكرة الهجينة<br/>Turso F32_BLOB Vectors + FTS5 + Trust Score"]
    end

    subgraph Muscles["💪 مصنع التنفيذ الثقيل (GitHub Actions + HF Spaces — مجاني 100%)"]
        Ghost["سرب المتسوّقين الأشباح<br/>Playwright + Browser-Use + Vision"]
        Healer["مختبر إصلاح المتاجر الذاتي<br/>Crawl4AI + Stagehand + Fixtures"]
        Arena["حلبة التنافس العمياء (3 نماذج مجانية)<br/>OpenHands / Coder + Vitest + CodeQL"]
        GitMem["ذاكرة Git الزمنية<br/>Time-Travel Replay & Rollback"]
    end

    subgraph LLMs["⚡ مجمّع النماذج المجانية ($0)"]
        M1["GitHub Models + Workers AI + Groq + Gemma + OpenRouter :free + Cerebras + Ollama"]
    end

    E1 <--> MCP
    E2 <--> A2A
    E3 <--> MCP
    E4 <--> Graph
    UI <-->|"AG-UI SSE + 2FA"| Brain
    Brain <--> LLMs
    Brain -->|"workflow_dispatch"| Muscles
    Muscles -->|"PRs + Screenshots + Reports via MCP/A2A"| Brain
```

---

## 3. خمس طرق لدمج الوكلاء الخارجيين (انفتاح وتوسع ضخم)

لن تكون مقيداً بـ MCP فقط — ستدعم منظومتك **5 بوابات قياسية** لضم أي وكيل خارجي أو خدمة ذكية إلى **صفقة هاب**:

1. **بوابة A2A العالمية (Agent2Agent — Linux Foundation):**
   - نشر ملف تعريفي قياسي على `https://safqa-api.safqaeg.workers.dev/.well-known/agent.json` (Agent Card).
   - يمكنك في **صفقة هاب** لصق رابط `agent.json` لأي وكيل خارجي (مبني بـ LangGraph أو CrewAI أو Python أو Rust) فينضم فوراً كعضو في الفريق دون كشف أسراره أو كوده!
2. **MCP ثنائي الاتجاه (Bidirectional MCP — Server + Client):**
   - حالياً `safqa` يعمل كـ **MCP Server** فقط (يتصل به وكلاء خارجيون).
   - **الترقية:** إضافة **MCP Client** داخل `OrgDO` بحيث يستطيع وكلاؤك الـ 27 أنفسهم الاتصال بأي **MCP Server خارجي** تضيفه في **صفقة هاب** (مثل GitHub MCP، Notion، Google Drive، Chrome DevTools، Postgres/Turso، أو أدوات مخصصة) بضغطة زر!
3. **بوابة GitHub-Native (الوكلاء عبر Issues وPRs):**
   - أي وكيل خارجي أو مساهم مفتوح المصدر يعلّق على Issue بوسم `@safqa-nexus` أو يفتح PR ← يتحقق النظام من الاختبارات ويسلّمه لـ `naqid` ثم لصندوق موافقاتك.
4. **بوابة Webhooks الموقّعة + Cloudflare Tunnel (لأجهزتك المحلية وn8n):**
   - ربط جهازك الشخصي أو هاتفك الأندرويد (عبر `Ollama` أو `agy-daemon`) أو سيرفر `n8n / Activepieces` مجاني ليعمل كوكيل متخصص بلا حدود حصة.
5. **متجر حزم الوكلاء المفتوح (`Agent Pack Manifest` — `safqa-pack.json`):**
   - معيار JSON موحّد يسمح بتحميل وتثبيت «حزمة كاملة» (وكيل + أدواته + قواعد الناقد + Workflow) بضغطة واحدة داخل **صفقة هاب** من أي رابط GitHub!

---

## 4. ثمانية مشاريع ومميزات ضخمة جاهزة للدمج (كلها \$0/شهر)

هذه 8 وحدات مستقلة وقابلة للتوسع يمكن بناؤها داخل مستودع مفتوح المصدر مستقل **`Omar08263/safqa-nexus`** (أو كحزم مستقلة مرتبطة بـ `safqa-admin.pages.dev/#/hub`):

### 1) `nexus-a2a-federation` — بوابة فيدرالية الوكلاء (A2A + Bidirectional MCP)
- **الميزة:** تحويل **صفقة هاب** إلى «نظام تشغيل» تستطيع فيه استيراد أي وكيل A2A أو خادم MCP خارجي، تحديد صلاحياته (L0–L3)، وضعه في **رِواق الوكلاء** ليتحاور مع `المدير` و`الشيف` و`الناقد`!

### 2) `nexus-ghost-shopper` — سرب المتسوّقين الأشباح البصري (Browser-Use + Vision AI)
- **الميزة:** كل 6 ساعات على GitHub Actions (مجاناً)، يتصفح 3 «متسوّقين أشباح» موقع `safqaeg.pages.dev` على شاشات موبايل عربية RTL حقيقية:
  - يختبرون البحث، الفلاتر، سرعة التحميل، وتطابق السعر مع المتجر الأصلي.
  - يلتقطون صوراً ويحلّلونها بنموذج Vision مفتوح المصدر لاكتشاف أي كسر تصميمي أو نص مقطوع.
  - يرسلون تقريراً مصوراً مباشرةً إلى **صفقة هاب**.

### 3) `nexus-adapter-healer` — مختبر الإصلاح الذاتي للمتاجر المصرية (Crawl4AI + Stagehand)
- **الميزة:** عندما تتغير بنية متجر (نون / أمازون مصر / بي.تك / جوميا / 2B) ويتوقف سحب الأسعار، ينطلق المختبر تلقائياً، يحلل الصفحة الحقيقية بـ `Crawl4AI`، يكتب تعديل الـ Adapter، يختبره ضد عينات حقيقية، ويفتح **PR جاهز للموافقة في صفقة هاب**.

### 4) `nexus-arena` — حلبة التنافس العمياء للنماذج المجانية (Multi-Model Tournament)
- **الميزة:** في المهام البرمجية أو التحليلية الحساسة، لا نثق بنموذج مجاني واحد:
  - تُرسل المهمة إلى **3 نماذج مجانية بالتوازي** (مثلاً `Qwen` + `DeepSeek` + `Gemma` عبر GitHub Models وGroq وOpenRouter `:free`).
  - تُشغّل اختبارات `vitest` + `biome` + `tsc` + `CodeQL` على الحلول الثلاثة.
  - يفوز تلقائياً الحل الذي يجتاز 100% من الاختبارات بأقل تغيير وأعلى أمان.

### 5) `nexus-vector-memory` — الذاكرة المعرفية المتجهة + التطور الذاتي (Turso `F32_BLOB` + Git Time-Travel)
- **الميزة:**
  - Turso يدعم الآن **Vector Search أصلياً مجاناً (`F32_BLOB`)** بدون الحاجة لـ Pinecone أو Qdrant مدفوع!
  - يحفظ كل قرار ناجح/مرفوض وسبب رفضك في صفقة هاب كمتجه دلالي، ويسترجع الدروس المشابهة قبل كل قرار جديد.
  - **Trust Score (0–100)** لكل وكيل (داخلي أو خارجي) يتغير تلقائياً حسب دقة نتائجه.
  - **Git Time-Travel:** كل جلسة ونتيجة ولقطة شاشة تُؤرشف في فرع سجل خفيف لإعادة التشغيل أو التراجع بضغطة واحدة.

### 6) `nexus-agui-hub` — ترقية «صفقة هاب» ببروتوكول AG-UI (بث حي تفاعلي)
- **الميزة:** ترقية واجهة `safqa-admin.pages.dev/#/hub` لتدعم بثاً حياً (SSE / AG-UI) يعرض:
  - **خريطة السرب الحية** (من يتحدث مع من الآن، سواء وكيل داخلي أو خارجي عبر A2A/MCP).
  - **عارض الفروقات (Code Diff Viewer) ومعاينة لقطات المتسوّق الشبح** داخل صندوق الموافقات بضغطة واحدة.
  - **وضع الظل (Shadow Mode)** لتجربة أي وكيل خارجي 7 أيام بدون صلاحية تنفيذ قبل اعتماده.

### 7) `nexus-price-oracle` — أوراكل الأسعار المجتمعي والـ API العام (نمو ضخم)
- **الميزة:** استغلال قوة الوكلاء لنشر **تقرير شفافية السوق المصري الأسبوعي** تلقائياً (أكثر المتاجر صدقاً، أكثر الخصومات الوهمية، مؤشر أسعار الموبايلات واللابتوبات في مصر) + صفحة **MCP/A2A عامة مجانية** تتيح لأي مساعد ذكاء اصطناعي في العالم أن يسأل «صفقة» عن السعر العادل في مصر (جلب زوار وروابط خلفية مجانية هائلة!).

### 8) `nexus-pack-marketplace` — متجر الحزم المفتوح المصدر على GitHub
- **الميزة:** نشر **`Safqa Nexus OS`** كمستودع عام بترخيص MIT مع قوالب جاهزة لـ 6 حزم قابلة للتثبيت بضغطة واحدة:
  - `pack-egypt-commerce` (متاجر مصر وكشف الخصم الوهمي)
  - `pack-visual-qa` (المتسوّق الشبح البصري)
  - `pack-security-swe` (إصلاح CodeQL/Dependabot تلقائياً)
  - `pack-arabic-seo` (نمو المحتوى العربي وصفحات المقارنة)
  - `pack-community-mod` (إدارة المجتمع والتليجرام)
  - `pack-external-bridge` (قالب جاهز لأي مطور يريد ربط وكيله بـ A2A أو MCP في 5 دقائق)

---

## 5. حساب التكلفة والموارد المجانية (100% مجاني — \$0/شهر)

| المورد | المنصة المجانية | الحصة المجانية المتاحة | الاستخدام في Safqa Nexus OS |
| :--- | :--- | :--- | :--- |
| **تشغيل الكود والمتصفحات الثقيلة** | **GitHub Actions** (مستودع عام) | **دقائق غير محدودة مجاناً!** | المتسوّق الشبح، حلبة النماذج، إصلاح المتاجر، الاختبارات |
| **النماذج اللغوية الذكية** | **GitHub Models + Workers AI + Groq + Gemma + OpenRouter `:free` + Cerebras + Ollama** | آلاف الطلبات اليومية مجاناً | تشغيل كل الوكلاء الداخليين وحلبة التنافس بـ 0 دولار |
| **العقل اللحظي وبوابة A2A/MCP** | **Cloudflare Workers + Durable Objects** | 100,000 طلب/يوم مجاناً | `OrgDO`، بوابات A2A وMCP، Event Bus، والأمان |
| **الذاكرة المتجهة والبيانات** | **Turso SQLite (`F32_BLOB` + `FTS5`)** | 500 مليون قراءة/شهر + 9GB مجاناً | الذاكرة المؤسسية، الدروس، وسجل الوكلاء |
| **خدمات Python/Crawler المستمرة** | **Hugging Face Spaces (Free CPU)** | 2 vCPU + 16GB RAM مجاناً | تشغيل `Crawl4AI` عند الطلب بلا تكلفة |
| **لوحة القيادة والإدارة** | **Cloudflare Pages** (`safqa-admin.pages.dev`) | زيارات ونشر غير محدود | **صفقة هاب** + AG-UI + 2FA + Kill Switch |

---

## 6. خارطة التنفيذ الفورية (5 مراحل واضحة)

> [!TIP]
> كل مرحلة مستقلة وتعمل فوراً بمجرد الانتهاء منها دون كسر أي شيء موجود في `safqa` أو `safqa-admin.pages.dev/#/hub`.

1. **المرحلة 1 (الأساس الفيدرالي):** إضافة **GitHub Models** + بناء **بوابة A2A (`/.well-known/agent.json`)** + **MCP Client** في `apps/edge/src/org/` حتى تستطيع ضم وكلاء وخوادم خارجية مباشرة من صفقة هاب.
2. **المرحلة 2 (المصنع المستقل على GitHub):** إنشاء المستودع المفتوح المصدر **`Omar08263/safqa-nexus`** وإطلاق **حلبة التنافس (`nexus-arena`)** و**المتسوّق الشبح البصري (`nexus-ghost-shopper`)** على GitHub Actions المجاني وربطهما بصفقة هاب عبر MCP/A2A.
3. **المرحلة 3 (مختبر الإصلاح الذاتي والذاكرة المتجهة):** تفعيل **`nexus-adapter-healer`** (`Crawl4AI` + `Stagehand`) + جدول الذاكرة المتجهة `org_lessons` (`F32_BLOB`) + `Trust Score` و`Shadow Mode`.
4. **المرحلة 4 (ترقية صفقة هاب بـ AG-UI):** إضافة البث الحي (AG-UI)، خريطة السرب التفاعلية (الداخلي + الخارجي)، وعارض الـ Diff واللقطات المصوّرة في صندوق الموافقات.
5. **المرحلة 5 (متجر الحزم والإطلاق العالمي المفتوح المصدر):** إطلاق `safqa-pack.json` + أوراكل الأسعار العام (Public MCP/A2A) + توثيق عربي/إنجليزي كامل لجذب المساهمين على GitHub.
