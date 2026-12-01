# Safqa — 30 high-leverage hard features

**Status:** planning only (1 Dec 2026, Africa/Cairo). No code was changed for this doc.
**Audience:** builders after the token refresh, and Omar as the owner.
**Constraint set (unchanged):** free tiers only · real data only, never invented prices · no block-evasion, no disguised crawlers, no captcha solving · robots.txt + honest `SafqaBot` · no paid APIs · Amazon Associates is **off** (Omar declined) so nothing here depends on a partner tag or the Creators API · money, bans and deletions still need owner approval · D1 100k writes/day and KV 1k writes/day stay sacred · AI budget ≈ 180 Workers AI calls/day.

This list is grounded in the current stack (`apps/edge` Worker + D1/KV/Workers AI/Durable Objects, `apps/web` Pages, `apps/mobile` Expo + OTA, `apps/admin` Hub, `safqa-hunter`, flags, master brain). It does **not** rebuild what already shipped.

## Do not rebuild (already live or in a weaker form)

| Already shipped | What a “new” feature must add, if anything |
|---|---|
| Deal DNA, price-war detector | Keep; feed them into trust score / alerts, don’t fork the math |
| Fake-discount radar v1 (`inflated_was`, `pump_then_sale`) | v2 is in this list: store-wide campaigns, twins, public hall of shame |
| Cross-store basket optimizer v1 (≤10 stores + user-set delivery fee) | v2 is in this list: coupons, min-order, published shipping rules |
| Season calendar + advice (`/smart?tab=seasons`) | “Season mode” is a full themed layer + historical curves, not another calendar |
| Buy / wait / fair forecast + `/time-machine` prototype | Calibrated prediction with honest confidence intervals |
| `/voice` (Web Speech API) and `/lens` (web barcode) | Production **app** voice + native barcode; photo/receipt search is new |
| Offline-AI e5 index in the browser + static twins shards | Edge Vectorize search (embeddings sink in `catalog/embeddings.ts` is written but **inert** until registered) |
| ntfy push, Telegram, in-app alerts, share cards, status, Lighthouse | Reuse, don’t replace |
| Master brain + 6 specialists + owner agents + flag % rollouts + flag auto-rollback | A/B *measurement*, deploy rollback, and a command bus are the gaps |
| `/savings` manual ledger + toolbox installment / electricity / FX / customs calculators | Product-page auto fill, official fee tables, click-out ledger — not another blank form |
| `product-intel` warranty-years regex | Official vs grey-import checker, not another title scrape |
| OTA `--rollback` (roll back to embedded) | Missing: one click for **Pages + Worker + OTA** from the Hub |

## How to read a row

- **Effort:** S = a few days · M = 1–2 weeks · L = 3–6 weeks of focused work.
- **Impact:** 1–10 for Safqa’s users and for Omar.
- **Deps:** other features or one-time dashboard enables. Two enables are still waiting: **Analytics Engine** (free toggle in the Cloudflare dashboard; hooks already in `aePoint`) and **Vectorize** (API token with Vectorize permission).

---

# The 30

## 1. توقّع انخفاض السعر بثقة معايرة — Calibrated price-drop prediction
- **Value:** «استنى» أو «اشتري» مع رقم ثقة حقيقي (مثلاً 70٪ إن السعر ينزل 8٪ أو أكتر قبل رمضان)، مش مجرد إحساس.
- **Why hard:** لازم نموذج معاير (calibration / conformal prediction) على تاريخ حقيقي لسه بيتمعّر من نوفمبر 2026؛ المواسم الإسلامية بتتحرك؛ ممنوع نختلق منحنى.
- **Build:** جدولة يومية على الـ Worker تقرأ تاريخ العرض من صف المنتج (الـ blob الحالي، من غير صفوف زيادة). نموذج كمي بسيط (quantile + conformal residual) لكل فئة/ماركة، يتدرّب على الصندوق (`deploy/ai`) ويتنشر كجدول KV صغير (متوسطات، انحراف، منحنى موسم). الثقة تتراجع لو النقاط قليلة. واجهة بطاقة المنتج + `/time-machine` تعرض الحزمة `lo/mid/hi` ومكتوب «تقدير من تاريخ صفقة، مش وعد». Workers AI مش ضروري للحساب؛ ممكن يُستخدم فقط لصياغة السبب بالعربي من الأرقام.
- **Effort:** L · **Impact:** 10 · **Deps:** history thickening; Analytics Engine optional for online residuals. Extends `catalog/insights.ts` + `future/forecast.ts`.

## 2. البحث بالصورة والإيصال — Photo & receipt-to-product search
- **Value:** تصوّر المنتج على الرف أو إيصال الشراء، وصفقة تلاقي التوأم عبر المتاجر.
- **Why hard:** الإضاءة، الزوايا، الإيصالات العربية الحرارية، فكّ الاسم والسعر والمتجر، ومطابقة من غير نتائج مختلقة.
- **Build:** الكاميرا في التطبيق (`expo-camera` / `expo-image-picker`) والموقع (نفس مسار `/lens`). مساران: (أ) باركود أولاً (المسار الموجود). (ب) Workers AI vision (نفس عائلة Llama Scout المستخدمة في إيصالات InstaPay) تستخرج اسم/ماركة/سعة/سعر/متجر كـ JSON صارم. البحث بعد كده في الفهرس الدلالي (ميزة 23) + حرس المطابقة الحالي (ماركة، رقم الموديل، السعة). إيصال مؤكد يقدر يضيف سطرًا في دفتر التوفير (ميزة 12) بعد موافقة المستخدم. حد يومي صارم على استدعاءات الرؤية، وكاش KV للنتائج المتكررة. لو النموذج مش متأكد، نطلب باركود أو كتابة، ومش بنعرض سعر من عندنا.
- **Effort:** L · **Impact:** 9 · **Deps:** 23 (vector search), 15 (native barcode), existing receipt-vision guards.

