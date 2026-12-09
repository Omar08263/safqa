<!-- Safqa README · art is built by docs/assets/brand-src/build-readme-art.py · screenshots in docs/screenshots/v6 -->
<div align="center">

<img src="docs/assets/hero.svg" alt="صفقة · Safqa — اعرف السعر العادل قبل ما تدفع جنيه" width="100%">

<img src="docs/assets/typing-gold.svg" alt="70K+ products, 27 Egyptian stores, best deals first, 4 AI ops agents" width="760">

<p>
<a href="https://github.com/Omar08263/safqa/releases/latest"><img alt="release" src="https://img.shields.io/github/v/release/Omar08263/safqa?style=for-the-badge&labelColor=0A0908&color=f0b429&logo=github"></a>
<a href="https://github.com/Omar08263/safqa/actions/workflows/security.yml"><img alt="security" src="https://img.shields.io/github/actions/workflow/status/Omar08263/safqa/security.yml?branch=main&style=for-the-badge&labelColor=0A0908&label=security&logo=githubactions&logoColor=f0b429"></a>
<a href="https://github.com/Omar08263/safqa/actions/workflows/quality.yml"><img alt="quality" src="https://img.shields.io/github/actions/workflow/status/Omar08263/safqa/quality.yml?style=for-the-badge&labelColor=0A0908&label=quality%20(axe%20%2B%20Lighthouse)&logo=lighthouse&logoColor=f0b429"></a>
<a href="https://github.com/Omar08263/safqa/actions/workflows/edge-tests.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/Omar08263/safqa/edge-tests.yml?branch=main&style=for-the-badge&labelColor=0A0908&label=CI&logo=vitest&logoColor=f0b429"></a>
<a href="https://scorecard.dev/viewer/?uri=github.com/Omar08263/safqa"><img alt="OpenSSF Scorecard" src="https://api.securityscorecards.dev/projects/github.com/Omar08263/safqa/badge"></a>
<a href="LICENSE"><img alt="license MIT" src="https://img.shields.io/badge/license-MIT-f0b429?style=for-the-badge&labelColor=0A0908"></a>
<img alt="stars" src="https://img.shields.io/github/stars/Omar08263/safqa?style=for-the-badge&labelColor=0A0908&color=f0b429&logo=github">
</p>

<p>
<a href="https://safqaeg.pages.dev"><img alt="Open Safqa" src="https://img.shields.io/badge/%F0%9F%94%A5%20%D8%A7%D9%81%D8%AA%D8%AD%20%D8%B5%D9%81%D9%82%D8%A9-safqaeg.pages.dev-f0b429?style=for-the-badge&labelColor=0A0908"></a>
<a href="https://safqa-admin.pages.dev"><img alt="Open the Hub" src="https://img.shields.io/badge/%F0%9F%A7%AD%20Safqa%20Hub-safqa--admin.pages.dev-c9840a?style=for-the-badge&labelColor=0A0908"></a>
<a href="https://github.com/Omar08263/safqa/releases/download/v6.0.0/safqa.apk"><img alt="Android app" src="https://img.shields.io/badge/Android-app%20v6.0.0-3DDC84?style=for-the-badge&labelColor=0A0908&logo=android&logoColor=3DDC84"></a>
<a href="https://github.com/Omar08263/safqa/releases/download/hub-v2.0.0/safqa-hub.apk"><img alt="Hub app" src="https://img.shields.io/badge/Android-Hub%20v2.0.0-3DDC84?style=for-the-badge&labelColor=0A0908&logo=android&logoColor=3DDC84"></a>
</p>

<p><b>🇪🇬 العربية</b> · <a href="#english"><b>🇬🇧 English</b></a> · <a href="docs/HISTORY.md"><b>📜 الأرشيف / history</b></a></p>

</div>

<div dir="rtl" align="right">

<a id="arabic"></a>

## 🔥 صفقة إيه؟

**صفقة** موقع مصري بيتابع الأسعار في متاجر مصر، ويقولك الخصم حقيقي ولا وهمي **قبل ما تدفع جنيه**. كل سعر بنحفظ تاريخه، وكل عرض بيتقيّم بالدليل: «نزل فعلًا» أو «أرخص من متوسطه»، مش بالكلام اللي المتجر بيكتبه على الإعلان.