## 3. البحث الصوتي المصري في التطبيق — Production Egyptian-Arabic voice
- **Value:** «راقب آيفون 16 برو 256 لو نزل عن عشرين ألف» تتنفّذ كبحث أو مراقبة، باللهجة المصرية، من غير ما المستخدم يكتب.
- **Why hard:** اللهجة، الفرانكو، الأرقام المختلطة، والضوضاء. شبكات التعرف المجانية ضعيفة على العامية المصرية. النموذج في `/voice` موجود على الويب فقط ويعتمد على Web Speech.
- **Build:** في التطبيق: `expo-speech` للرد + التعرف على الجهاز إن وُجد، مع مسار احتياطي: تسجيل قصير → Workers AI Whisper (أو نموذج عربي مجاني يتشغّل على الصندوق لتقييم الجودة) → تعميم `parseIntent` الموجود (`apps/web/src/ai/intent.ts`) لحزمة مشتركة. أوامر: بحث، راقب بسعر، قارن، افتح التوأم. الموقع يفضل Web Speech مع نفس محلّل النوايا. كل نتيجة تتأكد من الكتالوج قبل النطق بسعر. يحترم «تقليل الحركة» وإذن الميكروفون.
- **Effort:** M · **Impact:** 8 · **Deps:** intent package extraction; optional Whisper on Workers AI free allocation.

## 4. رادار التخفيض الوهمي ٢ — Fake-discount radar v2
- **Value:** يكشف حملة متجر كاملة («كل حاجة خصم 40٪» بعد ما الأسعار اترفعت أسبوع)، ويعرضها بوضوح للمستخدم وللمالك.
- **Why hard:** الشارة الحالية بتشوف عرض واحد. الحملة محتاجة تجميع على مستوى المتجر/الفئة، ومقارنة مع التوائم عبر المتاجر، من غير اتهامات غلط.
- **Build:** توسيع `fakeDiscount()`: (1) إشارة العرض الحالية. (2) نسبة المنتجات في نفس المتجر اللي سعر «كان» فيها أعلى من أي سعر سجلناه. (3) مقارنة «كان» مع سعر التوأم في متجر تاني. (4) رفع منسّق قبل التخفيض على شريحة كبيرة. النتائج تتكتب في جدول صغير يوميًا (صف واحد لكل متجر/يوم، داخل سقف الكتابة). واجهة: شارة على المنتج، صفحة `/trust` «تخفيضات مش مقنعة»، وكارت في الـ Hub. كل شارة مربوطة بالدليل (نقاط التاريخ). لو التاريخ قصير، الشارة تكون «مش متأكدين» مش «وهمي».
- **Effort:** M · **Impact:** 9 · **Deps:** twins (live), price history; feeds 14 (store trust).

## 5. محسّن السلة الذكي ٢ — Basket optimizer v2
- **Value:** يختار التقسيم الأرخص فعليًا: كوبونات المجتمع اللي اتحقق منها، حد الشحن المجاني، رسوم معلنة، وتقسيط لو المستخدم طلبه.
- **Why hard:** قواعد الشحن والكوبونات بتتغيّر؛ مفيش حق نفتح checkout متجر تاني. البحث التوافقي بيزيد تعقيدًا.
- **Build:** الإبقاء على البحث التام لـ ≤10 متاجر. طبقة قواعد اختيارية من مصادر أمينة فقط: (أ) كوبونات `/coupons` بحالة worked/failed، مطبقة لو السلة تطابق قيود الكود المعلنة. (ب) حد أدنى للشحن يدخّله المستخدم أو المالك من صفحة المتجر (مش متخيّل). (ج) خطط تقسيط من ميزة 6 كخيار عرض. الناتج: «متجر واحد مقابل تقسيم»، مع تفصيل كل رسم، وتاريخ «آخر تحديث للقاعدة». لو القاعدة مش موجودة، نرجع لرسوم المستخدم زي ما هي دلوقتي.
- **Effort:** M · **Impact:** 8 · **Deps:** 6 (optional); coupons hub (live).

## 6. تكلفة القسط الحقيقية على بطاقة المنتج — BNPL / installment true-cost on the product page
- **Value:** «12 شهر بـ X جنيه، التكلفة الحقيقية Y، أغلى من الكاش بنسبة Z» لخطط منشورة، جنب السعر النقدي عبر المتاجر.
- **Why hard:** valU وsympl وsouhoola والبنوك بيغيّروا الرسوم؛ الآلة الحاسبة الحالية في `/tools` و`/toolbox` فاضية وبتطلب أرقام المستخدم. ممنوع نكشط صفحات الدفع أو نخترع فايدة.
- **Build:** جدول رسوم يُدار من الـ Hub (صفوف يراجعها عمر من الصفحات الرسمية / PDF العامة لكل مقدّم، مع تاريخ السريان والمصدر). الآلة الحالية تتقسم كدالة مشتركة. على بطاقة المنتج: المستخدم يختار المدة والمقدّم، والنتيجة تتحسب على الجهاز من الجدول المُنزَّل. لو مفيش جدول ساري، الأداة تفضل يدوية ومتعلّم «أدخل النسبة». أي رقم بيتقال إنه تقديري ومربوط بتاريخ الجدول. مش بنظهر «0٪» إلا لو المصدر الرسمي مكتوب.
- **Effort:** M · **Impact:** 8 · **Deps:** Hub content table; reuse `toolbox.ts` math. No scraping of checkout.

## 7. فاحص الضمان والاستيراد الرسمي — Official warranty / grey-import checker
- **Value:** قبل الشراء، يعرف المستخدم هل العرض ضمان رسمي مصري ولا نسخة دولية / سوق رمادي، وإيه اللي ده معناه للصيانة.
- **Why hard:** معظم المتاجر مبتنشرش GTIN ولا قائمة وكلاء. إشارات العنوان مش كافية. الاتهام الغلط مدمّر للثقة.
- **Build:** ثلاث إشارات متدرجة، عمرها ما تبقى «حكم نهائي» من غير دليل: (1) كلمات العنوان الموجودة أصلًا (`official warranty` / `international` / `نسخة دولية`) عبر `product-intel.ts`. (2) المتجر: قائمة يحررها المالك «وكيل معتمد لعلامة X» من صفحات العلامات التجارية العامة فقط. (3) تقارير مجتمع موثّقة (ميزة 29 لاحقًا) بدرجة ثقة. النتيجة على البطاقة: «رسمي حسب العنوان + المتجر في قائمة وكلاء سامسونج (المصدر: رابط، تاريخ)» أو «غير واضح — مفيش دليل كافي». مفيش قائمة وكلاء تتختلق. مسار يدوي في الـ Hub لإضافة/سحب وكيل مع سجل تدقيق.
- **Effort:** M · **Impact:** 8 · **Deps:** owner-curated dealer lists; optional community posts.

## 8. المراقبة الجماعية — Group watch
- **Value:** «١٬٢٤٠ حد مستنيين السعر ينزل لـ ١٨٬٠٠٠» — تنبيه للجميع لما الهدف يتحقق، وإشارة شفافة لحجم الطلب.
- **Why hard:** التجميع مع الخصوصية (من غير كشف أشخاص)، ومنع عدّاد وهمي، وكتابة D1 محدودة.
- **Build:** الهدف يتكتب في صف المراقبة الموجود. عدّاد لكل منتج×سعر-هدف في جدول مجمّع (صف واحد، يتحدث عند الإضافة/الإلغاء فقط). العدّاد العام يتقفّل لأقرب عشرة فوق 20، ومش بيظهر تحت 3 (حماية من التتبع). تنبيه جماعي عبر المسار الحالي (in-app + ntfy + Telegram) مع منع التكرار. مفيش إشعار للمتاجر بره صفقة إلا كرقم عام على الصفحة. الـ Hub يشوف الأهداف الأكثر ازدحامًا لصيد اليوم.
- **Effort:** M · **Impact:** 8 · **Deps:** watchlist + smart notify (live). Light D1 writes (counter row only).

## 9. مخطّط الميزانية الذكي — Smart budget planner
- **Value:** «ميزانيتك 15 ألف الشهر ده؛ راقب الثلاثة دول؛ اشترِ A دلوقتي، واستنى B لبعد العيد.»
- **Why hard:** الربط بين سقف نقدي حقيقي وتوقعات أسعار ومراقبة، من غير ما نحرج المستخدم أو نختلق توفير.
- **Build:** سقف شهري + فئات على الجهاز أولًا (يتزامن في `user_kv` عند تسجيل الدخول). المخطّط بياخد قائمة المراقبة، السعر الحالي، التوقّع (ميزة 1)، والتوفير المتراكم (ميزة 12). خوارزمية ترتيب بسيطة: أولوية (حرارة رغبة المستخدم × ثقة التوقّع × قرب الموسم). كل اقتراح يذكر أرقامه. اشتراك العائلة اختياري لاحقًا بنفس حساب المجموعة لميزة 8. مفيش نصيحة ائتمانية.
- **Effort:** M · **Impact:** 8 · **Deps:** 1 (better with prediction), 8, 12. Can ship a v1 on current prices only.

## 10. وضع المواسم الكامل — Ramadan / White Friday / year-end season mode
- **Value:** في الموسم، الصفحة الرئيسية والأدوات تتبدل لوضع الموسم: العدّاد، أفضل العروض «النظيفة»، ومنحنى «إيه اللي حصل السنة اللي فاتت في الفئة دي».
- **Why hard:** التقويم موجود؛ الناقص هو المنحنيات التاريخية (عندنا موسم واحد لسه) وتصفية الضوضاء (خصومات وهمية كتير أيام الجمعة البيضاء). عروض رأس السنة 2026 بتبدأ 24 ديسمبر.
- **Build:** علم `season_mode` + ثيم موحّد (من غير ما نكسر الخط/الثيم المختار). الصفحة الرئيسية: عدّاد للموسم الحالي، شريط «عروض نظيفة» (Deal DNA عالي + رادار وهمي فاضي)، و«أفضل وقت تاريخي» لكل فئة لما يكون في بيانات. بعد مرور موسم كامل، المنحنى يتعرض؛ قبل كده مكتوب صراحة «تاريخ صفقة يبدأ نوفمبر 2026». المالك يقدر يشغّل/يطفّي الوضع من الـ Hub، أو يسيبه أوتوماتيك من التقويم.
- **Effort:** M · **Impact:** 9 · **Deps:** 4 (to filter fake sales); calendar already shipped. Time-critical for late-Dec 2026.

## 11. ودجات الشاشة الرئيسية — Android home / lock-screen widgets
- **Value:** سعر المنتج المراقب، أو أكبر انخفاض النهاردة، من غير ما يفتح التطبيق.
- **Why hard:** ودجات أندرويد + تحديث في الخلفية على البطارية + RTL + أرقام عربي/إنجليزي من غير تقطيع حروف (نفس درس صفحة المنتج). `expo-widgets` موجود في القفل ومش متوصل كمنتج.
- **Build:** ودجتان: (1) منتج واحد مراقب (السعر، سهم، «أقل سعر سجلناه»). (2) ملخص انخفاضات اليوم. تحديث عبر WorkManager / خلفية Expo كل 30–60 دقيقة، من `/api/v5` للقائمة فقط (كاش). الثيم يتبع وضع الجهاز. الودجت يفتح صفحة المنتج. من غير بيانات خلفية جديدة. تحديث OTA مش بيوصل للودجت الأصلي؛ أي تغيير شكل يحتاج نسخة تطبيق صغيرة (5.4+).
- **Effort:** M · **Impact:** 8 · **Deps:** app version bump; careful typography.

## 12. دفتر التوفير التلقائي — Auto savings ledger
- **Value:** يوم ما تدوس «اشتري»، صفقة تسجّل السعر المعروض مقابل تاني أحسن عرض وقتها، وبعدين تقدر تثبّته بإيصال.
- **Why hard:** الخروج للمتجر مش شرط شراء؛ الإيصالات ناقصة؛ لازم الخصوصية ومش نسجّل فلوس من غير موافقة.
- **Build:** عند الخروج للمتجر (الزر الحالي): نكتب حدثًا محليًا {product, store, paid_ask, next_best, ts}. المستخدم يقدر يثبّت «اشتريت» أو «ماشتريتش». التثبيت يضيف صف `/savings` (اللي دلوقتي يدوي). اختياري: صورة إيصال عبر ميزة 2 للتأكيد. مفيش كتابة D1 إلا للمستخدم المسجّل وفي صف كامل لكل عملية (مش على المسار الساخن). تصدير CSV يبقى زي ما هو. لو مفيش تاني عرض، التوفير = 0 ومش بنفتخر برقم فاضي.
- **Effort:** M · **Impact:** 8 · **Deps:** optional 2; existing `/savings`.