- 🛒 **أكتر من 70 ألف منتج من 27 متجر مصري** (قراءة حية من `/api/v5/health` يوم 9 ديسمبر 2026).
- 🔥 **أحسن الصفقات أول حاجة في الصفحة**، مترتبة بتاريخ السعر الحقيقي.
- 🤖 **فريق تشغيل من 4 وكلاء ذكاء اصطناعي** بيراقبوا الموقع كل 20 دقيقة، وأي حاجة كبيرة (حظر، مسح، فلوس) بتستنى موافقة المالك.
- 📱 **تطبيق أندرويد + تطبيق Hub للإدارة**، وواجهة عربي أولًا (RTL) مع إنجليزي.
- 🛡️ **أمان بيتفحص تلقائي مع كل تعديل**: أسرار مسرّبة، ثغرات مكتبات، أمان خطوات النشر، وTrusted Types في المتصفح.

> ℹ️ الموقع حاليًا **بالدعوة** (بوابة مؤقتة): ادخل بكود دعوة، أو أقنع «الحارس»، أو العب ألعاب البوابة. شوف [البوابة](#gate) تحت.

## 🔗 روابط حية

| | |
|---|---|
| 🌐 **الموقع** | [safqaeg.pages.dev](https://safqaeg.pages.dev) |
| 🧭 **صفقة Hub** (لوحة الإدارة، للمالك) | [safqa-admin.pages.dev](https://safqa-admin.pages.dev) |
| ⚙️ **الـAPI** | `https://safqa-api.safqaeg.workers.dev` |
| 📲 **تطبيق صفقة (أندرويد)** | [safqa.apk — v6.0.0](https://github.com/Omar08263/safqa/releases/download/v6.0.0/safqa.apk) |
| 🧰 **تطبيق Hub (أندرويد)** | [safqa-hub.apk — hub-v2.0.0](https://github.com/Omar08263/safqa/releases/download/hub-v2.0.0/safqa-hub.apk) |
| 📦 **كل الإصدارات** | [Releases](https://github.com/Omar08263/safqa/releases) |

## 🎬 جولة سريعة

</div>

<table align="center"><tr>
<td align="center" width="34%"><img src="docs/screenshots/tour.gif" alt="جولة: أحسن الصفقات، رسم السعر، فريق التشغيل في الـHub، شاشة الجديد" width="260"><br><sub>جولة متحركة: العروض ← رسم السعر ← الـHub ← «الجديد»</sub></td>
<td align="center" width="22%"><img src="docs/screenshots/v6/best-deals-after.webp" alt="أحسن الصفقات بقت في أول شاشة" width="200"><br><sub>🔥 أحسن الصفقات في أول شاشة</sub></td>
<td align="center" width="22%"><img src="docs/screenshots/v6/price-chart.webp" alt="رسم تاريخ السعر الحقيقي" width="200"><br><sub>📉 تاريخ السعر الحقيقي</sub></td>
<td align="center" width="22%"><img src="docs/screenshots/v6/hub-ops-team.webp" alt="فريق التشغيل في الـHub" width="200"><br><sub>🛠️ فريق التشغيل (Hub)</sub></td>
</tr></table>

<div dir="rtl" align="right">

<a id="gate"></a>

### 🚪 البوابة: دخول بالدعوة، بس بشكل ممتع

بدل صفحة «ممنوع»، الموقع بيعرض بوابة ببوابها «الحارس»: معاك **كود دعوة** تدخل فورًا، أو **تقنع الحارس** بكلامك وتكسب نقاط، أو **تلعب** ألعاب البوابة (عجلة، ألغاز، تحدّي السعر). لو اتحظر دخولك بالغلط هتشوف **السبب ومتى بيخلص** وتقدر **تتظلّم بضغطة**. مفيش صفحات مزيفة خالص.

</div>

<p align="center">
<img src="docs/screenshots/gate.gif" alt="بوابة الدعوة بالعنقاء المتحركة" width="240">
&nbsp;&nbsp;
<img src="docs/screenshots/v6/invite-gate.webp" alt="بوابة الدعوة" width="240">
&nbsp;&nbsp;
<img src="docs/screenshots/v6/whats-new-6.webp" alt="شاشة «الجديد» بعد كل تحديث" width="240">
</p>
<p align="center"><sub>بوابة الدعوة (تسجيل حقيقي للموقع الحي) · شاشة «الجديد» بتظهر بعد كل تحديث في الموقع والتطبيق والـHub</sub></p>

<div dir="rtl" align="right">

## 🆕 الجديد (6.0 ← 6.3)

كل الإصدارات متسجلة في سجل واحد للموقع والتطبيق والـHub: [`changelog.json`](apps/web/src/features/changelog.json).

| الإصدار | الاسم | أهم حاجة |
|---|---|---|
| **6.3.0** | صفقة الدرع 🛡️ | التطبيق الجديد بيفتح صفقة الحقيقية · البحث بيفهم العربي (أيفون ١٥ = ايفون 15 = آيفون، وتصحيح حرف غلط) · رسم السعر بمسافات الأيام الحقيقية وعمره ما بيظهر بالسالب · فحص خفي ضد البوتات · قياس سرعة حقيقي من الزوار |
| **6.2.0** | صفقة الصيّاد 🔥 | أحسن 12 صفقة في أول الصفحة · كل صفقة معاها دليلها · أي عرض متشافش من 3 أيام بيطلع من القايمة · الأسعار الوهمية (زي 1,000,000 جنيه) بتتشال قبل ما نحسب المتوسط |
| **6.0.0** | صفقة الحصن 🏰 | 10 تصميمات كاملة · النشرة والشارات الذهبية · البحث من ~7 ثواني لأقل من ثانيتين · حظر واضح وتظلّم حقيقي · فحص أمني تلقائي · فريق التشغيل (4 وكلاء) |

<details>
<summary><b>إصدارات أقدم (5.4 وقبله)</b></summary>

- **5.4.0 صفقة العنقاء:** شاشة بداية جديدة بالعنقاء، وإصلاح قفل التطبيق أول ما يفتح.
- الإصدارات الأقدم (v2–v5) في [الأرشيف](docs/HISTORY.md).
</details>

## 🏆 إزاي بنرتّب «أحسن الصفقات»؟

الهدف: العروض اللي **فعلًا** أرخص تظهر الأول، مش اللي المتجر بس بيقول إنها خصم.

1. **دليل من تاريخ السعر.** «نزل X% فعلًا» يعني شفنا السعر بينزل. «أقل من متوسطه» يعني أرخص من متوسط 30 يوم. الخصم اللي المتجر بس بيقول عليه بييجي في الآخر.
2. **طازة بس.** أي عرض متقراش سعره من **72 ساعة** بيخرج من أحسن الصفقات، وكل كارت بيقولك إمتى اتأكدنا من السعر.
3. **مفيش أسعار وهمية.** أسعار زي 1,000,000 جنيه للحاجة اللي مش متاحة، وأسعار «قبل الخصم» المبالغ فيها، بيرفضها الصيّاد أوتوماتيك.
4. **سرعة.** أحسن الصفقات بتطلب من أول لحظة وبتتحفظ على جهازك عشان تظهر فورًا في الزيارة التانية.

<details open>
<summary><b>📊 قياس حقيقي (موبايل 360×800، وسيط 5 تجارب معملية، قبل / بعد)</b></summary>

| | قبل | بعد |
|---|---|---|
| مكان أول كارت صفقة في الصفحة | 6,669 px (حوالي 8 شاشات) | **157 px** (أول شاشة) |
| ظهور أول كارت (أول زيارة) | 3.16 ث | 2.79 ث |
| ظهور أول كارت (زيارة تانية) | — | **1.32 ث** |

القياس من `measure.mjs` على الموقع الحي، وهو قياس معملي مش أرقام مستخدمين. التفاصيل في [`docs/upgrade-catalog.md`](docs/upgrade-catalog.md).
</details>

<table align="center"><tr>
<td align="center"><img src="docs/screenshots/v6/best-deals-before.webp" width="200" alt="قبل: الصفقات تحت بحوالي 8 شاشات"><br><sub>قبل</sub></td>
<td align="center"><img src="docs/screenshots/v6/best-deals-after.webp" width="200" alt="بعد: الصفقات في أول شاشة"><br><sub><b>بعد</b></sub></td>
<td align="center"><img src="docs/screenshots/v6/best-deals-tablet.webp" width="300" alt="تابلت 768×1024"><br><sub>تابلت 768×1024</sub></td>
</tr></table>

## 🤖 فريق التشغيل (Ops Agents)

4 وكلاء بيشتغلوا لوحدهم **كل 20 دقيقة** جوه الـHub (تبويب «فريق التشغيل»):

| الوكيل | بيعمل إيه |
|---|---|
| 🩺 **مهندس التشغيل** | صحة الموقع وقاعدة البيانات والمفاتيح |
| 🛒 **مراقب الكتالوج** | الأسعار القديمة أو اللي مش منطقية، والمتاجر اللي وقفت تتحدّث |
| 🛡️ **مراجع البوابة** | الحظر والبلاغات والتظلّمات |
| 🧭 **المنسّق** | بيجمع اللي لقوه ويفتح مهام |

**القواعد:** بيعملوا لوحدهم بس الحاجات اللي **ليها تراجع** (إعادة قراءة سعر، مسح كاش). **الحظر والمسح والفلوس والنشر بتستنى موافقة المالك.** كل ملاحظة عليها دليل. بيشتغلوا على نموذج LLM عبر endpoint متوافق مع OpenAI، وبديل مجاني (Workers AI) لو الأول مشغول.

<p align="center"><img src="docs/screenshots/v6/hub-whats-new.webp" width="220" alt="شاشة الجديد في الـHub"> &nbsp; <img src="docs/screenshots/v6/product-verdict.webp" width="220" alt="حكم صفقة على صفحة المنتج"></p>

## 🏗️ المعمارية

</div>

```mermaid
flowchart LR
  U(["📱 المستخدم<br/>موقع · تطبيق أندرويد"]) --> P["Cloudflare Pages<br/>apps/web — React 19 + Vite"]
  O(["🧭 المالك"]) --> H["صفقة Hub<br/>apps/admin (+ تطبيق Hub)"]
  P -->|"/api/v5/*"| E
  H -->|"/api/v2/hub/*"| E
  E["Cloudflare Worker safqa-api<br/>apps/edge — Hono · cron كل 10 دقايق"]
  E --> T[("Turso (libSQL)<br/>الأساسي")]
  E --> D[("D1<br/>نسخة احتياطية + تاريخ السعر")]
  E --> N[("Neon<br/>تخزين زيادة")]
  E --> K[("KV + Durable Objects<br/>كاش · حدود · replica")]
  E --> A["Workers AI + LLM<br/>(بديل مجاني)"]
  R["🏹 الصيّاد safqa-hunter<br/>Crawlee · SafqaBot · يحترم robots.txt"] -->|"batches"| E
  S["27 متجر مصري<br/>feeds · sitemaps · JSON-LD"] --> R
  G["🤖 وكلاء التشغيل (4)<br/>كل 20 دقيقة"] <--> E
  G --> H
  E -. "SSE: نزل سعره دلوقتي" .-> P
```

<div dir="rtl" align="right">

- **قراءة بدون وقوع:** لو D1 وصل لحد الكوتا، السلسلة بتكمّل لوحدها: D1 ← Durable Object replica ← لقطة KV ← JSON ثابت على Pages ← كاش الجهاز. [التفاصيل](docs/db-failover.md).
- **الصيّاد** بيعرّف نفسه `SafqaBot`، ويحترم `robots.txt`، ومبيتخفّاش ولا بيلف بروكسيات ولا بيحل كابتشا. [مصادر الكتالوج](docs/catalog.md).

## 🛡️ الأمان

الأمان عندنا **دفاعي بس**، وبيتفحص تلقائي مع كل تعديل في الكود:

| الطبقة | بتعمل إيه |
|---|---|
| **gitleaks** | بيدوّر على أسرار مسرّبة في الكود والتاريخ |
| **OSV-Scanner** | بيفحص المكتبات على قاعدة الثغرات المعروفة |
| **zizmor** | بيراجع أمان خطوات GitHub Actions نفسها |
| **OpenSSF Scorecard** | درجة أسبوعية لأمان سلسلة التوريد (نتايجها في Security) |
| **Trusted Types** | مفروضة على موقع صفقة (`require-trusted-types-for 'script'`) ضد حقن السكريبت، وreport-only على الـHub |
| **valibot** | بيتحقق من شكل كل طلب كتابة (POST/PUT/PATCH/DELETE) قبل ما يتنفذ |
| **Turnstile خفي** | فحص ضد البوتات في الدردشة وطلب المراجعة من غير ما المستخدم يحس |
| **حدود + حظر + 2FA** | حدود طلبات على الحافة، حظر واضح مع تظلّم، تشفير حقول حساسة بمفاتيح قابلة للتدوير |

السياسة والتفاصيل: [`SECURITY.md`](SECURITY.md) · [`docs/security.md`](docs/security.md). لو لقيت ثغرة، متفتحش Issue عام؛ استخدم **Report a vulnerability** من تبويب Security.

## 🧰 التقنيات

| | |
|---|---|
| **الواجهة** | React 19 · Vite · Tailwind 4 · TypeScript · PWA · uPlot (رسم السعر) · RTL عربي + إنجليزي · 10 تصميمات |
| **الحافة (Edge)** | Cloudflare Workers + Pages · Hono · Durable Objects · KV · Workers AI |
| **البيانات** | Turso (libSQL/FTS5) · Cloudflare D1 · Neon |
| **الذكاء** | وكلاء تشغيل · بحث عربي بتطبيع الهمزات والأرقام + uFuzzy · مطابقة المنتجات بين المتاجر (GTIN ← MPN ← الموديل) |
| **الجلب** | safqa-hunter (Crawlee) · Shopify feeds · sitemaps + schema.org JSON-LD |
| **التطبيقات** | Android (TWA/Expo) لصفقة والـHub |
| **الجودة** | Vitest · axe-core · Lighthouse CI · Playwright · Biome · pnpm + Turborepo |

## 🤝 ساهم معانا

PRs مرحّب بيها. ابدأ من [`CONTRIBUTING.md`](CONTRIBUTING.md). القواعد الثابتة: **مجاني بس** (free tiers)، **زحف أمين** (من غير تحايل على أي حماية)، **مفيش بيانات مزيفة**، والإيميلات للمشتركين بموافقتهم بس.

## ⭐ تاريخ النجوم

</div>

<p align="center">
<a href="https://star-history.com/#Omar08263/safqa&Date"><picture>
<source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Omar08263/safqa&type=Date&theme=dark">
<img alt="Star history" src="https://api.star-history.com/svg?repos=Omar08263/safqa&type=Date" width="560">
</picture></a>
</p>

<p align="center"><img src="docs/assets/divider-dark.svg" alt="" width="100%"></p>

<a id="english"></a>

## 🇬🇧 English

**Safqa (صفقة, “a deal”)** is an Egyptian price tracker. It follows prices across **27 Egyptian stores (70K+ products, read live from `/api/v5/health` on 2026-12-09)**, keeps the price history of every offer, and tells you whether a discount is real *before* you pay. Arabic-first (RTL) with an English UI, a web app, an Android app, and an owner-only admin app (the Hub).

> The live site is currently **invite-only** behind a playful gate (invite code, convince the guard, or play the gate games). A wrongly blocked visitor sees the reason, the expiry, and a one-tap appeal.

### Live

| | |
|---|---|
| Site | [safqaeg.pages.dev](https://safqaeg.pages.dev) |
| Hub (owner admin) | [safqa-admin.pages.dev](https://safqa-admin.pages.dev) |
| Android app | [safqa.apk (v6.0.0)](https://github.com/Omar08263/safqa/releases/download/v6.0.0/safqa.apk) · Hub app [safqa-hub.apk (hub-v2.0.0)](https://github.com/Omar08263/safqa/releases/download/hub-v2.0.0/safqa-hub.apk) |
| Releases | [github.com/Omar08263/safqa/releases](https://github.com/Omar08263/safqa/releases) |

### What's new (6.0 → 6.3)

Source of truth: [`apps/web/src/features/changelog.json`](apps/web/src/features/changelog.json), shared by the site, the app and the Hub.

- **6.3.0 “Shield”**: the new Android app opens the real Safqa; Arabic-aware search (folds alef/yaa/taa-marbuta forms and Arabic-Indic digits, tolerates a typo, ranks the phone above its case); an accurate price chart (true day spacing, never negative); invisible bot checks; real-user speed measurement (small sample, no personal data); automated accessibility + Lighthouse checks.
- **6.2.0 “Hunter”**: the 12 best deals sit on the first screen, each with its evidence (“really dropped X%” / “below its 30-day median”); offers not seen for 72 h drop out; absurd prices (e.g. 1,000,000 EGP placeholders) are rejected before averages are computed.
- **6.0.0 “Fortress”**: 10 full themes, the newsletter and gold badges, search from ~7 s to under 2 s, clear blocks with a real appeal, automatic security scanning, and the ops-agent team.

### Best-deals ranking

Real evidence first: a *verified* price drop, then “below its 30-day median”, with the store's own claimed discount last. Offers older than 72 h are excluded, and each card shows when the price was last verified. On a 360×800 phone (median of 5 lab runs on the live site) the first deal card moved from **6,669 px** down the page to **157 px** (first screen); on a repeat visit it appears in **~1.3 s** instead of ~3.2 s.

### Ops agents

Four agents run every 20 minutes in the Hub: **ops engineer** (site, database, keys), **catalog watcher** (stale or nonsensical prices), **gate reviewer** (bans, reports, appeals) and **coordinator**. They act alone only on reversible things (re-read a price, clear a cache); bans, deletions, money and deploys wait for the owner's approval. They run on an OpenAI-compatible LLM endpoint with a free Workers AI fallback.

### Architecture

See the [diagram above](#%EF%B8%8F-%D8%A7%D9%84%D9%85%D8%B9%D9%85%D8%A7%D8%B1%D9%8A%D8%A9): Pages (site + Hub) → Cloudflare Worker `safqa-api` (Hono, cron every 10 min) → Turso (primary) with D1 backup and Neon overflow, KV and Durable Objects; the **hunter** (Crawlee fork, honest `SafqaBot`, obeys `robots.txt`, never evades blocking) feeds the catalog; the ops agents watch the Worker and report into the Hub. If a database quota is hit, reads fall through D1 → Durable Object replica → KV snapshot → static JSON → on-device cache ([docs](docs/db-failover.md)).

### Security

Defensive only, scanned on every change: **gitleaks** (secrets), **OSV-Scanner** (vulnerable dependencies), **zizmor** (GitHub Actions hardening), **OpenSSF Scorecard** (weekly supply-chain score), **Trusted Types** enforced on the site, **valibot** validation of every write body, invisible bot checks (Turnstile) on chat and review requests, edge rate limits, clear bans with appeals, and key-rotatable field encryption. Details: [`docs/security.md`](docs/security.md) · policy: [`SECURITY.md`](SECURITY.md).

### Tech stack

React 19 · Vite · Tailwind 4 · TypeScript · Cloudflare Workers/Pages/Durable Objects/KV/Workers AI · Hono · Turso (libSQL, FTS5) · D1 · Neon · Crawlee · uPlot · uFuzzy · Vitest · axe-core · Lighthouse CI · Playwright · Biome · pnpm + Turborepo · Android (TWA/Expo).

### Contributing

PRs are welcome: see [`CONTRIBUTING.md`](CONTRIBUTING.md). House rules: free tiers only, honest crawling (no disguise, no proxy rotation, no captcha solving), no fake data, email only to people who opted in. Report vulnerabilities privately via the **Security** tab.

### License

[MIT](LICENSE). Older README sections (v2 – v5: 106 web features, the agent debate, native app, catalog) are kept in [`docs/HISTORY.md`](docs/HISTORY.md).