## 13. حزمة العمل من غير إنترنت — True offline pack
- **Value:** بحث، قائمة مراقبة، وآخر سعر اتشاف، يشتغلوا في المترو أو مع نت ضعيف.
- **Why hard:** 16 ألف+ منتج على الموبايل من غير ما نفجّر الحجم؛ مزامنة تعارضات؛ الكاش الحالي جزئي (snapshot + عقل e5 اختياري). `catalog-lite.json` لسه في خارطة v5 ومش معمول.
- **Build:** `catalog-lite` (أعلى ~3 آلاف بالحرارة + كل المراقَبين) يتبنى في `deploy/pages/deploy.sh` ويتنزل للتطبيق عند الدخول، ويتحدث بالفرق مرة في اليوم. البحث FTS على الجهاز (نفس مرادفات ايفون→iphone). صفحات المنتج تعرض آخر تاريخ/سعر مخزون، وشريط «آخر مزامنة». قائمة المراقبة تتكتب محليًا وتتصالح عند الرجوع. الموقع: service worker للlite + الصفحات الأساسية (جزء منه موجود في الـ PWA). حجم مستهدف أقل من 3 MB مضغوط للlite.
- **Effort:** M · **Impact:** 8 · **Deps:** none. Unblocks widgets (stale-safe).

## 14. درجة ثقة المتجر — Store trust score
- **Value:** درجة 0–100 لكل متجر: خصومات وهمية، تقلبات شاذة، حداثة الأسعار، دقة التوفر، بلاغات المجتمع — مع دليل قابل للفتح.
- **Why hard:** تجميع عادل للمتاجر الصغيرة مقابل الكبيرة؛ درجة وحشة من غير سبب تبقى مشكلة ثقة.
- **Build:** درجة شفافة من عوامل موجودة: مخرجات رادار v2، حالات الحجر من طيار الشذوذ (ميزة 17)، متوسط تأخر `/sources`، نسبة نفاد/رجوع غريبة (ميزة 28)، أصوات الكوبونات. معادلة معلنة في `/trust` و`/sources`. تتحدث يوميًا (صف واحد لكل متجر). المالك يقدر يحط ملاحظة يدوية. مفيش خصم درجة بسبب «المتجر حاجبنا» — ده مش مقياس ثقة للمستخدم.
- **Effort:** M · **Impact:** 8 · **Deps:** 4, 17, 28.

## 15. مسح الباركود الأصلي — Native in-app barcode / GTIN scan
- **Value:** في المحل، تمسح وتلاقي نفس المنتج في صفقة عبر المتاجر في ثانية.
- **Why hard:** `/lens` على الويب موجود؛ التطبيق مفيهوش كاميرا. المطابقة ناقصة لأن كتير من المتاجر المصرية مش بتنشر GTIN (الـ hunter بياخد الباركود لما Shopify يديه).
- **Build:** `expo-camera` + باركود EAN/UPC. البحث: GTIN في الكتالوج أولاً، بعدين `/api/v2/barcode/:code` (Open Food Facts + UPCitemdb trial، كاش 30 يوم — موجود)، بعدين بحث دلالي على الاسم. يحفظ الباركود على المنتج لو المستخدم أكّد المطابقة (مراجعة بشرية في الـ Hub للدفعات). يتحمّل فشل التجربة المجانية لـ UPCitemdb بهدوء.
- **Effort:** S · **Impact:** 7 · **Deps:** none to ship; 23 improves fallback.

## 16. ناقل أوامر الـ Hub الفوري — Instant Hub command bus
- **Value:** الأمر يبدأ في لحظتها، وعمر يشوف «وصل / بيتفسّر / جاهز للمعاينة / اتطبّق»، من غير تعليق أو ضغط الأمر مرتين.
- **Why hard:** `POST /api/v2/hub/command` دلوقتي بيفسّر (قواعد + Workers AI) ويعمل معاينة في نفس الطلب؛ أي بطء أو نفاد ميزانية D1 يعلّق الواجهة. مفيش طابور ولا تقدّم ولا مفتاح تكرار.
- **Build:** Durable Object `HubBus` (حساب المالك الواحد): `enqueue` يرجع 202 + `job_id` فورًا. SSE (أو polling كل ثانية لو SSE اتقفل) للحالات: queued, parsed, needs_review, applying, done, failed, cancelled. محلّل القواعد الحالي يشتغل الأول (سريع)؛ الذكاء الاصطناعي في الخلفية مع مهلة وإلغاء. مفاتيح idempotency، قفل لكل مورد عشان أمرين ما يتشافكوش، وإعادة محاولة للأخطاء المؤقتة. الواجهة: صف طابور ثابت، شريط تقدّم، زر إلغاء، تاريخ أوامر. لو الكتابة واقفة بسبب الميزانية، المهمة تتعلّم «مؤجلة لـ 02:00 القاهرة» ومش بتتهانغ. الطلبات الخفيفة (صحة، أعلام، ميزانية) تفضل تتجاب من Cache API وما تؤخرش رسم الـ Hub.
- **Effort:** M · **Impact:** 9 · **Deps:** existing DO infra (`limiter-do.ts`). Highest owner-pain fix. Do this before adding more Hub power.

## 17. طيار الشذوذ التلقائي ٢ — Anomaly autopilot v2 (price quarantine)
- **Value:** سعر مجنون (مثلاً 80٪ خصم بسبب مستخرج مكسر) يتشال من الموقع في دقايق ويتراجع لوحده، من غير ما عمر يصحى على كارثة.
- **Why hard:** الرادر + العقل موجودين (wild-drop، إيقاف مصدر). الناقص: حجر السعر في الواجهة، التمييز بين صفقة حقيقية ومستخرج مكسر، والتحقق بعد 30 دقيقة من غير ما ندفن عروض صح.
- **Build:** قواعد في `brain/core.ts` + مسار «حجر»: العرض المتهم يتعلم `quarantined_until` ومش بيظهر كـ «أقل سعر» (البطاقة تقول «سعر قيد المراجعة»). إطلاق تلقائي: انخفاض ≥80٪ من متجر واحد على N منتجات في نافذة قصيرة، أو مستخرج اتغيّر وبعده قفزات. سقف: 3 أحجار/مصدر/ساعة، وتبريد، وتراجع لو أخطاء العملاء اتضاعفت (المسار الموجود). تنبيه للمالك على الـ Hub + ntfy. مفيش خروج لأي نظام خارجي. لو الضربة مقصورة على منتج واحد ومنتشرة على توائم، تتعلم «صفقة محتملة» مش حجر.
- **Effort:** M · **Impact:** 9 · **Deps:** brain + radar (live); feeds 14.

## 18. محرّك التجارب أ/ب — A/B experiments engine
- **Value:** عمر يجرّب ترتيب الصفحة أو نص الزر على 20٪ من المستخدمين، ويشوف تأثير حقيقي على البحث والمراقبة والخروج، بعدين يعمّم أو يرجع.
- **Why hard:** الأعلام عندها rollout بالنسبة المئوية؛ القياس اتأجّل بسبب ميزانية D1. من غير قياس، الـ A/B تمثيل.
- **Build:** طبقة تجربة فوق الأعلام: تجربة = علم + مقاييس (عرض، بحث، مراقبة، click-out) + مدة + فرضية. التعيين ثابت بنفس معرّف الجهاز الموجود. الأحداث تروح Workers Analytics Engine (100k نقطة/يوم، مش D1). لوحة في الـ Hub: حجم العينة، المعدلات، فاصل ثقة بسيط (Wald أو bootstrap على الصندوق). إيقاف مبكر لو الأخطاء تزيد (يتركّب مع حارس). مفيش تجارب على السعر المعروض نفسه (الثقة أهم من الزر).
- **Effort:** M · **Impact:** 7 · **Deps:** 26 (analytics). Flag rollouts already exist.

## 19. تحليلات القيمة والإيراد — Revenue & user-savings analytics
- **Value:** عمر يشوف إيراد الاشتراك الحقيقي (InstaPay)، والتوفير اللي صفقة وفرته للمستخدمين، ومسار التحويل — من غير أرقام تسويق بالعمولة متخيلة.
- **Why hard:** أمازون اتفضّل. الإيراد الوحيد الحقيقي هو الاشتراكات + أي شراكة مستقبلية معلنة. الخروج للمتجر ≠ شراء (ميزة 12 بتثبّت).
- **Build:** لوحة Hub للقراءة فقط من جداول الدفع الموجودة (دفعة، رد، ترقية) + أحداث Analytics Engine (عرض، خروج، مراقبة، تثبيت توفير). مقاييس: MRR حقيقي، معدل التأكيد، توفير المستخدم المُثبّت، تحويل البحث→مراقبة. كل رقم مؤرّخ ومصدره ظاهر. صفر «إيراد متوقع من أمازون».
- **Effort:** M · **Impact:** 7 · **Deps:** 26, 12 (for confirmed savings). Payments already in D1.

## 20. احتفاظ الأفواج — Cohort retention
- **Value:** «الناس اللي سجلوا في أسبوع الجمعة البيضاء، كام منهم لسه بيراقبوا بعد 4 أسابيع؟»
- **Why hard:** تعريف الأفواج بحساسية الخصوصية؛ أحداث ناقصة؛ عينات صغيرة في البداية لازم تتعرض بأمانة.
- **Build:** فوج أسبوعي من أسبوع أول جلسة (معرّف مجهّل في Analytics Engine، مش بريد). احتفاظ: فتح، بحث، مراقبة، عودة بعد 1/7/28 يوم. لوحة Hub. نرفض التفصيل لو الفوج أقل من 30 (نعرض «عينة صغيرة»). مفيش تتبّع عبر مواقع تانية، مفيش بيع بيانات.
- **Effort:** M · **Impact:** 7 · **Deps:** 26.

## 21. تراجع بنقرة لأي نشر — One-click rollback of any deploy
- **Value:** من الـ Hub، عمر يرجع الموقع أو الـ API أو تحديث OTA لنسخة سابقة مؤكدة، في دقيقة، مع سجل مين رجّع إيه.
- **Why hard:** دلوقتي: حارس بيرجع **علم**. OTA عنده `publish-ota.mjs --rollback` (للنسخة المدمجة بس). مفيش كتالوج نُسخ موحّد لـ Pages وWorker من الـ Hub.
- **Build:** بعد كل نشر ناجح، سكربتات `deploy/pages` و`deploy/edge` و`deploy/mobile` تكتب صفّا في `deploys` (السطح، المعرّف، git SHA، الوقت، مؤكد/فشل). الـ Hub يعرض آخر ~20. نقرة تراجع: Pages عبر ربط نشر سابق (`wrangler pages deployment`) ، Worker عبر `wrangler rollback` / نسخ الإصدارات، OTA عبر قناة rollback الموجودة. معاينة قبل التنفيذ (زيارة / صحة). العقل يقدر يقترح تراجع؛ التنفيذ لأعلام guarded تلقائي، ولباقي النُسخ بأمر مالك عبر ناقل الأوامر (ميزة 16). كل تراجع في سجل التدقيق.
- **Effort:** M · **Impact:** 9 · **Deps:** 16 (so the action cannot hang); wrangler account permissions already used by deploy scripts.

## 22. سوق الوكلاء — Sandboxed agent marketplace
- **Value:** عمر يفعّل وكلاء إضافية (مراجعات جودة، صيّاد كوبونات من المجتمع، ملخّص موسم) من كتالوج داخلي، كل واحد بصلاحيات واضحة وسقف واضح.
- **Why hard:** تشغيل وكيل طرف تاني على نفس الـ Worker من غير خلط صلاحيات أو نفاد الميزانية أو كتابة غير مأمونة.
- **Build:** مش متجر عام في الموجة الأولى — كتالوج **داخلي** يوقّعه المشروع: كل وكيل = وحدة `systems/` ببيان (أذونات: read_catalog / propose_flag / notify_owner…، سقف يومي، العلم). العقل يحطهم في الدورة زي الأنظمة الحالية. «سوق» في الـ Hub: تشغيل/إيقاف، صلاحيات، سجل تشغيل، زر إزالة. وكلاء المجتمع لاحقًا وفقط كاقتراحات (مش تنفيذ) لحد ما الصندوق يثبت. فلوس/حظر/مسح تفضل بره القائمة البيضاء.
- **Effort:** L · **Impact:** 7 · **Deps:** 16, systems registry (live). Wave 3 / 6–12 months.

## 23. البحث الدلالي على الحافة — Edge vector search (Vectorize)
- **Value:** «سماعات عزلة زي سوني دي بس أرخص» تشتغل في أجزاء من الثانية على الـ API، حتى لو المستخدم ما نزّلش 118 MB في المتصفح.
- **Why hard:** فهرس e5 في المتصفح موجود؛ التوائم ثابتة. `embeddings.ts` + الهجرة 0011 مكتوبين ومش متسجلين. Vectorize محتاج صلاحية توكن. المطابقة الغلط أسوأ من مفيش.
- **Build:** تشغيل `registerEmbeddings` + منح صلاحية Vectorize. الصندوق/الـ hunter يحسب المتجهات (bge-m3 أو نفس e5) دفعة مهذبة، والـ Worker يخزّن ويخدم. `/api/v5/search?mode=semantic` يدمج FTS + المتجه + حرس التوائم (ماركة، موديل، سعة). المراجعة البشرية في الـ Hub للأزواج منخفضة الثقة (مخطط v5). الميزانية: دفعات ≤50 زي الكود الحالي. المتصفح يفضل يشتغل أوفلاين من غير ما يعتمد على ده.
- **Effort:** M · **Impact:** 9 · **Deps:** Omar enables Vectorize on the API token. Unlocks 2 and 24–25.

## 24. فهم البحث بالفرانكو والعامية — Franco-Arab / dialect query understanding
- **Value:** «ay7aga 7lwa f smaa3at» أو «عايز لاب يهز اللعبة بميزانية 30» توصل للمنتجات الصح.
- **Why hard:** المرادفات الحالية (ايفون→iphone) ضيقة؛ الفرانكو والأرقام المختلطة والنية (ميزانية، استخدام) أوسع بكتير من FTS.
- **Build:** طبقة فهم استعلام في Worker: تطبيع فرانكو (7→ح، 3→ع، 2→ء…) + قاموس عامية + استخراج قيود (فئة، ميزانية، سعة، «زي المنتج X»). القواعد أولاً (رخيص، قابل للاختبار، من غير ذكاء اصطناعي). Workers AI احتياطي فقط للاستعلامات الطويلة، بكاش KV، وما يلمسش السعر إلا من الكتالوج. يتوصل مع 23 للمعنى. اختبارات على مجموعة استعلامات مصرية حقيقية من تيلمتري البحث (مجهّلة).
- **Effort:** M · **Impact:** 7 · **Deps:** search logs via 26; better with 23.

## 25. تخصيص على الحافة بخصوصية — Privacy-first edge personalization
- **Value:** الصفحة الرئيسية والترتيب يختلفوا حسب اهتمام الجهاز، من غير كوكيز طرف تالت ومن غير ملف شخصي قابل للبيع.
- **Why hard:** «اختارنا لك» دلوقتي على الجهاز. التخصيص على الحافة محتاج هوية ثابتة مجهّلة، وميزانية كتابة، وما يسرّبش اهتمامات عبر المستخدمين.
- **Build:** معرّف تثبيت موجود أصلًا للـ rollout. على الحافة: ملخص اهتمامات مضغوط في KV أو DO (فئات/علامات بأوزان، من غير صفحات فردية) يتنقل من الجهاز عند الموافقة. الترتيب يعيد استخدام `scoreForUser` (`catalog/smart.ts`) على الـ Worker لزوّار مش مسجّلين كمان (النسخة المخفاة). زر «امحي اهتماماتي». مفيش إعلان سلوكي، مفيش مشاركة عبر المواقع.
- **Effort:** M · **Impact:** 8 · **Deps:** 23 (optional), 26, existing on-device interests.

## 26. إحصاءات خصوصية أولًا — Privacy-first analytics
- **Value:** نعرف إيه بيتعطل وإيه بينجح، من غير كوكيز تتبع ومن غير ما نبيع بيانات — والأهم: ده المفتاح لتجارب أ/ب والأفواج والإيراد.
- **Why hard:** الفكرة اتأجّلت في `docs/oss-integrations.md` لأن توكن Cloudflare الحالي يقدر يعرض وما يقدرش ينشئ موقع Web Analytics، وAnalytics Engine محتاج تفعيل مجاني مرة واحدة. القياس كمان لازم يعيش خارج حصة كتابة D1.
- **Build:** (1) تفعيل Cloudflare Web Analytics (من غير كوكيز، مجاني) على `safqaeg.pages.dev` — نقرة واحدة في لوحة Cloudflare. (2) تفعيل Analytics Engine وربط `OBS` (الكود جاهز، السطر متعليق في `wrangler.toml`). أحداث من الموقع/التطبيق: page, search, watch, clickout, error — blobs = سطح/مسار/فئة، بدون هوية مباشرة (هاش يومي اختياري). مسار القراءة: استعلام SQL من الصندوق أو Worker بتوكن، ولوحات Hub. سياسة واضحة في `/legal`. سقف 100k نقطة/يوم؛ نعيّن الأحداث عشان ما نضربش السقف.
- **Effort:** S · **Impact:** 8 · **Deps:** two free dashboard enables (Omar or whoever has CF access). Unlocker for 18, 19, 20, 25.

## 27. مؤشر أسعار مصر — Egypt Price Index
- **Value:** تقرير شهري قابل للمشاركة: «الإلكترونيات في مصر نزلت/طلعت X٪»، يخلّي صفقة مرجع مش مجرد موقع عروض.
- **Why hard:** تعديل الجودة (آيفون 15 مش 16)، تحيز التغطية (المتاجر اللي بتسمح لـ SafqaBot)، وعيّنة لسه قصيرة (التاريخ يبدأ نوفمبر 2026).
- **Build:** يوميًا: وسيط سعر لكل فئة (سلة ثابتة من منتجات لها تاريخ ≥ N نقطة، مثبتة بالموديل/السعة). مؤشر مرجح يتنشر كصفحة `/index` + كارت صورة (نفس بنية كروت المشاركة) + JSON عام. الشريط يوضح التغطية («من N منتج عبر M متجر نقدر نقرأها بصدق»). أول شهر يتعلم «تاريخ قصير». مفيش مقارنة مع مؤشرات رسمية إلا كرابط، ومش بنقلّد أرقام الجهاز المركزي.
- **Effort:** M · **Impact:** 9 · **Deps:** history depth; 26 optional. Brand-defining. Scaffolding can start earlier; first honest monthly report needs a longer series.

## 28. رادار النفاد وعودة التوفر — Stock-out / restock radar
- **Value:** «رجع المتوفر عند 2B بنفس أقل سعر في 30 يوم» — تنبيه للمراقبين، ومش بنعرض سعر نفد كأنه قابل للشراء.
- **Why hard:** إشارات التوفر في الفيد/JSON-LD مش موحدة؛ إيجابيات/سلبيات غلط؛ وكتابات لكل تغيّر حالة.
- **Build:** تطبيع `k` (المخزون) الموجود في العروض. انتقال instock↔oos يتكتب مرة في تاريخ الحالة (blob صغير أو صف مدمج في سجل السعر). تنبيه `restock` عبر المسار الذكي، مع تمييز «رجع بسعر منخفض» (مقارنة بتاريخ السعر). بطاقة المنتج تعرض «نفد منذ» / «رجع في». الحجر (17) لو متجر حوال كل حاجة لـ OOS فجأة (مستخرج مكسر).
- **Effort:** M · **Impact:** 8 · **Deps:** ingest fields already present; 17 to avoid false mass-OOS.

## 29. نشر العروض من المجتمع — Community deal posts + reputation
- **Value:** المستخدم يزوّد عرض (رابط + سعر + لقطة)، المجتمع والوكلاء يراجعوا، والعرض الكويس يطلع في «الحار» بسرعة أكبر من الكرولر لوحده.
- **Why hard:** سبام، عروض وهمية، صور أسعار معدّلة، وإدارة سمعة. مخطط v5 (تدفق Pepper) لسه مش مبني. الاختبار التلقائي للكوبون مرفوض عن عمد (مش هنأتمت checkout).
- **Build:** `/post`: لصق رابط (نفس `/add` المحترم لـ robots) + السعر المرصود + اختياري صورة. الحالة: pending → ميزان/حارس + قواعد (السعر ضمن مدى التوأم، الصورة مش شرط). السمعة من التصويت والصحة التاريخية (XP الموجود في المجتمع). الطابور في الـ Hub. العروض المرفوضة أسبابها ظاهرة. مفيش نشر تلقائي على تيليجرام (العلم يفضل مقفول افتراضيًا).
- **Effort:** L · **Impact:** 8 · **Deps:** paste-link, moderation, autopilot ranks (live).

## 30. بوابة المتاجر الشريكة — Official partner-feed portal
- **Value:** المتجر يرفع فيد Google Merchant أو Shopify، وصفقة تحدّث الأسعار بثقة ومن غير كرولر — تغطية أعلى بما يسمح به robots.
- **Why hard:** تسجيل ذاتي، مصادقة، جودة الفيد، متاجر خبيثة، وحدود كتابة D1 عند الرفع الكبير (درس 25 نوفمبر).
- **Build:** نطاق فرعي أو مسار Hub «للشركاء»: تسجيل (يد مراجعة عمر)، مفتاح API، مواصفات الفيد (Merchant XML/TSV أو Shopify). نفس مسار `/api/v5/hunter/batch` مع `src=partner` وفرق الهاش (بس التغييرات هي اللي تتكتب). لوحة للمتجر: منتجات مرفوضة، حداثة، درجة ثقة. عقد: المتجر مسؤول عن دقة السعر. El Araby والمتاجر اللي بترفض البوت يتشجعوا على الفيد (من غير ما نلف على الحظر). دفعات مهذبة تحت حارس الـ 55k.
- **Effort:** L · **Impact:** 8 · **Deps:** hunter batch + write budget (live). Owner approval for each new partner.

---

# Build waves

Grouped by impact ÷ effort, what they unlock, and what the data can honestly support now. Dates are indicative from 1 Dec 2026 (Africa/Cairo).

## Wave 1 — Trust, control, unlockers (now → mid-January 2027)

Ship these first. They fix owner pain, protect users during year-end sales, and unlock later work. **Season mode is time-critical** (year-end window starts 24 Dec 2026).

| # | Feature | Effort | Impact | Why this wave |
|---|---|---|---|---|
| 16 | Instant Hub command bus | M | 9 | Commands hang today; everything else in the Hub rides on this |
| 21 | One-click rollback of any deploy | M | 9 | Safety net before more shipping |
| 26 | Privacy-first analytics | S | 8 | Unlocker for A/B, cohorts, revenue, personalization. Needs two free CF toggles |
| 17 | Anomaly autopilot v2 (quarantine) | M | 9 | Stops bad prices reaching users |
| 4 | Fake-discount radar v2 | M | 9 | Year-end sales will be noisy |
| 10 | Full season mode | M | 9 | Year-end is weeks away; Ramadan ~Feb 2027 |
| 23 | Edge vector search | M | 9 | Unlocker for photo search, query understanding, personalization |
| 8 | Group watch | M | 8 | High user delight on existing watchlist |
| 13 | True offline pack | M | 8 | Also makes widgets honest when offline |
| 15 | Native barcode scan | S | 7 | Small, complete, uses existing `/api/v2/barcode` |
| 11 | Android widgets | M | 8 | Needs a small app version bump (5.4+) |

**Wave 1 owner actions:** enable Analytics Engine + Web Analytics; grant Vectorize on the API token; approve a 5.4.0 version bump when widgets/barcode/voice land in the app.

## Wave 2 — Smart user value (mid-January → March 2027, into Ramadan)

By then price history is thicker and vector/analytics are on.

| # | Feature | Effort | Impact | Why this wave |
|---|---|---|---|---|
| 1 | Calibrated price-drop prediction | L | 10 | Flagship; start training as soon as Wave 1 analytics is on, ship when intervals are honest |
| 3 | Production Egyptian voice in the app | M | 8 | After barcode camera work shares permissions/UI |
| 12 | Auto savings ledger | M | 8 | Click-out events need analytics (26) |
| 2 | Photo & receipt search | L | 9 | Needs vector search (23) |
| 6 | BNPL true-cost on the product page | M | 8 | Needs owner-reviewed fee tables |
| 7 | Official warranty / import checker | M | 8 | Needs owner-reviewed dealer lists |
| 9 | Smart budget planner | M | 8 | Better once prediction v1 exists; v1 can use current prices |
| 5 | Basket optimizer v2 | M | 8 | Coupons live; shipping rules are curated |
| 28 | Stock-out / restock radar | M | 8 | Pairs with quarantine so mass-OOS is not trusted blindly |
| 14 | Store trust score | M | 8 | Needs v2 radar + quarantine + restock signals |
| 24 | Franco / dialect query understanding | M | 7 | Better with vector search + search-log samples |

## Wave 3 — Platform and growth (spring 2027)

| # | Feature | Effort | Impact | Why this wave |
|---|---|---|---|---|
| 18 | A/B experiments engine | M | 7 | Measurement (26) must already be trusted |
| 19 | Revenue & user-savings analytics | M | 7 | Needs confirmed ledger (12) + payments (live) |
| 20 | Cohort retention | M | 7 | Needs weeks of clean events |
| 25 | Edge personalization | M | 8 | Needs 23 + 26 and a privacy review |
| 27 | Egypt Price Index | M | 9 | Needs a longer history for an honest first monthly report; scaffolding can start earlier |
| 29 | Community deal posts + reputation | L | 8 | Moderation load; after autopilot quarantine is proven |
| 30 | Partner-feed portal | L | 8 | Policy + write-budget discipline; outreach to blocked stores (e.g. El Araby) |
| 22 | Sandboxed agent marketplace | L | 7 | After the command bus and system registry have been stable for a while |

---

# Ranked compact list (by impact, then lower effort)

| Rank | # | Feature (AR / EN) | Wave | Effort | Impact | Key dependency |
|---:|---:|---|:---:|:---:|:---:|---|
| 1 | 1 | توقّع انخفاض السعر بثقة / Calibrated price-drop prediction | 2 | L | 10 | History depth |
| 2 | 16 | ناقل أوامر الـ Hub الفوري / Instant Hub command bus | 1 | M | 9 | Durable Object |
| 3 | 21 | تراجع بنقرة لأي نشر / One-click deploy rollback | 1 | M | 9 | Command bus |
| 4 | 17 | طيار الشذوذ التلقائي ٢ / Anomaly autopilot (quarantine) | 1 | M | 9 | Brain + radar |
| 5 | 4 | رادار التخفيض الوهمي ٢ / Fake-discount radar v2 | 1 | M | 9 | Twins + history |
| 6 | 10 | وضع المواسم الكامل / Full season mode | 1 | M | 9 | Radar v2 (filter) |
| 7 | 23 | البحث الدلالي على الحافة / Edge vector search | 1 | M | 9 | Vectorize permission |
| 8 | 2 | البحث بالصورة والإيصال / Photo & receipt search | 2 | L | 9 | Vector search |
| 9 | 27 | مؤشر أسعار مصر / Egypt Price Index | 3 | M | 9 | Longer history |
| 10 | 26 | إحصاءات خصوصية أولًا / Privacy-first analytics | 1 | S | 8 | CF dashboard toggles |
| 11 | 8 | المراقبة الجماعية / Group watch | 1 | M | 8 | Watchlist |
| 12 | 13 | حزمة العمل أوفلاين / True offline pack | 1 | M | 8 | — |
| 13 | 11 | ودجات الشاشة / Android widgets | 1 | M | 8 | App 5.4+ |
| 14 | 3 | البحث الصوتي المصري / Production Arabic voice | 2 | M | 8 | Intent package |
| 15 | 12 | دفتر التوفير التلقائي / Auto savings ledger | 2 | M | 8 | Analytics |
| 16 | 6 | تكلفة القسط الحقيقية / BNPL true-cost on PDP | 2 | M | 8 | Owner fee tables |
| 17 | 7 | فاحص الضمان والاستيراد / Warranty & import checker | 2 | M | 8 | Owner dealer lists |
| 18 | 9 | مخطّط الميزانية الذكي / Smart budget planner | 2 | M | 8 | Prediction (better) |
| 19 | 5 | محسّن السلة الذكي ٢ / Basket optimizer v2 | 2 | M | 8 | Coupons + rules |
| 20 | 28 | رادار النفاد وعودة التوفر / Restock radar | 2 | M | 8 | Quarantine |
| 21 | 14 | درجة ثقة المتجر / Store trust score | 2 | M | 8 | 4 + 17 + 28 |
| 22 | 25 | تخصيص على الحافة / Edge personalization | 3 | M | 8 | Vector + analytics |
| 23 | 29 | نشر العروض من المجتمع / Community deal posts | 3 | L | 8 | Moderation |
| 24 | 30 | بوابة المتاجر الشريكة / Partner-feed portal | 3 | L | 8 | Write budget + approval |
| 25 | 15 | مسح الباركود الأصلي / Native barcode | 1 | S | 7 | — |
| 26 | 24 | فهم الفرانكو والعامية / Franco-dialect queries | 2 | M | 7 | Search logs + vector |
| 27 | 18 | محرّك التجارب أ/ب / A/B experiments | 3 | M | 7 | Analytics |
| 28 | 19 | تحليلات القيمة والإيراد / Revenue & savings analytics | 3 | M | 7 | Ledger + payments |
| 29 | 20 | احتفاظ الأفواج / Cohort retention | 3 | M | 7 | Analytics |
| 30 | 22 | سوق الوكلاء / Agent marketplace | 3 | L | 7 | Command bus + registry |

---

# Notes for the next builders

- **Start Wave 1 with 16 (Hub bus) + 26 (analytics enables) + 21 (rollback).** They shrink risk for everything that follows.
- **Do not wait for a full year of history** to design #1; wait to *publish confident numbers*. Thin data ⇒ wide intervals and a clear «تقدير مبكر» label.
- **Never** turn UPCitemdb, unofficial dealer blogs, or checkout pages into a source of truth. Public official pages, owner-reviewed tables, our own history, and community votes are the allowed inputs.
- Deferred on purpose (still worth a later pass, not in the 30): iOS (paid Apple developer account — Omar’s decision), native FCM/APNs (ntfy covers opt-in push), visual-regression CI, Hub brain screen in the native Hub app, GitHub repo showcase, Crawlee/Playwright for JS-only stores (only with honest UA + robots + delay), email digest (no opted-in sender yet).
- This file is a plan, not a promise of dates. Effort sizes assume one focused builder on a healthy token budget.
- A longer, KPI-backed upgrade plan that folds these 30 features into UX, performance, coverage, trust, agents, app, Hub, SEO, security, reliability, accessibility, monetization and ops lives in `docs/upgrade-plan.md`.
- That plan also covers a Telegram-like community (honest E2E limits), Discussions, offline Hub AI, an agent council, events, badges/uploads, motion/sound, and a path to 30 stores from allowed sources only.
