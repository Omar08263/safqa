// Safqa Hub — «🚪 البوابة والحارس»: THE single, unified, all-in-one Gate Control Center.
// Replaces all 6 legacy duplicate gate sections (gate, gate3, named, access-codes, codes, quick).
import { play } from './asmr.js';
import { cairoTime, fetchLiveSync, saveLiveControls, setSyncState } from './hub-sync-client.js?v=1';

const HOURS_AR = { 1: 'ساعة', 6: '6 ساعات', 24: '24 ساعة (يوم)', 72: '3 أيام', 168: '7 أيام' };
const LEVELS = [
  { id: 'relaxed', ar: 'سهل', hint: 'أغلب الزوار يدخلوا بسلاسة والتحدي للمشتبه فيهم فقط' },
  { id: 'normal', ar: 'عادي (مُقترح)', hint: 'توازن مثالي بين السهولة والأمان' },
  { id: 'strict', ar: 'صعب', hint: 'يتطلب نجاح Turnstile والتحقق الكامل قبل أي تحدي' },
];
const TS_MODES = [
  { id: 'auto', ar: 'تلقائي (السيرفر)' },
  { id: 'off', ar: 'مقفول' },
  { id: 'monitor', ar: 'مراقبة فقط' },
  { id: 'enforce', ar: 'إجباري (يمنع الفاشل)' },
];
// 3D Named Invite themes — IDs must match apps/web/src/features/invite-3d/themes.ts exactly.
const INVITE_3D_THEMES = [
  { id: 'royal-gold', ar: '👑 بوابة الذهب الملكي' },
  { id: 'celestial-sapphire', ar: '🌌 خزنة النجوم السماوية' },
  { id: 'imperial-emerald', ar: '💚 الختم الإمبراطوري الزمردي' },
  { id: 'phoenix-ember', ar: '🔥 نهضة العنقاء الذهبية' },
];
const INVITE_3D_DEFAULTS = { enabled: true, themeMode: 'random', cloudsAndRays: true, allowThemeSwitch: true, finaleIntensity: 'cinematic', customSubtitle: '' };

const PROVIDERS = [
  { id: 'auto', ar: 'تلقائي (الأفضل)', hint: 'DeepSeek أولاً، ثم Workers AI المجاني، ثم القواعد المحلية' },
  { id: 'deepseek', ar: 'DeepSeek', hint: 'يستخدم مفتاح DeepSeek مع تحويل تلقائي للاحتياطي عند الحد' },
  { id: 'workers', ar: 'Workers AI (مجاني)', hint: 'ذكاء Cloudflare المدمج بدون أي تكلفة إضافية' },
];

export function renderGateCenter({ api, post, esc, toast }) {
  let activeTab = 'controls';

  return async function mount(v, initialTab) {
    if (initialTab && ['controls', 'invites', 'guard', 'games'].includes(initialTab)) {
      activeTab = initialTab;
    }

    const safe = (p, fb) => p.catch(() => fb);
    const num = (n) => `<bdi class="num">${Number(n ?? 0).toLocaleString('en-US')}</bdi>`;
    const when = (t) => {
      if (!t) return '—';
      try {
        const ms = typeof t === 'number' && t < 1e12 ? t * 1000 : t;
        return new Date(ms).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' });
      } catch { return '—'; }
    };
    const copyText = (text) => {
      const done = () => toast('📋 تم النسخ');
      const fallback = () => {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand('copy');
          ta.remove();
          ok ? done() : toast('⚠️ تعذر النسخ تلقائياً');
        } catch { toast('⚠️ تعذر النسخ تلقائياً'); }
      };
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(fallback);
      } else {
        fallback();
      }
    };

    let G, G3, I, W, AC, AB, SYNC, SHIELD, PROMO, NAMED;
    let freshLinks = [];
    let loadErrors = [];
    let gateLoaded = false;
    let gate3Loaded = false;

    const load = async () => {
      loadErrors = [];
      gateLoaded = false;
      gate3Loaded = false;
      const safe = (p, fb, name) => p.catch(() => {
        if (name) loadErrors.push(name);
        return fb;
      });
      const gateP = api('/api/v2/admin/gate').then((r) => { gateLoaded = true; return r; });
      const gate3P = api('/api/v2/admin/gate3').then((r) => { gate3Loaded = true; return r; });
      [G, G3, I, W, AC, AB, SYNC, SHIELD, PROMO, NAMED] = await Promise.all([
        safe(gateP, { cfg: { enabled: true, provider: 'auto', deepseekCap: 500, dailyCap: 15, passScore: 7, needWins: 2, codeTtlHours: 24, persona: '' }, deepseek: {}, stats: { today: {}, days: [] }, codes: [] }, 'البوابة'),
        safe(gate3P, { cfg: { fastPass: false, level: 'normal', sessionHours: 24, memberQuota: 3, inviteUses: 5, inviteDays: 7, waitlist: true, tsMode: 'auto', sessEpoch: 0 }, envTsMode: 'monitor', days: [], ts: {}, tsAdvice: '' }, 'إعدادات الجلسة والأمان'),
        safe(api('/api/v2/admin/invites'), { invites: [], topInviters: [] }, 'الدعوات'),
        safe(api('/api/v2/admin/waitlist'), { counts: [], emailReady: false }, 'قائمة الانتظار'),
        safe(api('/api/v2/admin/access-codes'), { codes: [] }, 'أكواد الدخول'),
        safe(api('/api/v2/admin/abuse'), { flags: [] }, 'حالات الاشتباه'),
        safe(fetchLiveSync(api, true), { syncVersion: 1, configHash: '—', updatedAt: null, controls: { guardGamesEnabled: true, priceChallengeTolerancePct: 18, fastPassLockedOff: true } }, 'المزامنة الحية'),
        safe(api('/api/v2/admin/shield'), { bans: [], events: [], appeals: [] }, 'الدرع'),
        safe(api('/api/v2/admin/codes'), { items: [] }, 'أكواد الباقات'),
        safe(api('/api/v2/admin/invites/named'), { invites: [] }, 'الدعوات بالاسم'),
      ]);
    };

    const saveGate = async (patch, msg = '✅ تم حفظ إعدادات البوابة ومزامنتها') => {
      if (!gateLoaded) {
        play('no');
        toast('⚠️ تعذر تحميل إعدادات البوابة — حدّث الصفحة قبل الحفظ');
        return;
      }
      try {
        await post('/api/v2/admin/gate', { ...G.cfg, ...patch });
        play('ok'); toast(msg);
        await load(); draw();
      } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
    };

    const saveGate3 = async (patch, msg = '✅ تم الحفظ والمزامنة الفورية') => {
      if (!gate3Loaded) {
        play('no');
        toast('⚠️ تعذر تحميل إعدادات الجلسة — حدّث الصفحة قبل الحفظ');
        return;
      }
      try {
        await post('/api/v2/admin/gate3', { ...G3.cfg, ...patch, fastPass: false });
        play('ok'); toast(msg);
        await load(); draw();
      } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
    };

    const draw = () => {
      const c = G.cfg || {};
      const c3 = G3.cfg || {};
      const today = G.stats?.today || {};
      const syncCtrl = SYNC?.controls || { guardGamesEnabled: true, priceChallengeTolerancePct: 18 };
      const wc = Object.fromEntries((W.counts || []).map((r) => [r.status, r]));
      const nowSec = Math.floor(Date.now() / 1000);
      const activeInvites = (I.invites || []).filter((x) => !x.revoked && (!x.expires_at || Number(x.expires_at) > nowSec));
      const activeAccessCodes = (AC.codes || []).filter((x) => !x.revoked && !String(x.src || '').startsWith('invite') && (!x.expires_at || Number(x.expires_at) > nowSec));
      const abuseRaw = AB.flags || AB.items || AB.flagged || [];
      const abuseItems = abuseRaw.filter((it) => (it.level ?? 0) > 0 || (it.violations ?? 0) > 0 || Boolean(it.reason));
      const tsAdviceText = typeof G3.tsAdvice === 'string' ? G3.tsAdvice : (G3.tsAdvice?.note || '');
      const previewInviteUrl = (NAMED?.invites || []).find((x) => x.link && x.status !== 'revoked' && x.status !== 'expired')?.link || 'https://safqaeg.pages.dev/invite/SAFQA-GFXZ-DCYV-G8V9';
      const loadWarnBanner = loadErrors.length ? `
        <div class="uh-lock-banner" style="border-color:rgba(245,158,11,.45);background:rgba(245,158,11,.1);color:#fde68a;justify-content:space-between">
          <span>⚠️ تعذر تحميل بعض الأقسام: <b>${esc(loadErrors.join('، '))}</b> — تم منع الحفظ فوق البيانات الناقصة لحمايتها.</span>
          <button type="button" class="btn s" id="gcRetryLoad">🔄 إعادة المحاولة</button>
        </div>` : '';

      const hero = `
        <div class="uh-hero">
          <div class="uh-hero-head">
            <div class="uh-hero-title">
              <h2>🚪 مركز البوابة والحارس الموحّد</h2>
              ${c.enabled
                ? '<span class="pill ok">🟢 البوابة شغّالة ومحمية</span>'
                : '<span class="pill bad">🔴 البوابة متوقفة (الموقع مفتوح للكل)</span>'}
              <span class="pill mut">🔄 متزامن v${SYNC?.syncVersion ?? 1} · ${cairoTime(SYNC?.updatedAt)}</span>
            </div>
            <div class="row" style="gap:8px;align-items:center">
              <button type="button" role="switch" aria-checked="${(c.enabled) ? 'true' : 'false'}" class="switch ${c.enabled ? 'on' : ''}" id="gcMasterToggle" aria-label="تشغيل أو إيقاف البوابة"></button>
              <button class="btn s" id="gcRefresh" type="button">🔄 تحديث</button>
            </div>
          </div>
          <div class="uh-lock-banner">
            <span>🔒</span>
            <span><b>الدخول السريع المجاني (FastPass) مقفول نهائياً:</b> لا يُسمح لأي زائر بالدخول التلقائي — الدخول يتطلب حصرياً <b>كود/رابط دعوة</b> أو <b>إقناع الحارس الذكي</b> أو <b>الفوز بألعاب الحارس</b> (محمي بقاعدة Sentinel GATE-02).</span>
          </div>
          ${loadWarnBanner}
        </div>

        <div class="uh-kpis">
          <div class="uh-kpi"><div class="v">${num(today.chats)}</div><div class="l">💬 محادثات الحارس اليوم</div></div>
          <div class="uh-kpi"><div class="v">${num(today.wins)}</div><div class="l">🏆 اقتناعات/فوز اليوم</div></div>
          <div class="uh-kpi"><div class="v">${num(today.redeemed)}</div><div class="l">🎟️ دخول بالأكواد اليوم</div></div>
          <div class="uh-kpi"><div class="v">${num(activeInvites.length + activeAccessCodes.length)}</div><div class="l">🔗 دعوات وأكواد نشطة</div></div>
          <div class="uh-kpi"><div class="v">${num(wc.waiting?.n ?? wc.waiting ?? 0)}</div><div class="l">⏳ قائمة الانتظار</div></div>
          <div class="uh-kpi"><div class="v">${num(abuseItems.length)}</div><div class="l">🚨 حالات اشتباه للمراجعة</div></div>
        </div>

        <div class="uh-tabs" role="tablist">
          <button type="button" class="uh-tab ${activeTab === 'controls' ? 'on' : ''}" data-gctab="controls">⚡ التحكم الأساسي والأمان</button>
          <button type="button" class="uh-tab ${activeTab === 'invites' ? 'on' : ''}" data-gctab="invites">🎟️ الأكواد والدعوات والانتظار</button>
          <button type="button" class="uh-tab ${activeTab === 'guard' ? 'on' : ''}" data-gctab="guard">🧠 الحارس الذكي (Guard AI)</button>
          <button type="button" class="uh-tab ${activeTab === 'games' ? 'on' : ''}" data-gctab="games">🎮 ألعاب الحارس ومضاد الغش</button>
        </div>
      `;

      const invite3dCard = () => {
        const iv = { ...INVITE_3D_DEFAULTS, ...(SYNC?.invite3d || {}) };
        const themeName = iv.themeMode === 'random' ? 'عشوائي مختلف كل مرة' : (INVITE_3D_THEMES.find((t) => t.id === iv.themeMode)?.ar || iv.themeMode);
        const tog = (id, on, label, hint) => `
                <div class="uh-row-toggle">
                  <div><b>${label}</b><div class="small muted">${hint}</div></div>
                  <button type="button" class="switch ${on ? 'on' : ''}" id="${id}" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${label}"></button>
                </div>`;
        return `
          <div class="card" id="gcInvite3dCard" style="margin-top:12px;border-color:rgba(230,186,86,.4)">
            <div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
              <h3 class="cn-h2" style="margin:0">✨ تحكم الدعوات بالاسم 3D</h3>
              <div class="row" style="gap:6px;flex-wrap:wrap">
                <span class="pill ${iv.enabled ? 'ok' : 'mut'}">${iv.enabled ? 'العرض 3D شغّال' : 'وضع ثابت بدون حركة'}</span>
                <span class="pill mut">${esc(themeName)}</span>
                <span class="pill ok">Zero-D1 KV</span>
              </div>
            </div>
            <p class="small muted" style="margin-top:6px">يتحكم في صفحة <bdi dir="ltr">/invite/:code</bdi> — أي حفظ هنا بيوصل لايف لكل الزوار خلال ثواني بدون إعادة نشر.</p>
            <div class="uh-grid2" style="margin-top:8px">
              <div class="col" style="gap:6px">
                ${tog('iv3dEnabled', iv.enabled !== false, 'تفعيل العرض الـ 3D الفخم', 'لو اتقفل: كارت دعوة فاخر ثابت بدون أنيميشن')}
                ${tog('iv3dClouds', iv.cloudsAndRays !== false, 'الغيوم والأضواء الحجمية 3D', 'طبقات السحب وأشعة الضوء السينمائية')}
                ${tog('iv3dSwitch', iv.allowThemeSwitch !== false, 'إظهار زر «✨ تغيير المشهد» للزائر', 'يسمح للضيف يقلّب بين المشاهد الأربعة')}
              </div>
              <div class="col" style="gap:8px">
                <label class="small" for="iv3dTheme"><b>وضع الثيمات الـ 3D</b></label>
                <select class="gt-in" id="iv3dTheme">
                  <option value="random" ${iv.themeMode === 'random' ? 'selected' : ''}>🎲 عشوائي مختلف كل مرة</option>
                  ${INVITE_3D_THEMES.map((t) => `<option value="${t.id}" ${iv.themeMode === t.id ? 'selected' : ''}>${t.ar} (مثبّت)</option>`).join('')}
                </select>
                <label class="small" for="iv3dFinale"><b>سرعة النهاية الـ 3D</b></label>
                <select class="gt-in" id="iv3dFinale">
                  <option value="cinematic" ${iv.finaleIntensity !== 'fast' ? 'selected' : ''}>🎬 سينمائية فخمة</option>
                  <option value="fast" ${iv.finaleIntensity === 'fast' ? 'selected' : ''}>⚡ سريعة</option>
                </select>
                <label class="small" for="iv3dSubtitle"><b>رسالة ترحيب VIP مخصصة (اختياري)</b></label>
                <input class="gt-in" id="iv3dSubtitle" maxlength="160" placeholder="مثلاً: أهلاً بيك يا ضيف صفقة المميّز 👑" value="${esc(iv.customSubtitle || '')}">
                <span class="small muted">حد أقصى 160 حرف — لو فاضية بتظهر رسالة الدعوة الأصلية.</span>
              </div>
            </div>
            <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center">
              <button type="button" class="btn p" id="iv3dSave">💾 حفظ ومزامنة فورية</button>
              <a class="btn s" id="iv3dPreview" href="${esc(previewInviteUrl)}" target="_blank" rel="noopener noreferrer">👁️ معاينة دعوة 3D</a>
              <span class="small" id="iv3dStatus" role="status" aria-live="polite"></span>
            </div>
          </div>`;
      };

      let body = '';

      if (activeTab === 'controls') {
        const effTs = c3.tsMode === 'auto' ? (G3.envTsMode || 'monitor') : c3.tsMode;
        const days = G3.days || [];
        body = `
          <div class="uh-grid2">
            <div class="card">
              <h3 class="cn-h2">⏳ مدة جلسة الدخول المؤقت</h3>
              <p class="small muted">أي زائر يدخل عبر البوابة تنتهي جلسته تلقائياً بعد هذه المدة بتحقق موقّع من السيرفر (حسابك كمالك مستثنى دائماً).</p>
              <div class="uh-choices" style="margin-top:8px">
                ${Object.entries(HOURS_AR).map(([h, label]) => `<button type="button" class="uh-choice ${Number(c3.sessionHours) === Number(h) ? 'on' : ''}" data-sess="${h}">${label}</button>`).join('')}
              </div>
              <div style="margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,.08)">
                <button type="button" class="btn s" id="gcKillSessions">🚪 إنهاء كل جلسات الزوار الحالية فوراً</button>
              </div>
            </div>

            <div class="card">
              <h3 class="cn-h2">🎚️ مستوى صعوبة البوابة</h3>
              <div class="col" style="gap:8px">
                ${LEVELS.map((lv) => `<button type="button" class="uh-choice ${c3.level === lv.id ? 'on' : ''}" data-level="${lv.id}" style="text-align:right;display:block;width:100%"><b>${lv.ar}</b><br><span class="small muted">${lv.hint}</span></button>`).join('')}
              </div>
            </div>

            <div class="card">
              <h3 class="cn-h2">🛡️ التحقق البشري (Turnstile + PoW)</h3>
              <p class="small muted">الوضع الفعلي الآن: <span class="pill ok">${esc(effTs)}</span> · مع احتياطي Proof-of-Work تلقائي ضد البوتات.</p>
              <div class="uh-choices" style="margin-top:8px">
                ${TS_MODES.map((m) => `<button type="button" class="uh-choice ${c3.tsMode === m.id ? 'on' : ''}" data-ts="${m.id}">${m.ar}</button>`).join('')}
              </div>
              ${tsAdviceText ? `<p class="small muted" style="margin-top:10px">💡 ${esc(tsAdviceText)}</p>` : ''}
            </div>

            <div class="card">
              <h3 class="cn-h2">📋 قائمة الانتظار وحصص الدعوة</h3>
              <div class="uh-row-toggle">
                <div><b>تفعيل قائمة الانتظار</b><div class="small muted">السماح للزوار بتسجيل إيميلهم لطلب دعوة</div></div>
                <button type="button" role="switch" aria-checked="${(c3.waitlist) ? 'true' : 'false'}" class="switch ${c3.waitlist ? 'on' : ''}" id="gcWaitlistToggle" aria-label="تفعيل أو إيقاف قائمة الانتظار"></button>
              </div>
              <div class="row" style="gap:10px;flex-wrap:wrap;margin-top:10px">
                <label class="col small muted">حصة دعوات العضو<input class="gt-in" id="gcQuota" type="number" min="0" max="20" value="${c3.memberQuota ?? 3}" style="width:90px"></label>
                <label class="col small muted">استخدامات الرابط<input class="gt-in" id="gcInvUses" type="number" min="1" max="100" value="${c3.inviteUses ?? 5}" style="width:90px"></label>
                <label class="col small muted">صلاحية الرابط (أيام)<input class="gt-in" id="gcInvDays" type="number" min="1" max="60" value="${c3.inviteDays ?? 7}" style="width:90px"></label>
              </div>
              <button type="button" class="btn p" id="gcSaveQuotas" style="margin-top:10px">💾 حفظ الحصص</button>
            </div>
          </div>

          <div class="card" style="margin-top:12px">
            <h3 class="cn-h2">📈 إحصائيات الدخول آخر 7 أيام</h3>
            <div class="uh-table-wrap">
              <table class="uh-table">
                <thead><tr><th>اليوم</th><th>دخول بأكواد</th><th>تحدي</th><th>قائمة انتظار</th><th>دعوات أعضاء</th></tr></thead>
                <tbody>
                  ${days.length ? days.map((d) => `<tr><td>${esc(d.day)}</td><td>${num(d.redeemed)}</td><td>${num(d.fast_challenge)}</td><td>${num(d.wl_join)}</td><td>${num(d.invite_member)}</td></tr>`).join('') : '<tr><td colspan="5" class="muted">لا توجد بيانات بعد</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        `;
      } else if (activeTab === 'invites') {
        const promoItems = PROMO.items || PROMO.codes || [];
        body = `
          ${freshLinks.length ? `
            <div class="card" style="border-color:rgba(34,197,94,.45)">
              <h3 class="cn-h2">✨ الروابط والأكواد الجديدة (جاهزة للنسخ)</h3>
              ${freshLinks.map((lnk) => `<div class="uh-code-box"><span dir="ltr">${esc(lnk)}</span><button type="button" class="btn s" data-copy="${esc(lnk)}">📋 نسخ</button></div>`).join('')}
            </div>
          ` : ''}

          <div class="uh-grid2">
            <div class="card">
              <h3 class="cn-h2">💌 إنشاء دعوة بالاسم</h3>
              <p class="small muted">تُنشئ بطاقة دعوة شخصية باسم الضيف برابط مباشر.</p>
              <div class="col" style="gap:8px;margin-top:8px">
                <input class="gt-in" id="gcNamedName" placeholder="اسم الضيف (مثلاً: أحمد محمد)">
                <div class="row" style="gap:8px;flex-wrap:wrap">
                  <select class="gt-in" id="gcNamedMode"><option value="temp">مؤقتة</option><option value="perm">دائمة</option></select>
                  <select class="gt-in" id="gcNamedHours"><option value="6">6 ساعات</option><option value="24" selected>24 ساعة</option><option value="72">3 أيام</option><option value="168">7 أيام</option></select>
                  <button type="button" class="btn p" id="gcMkNamed">💌 إنشاء دعوة بالاسم</button>
                </div>
              </div>
            </div>

            <div class="card">
              <h3 class="cn-h2">🔗 إنشاء رابط دعوة عام</h3>
              <p class="small muted">رابط متعدد الاستخدامات لفريق أو مجموعة.</p>
              <div class="col" style="gap:8px;margin-top:8px">
                <input class="gt-in" id="gcInvLabel" placeholder="الوصف (مثلاً: دعوة أصدقاء)">
                <div class="row" style="gap:8px;flex-wrap:wrap">
                  <input class="gt-in" id="gcInvMax" type="number" min="1" max="500" value="${c3.inviteUses ?? 5}" style="width:90px" title="عدد الاستخدامات">
                  <input class="gt-in" id="gcInvD" type="number" min="1" max="90" value="${c3.inviteDays ?? 7}" style="width:90px" title="الأيام">
                  <button type="button" class="btn p" id="gcMkInvite">🔗 إنشاء رابط</button>
                </div>
              </div>
            </div>

            <div class="card">
              <h3 class="cn-h2">🎟️ توليد أكواد دخول فورية</h3>
              <p class="small muted">أكواد قصيرة للدخول المباشر عبر بوابة الكود.</p>
              <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px">
                <input class="gt-in" id="gcCodeLabel" placeholder="ملاحظة (اختياري)" style="flex:1;min-width:130px">
                <select class="gt-in" id="gcCodeHours"><option value="1d">24 ساعة</option><option value="3d">3 أيام</option><option value="1w">7 أيام</option><option value="1mo">30 يوم</option><option value="90d">90 يوم (الحد الأقصى)</option></select>
                <button type="button" class="btn p" id="gcMkAccessCode">🎟️ إصدار كود</button>
              </div>
              <div class="row" style="gap:8px;margin-top:10px">
                <button type="button" class="btn s" id="gcMkGateCodes">+ إصدار 3 أكواد بوابة سريعة</button>
              </div>
            </div>

            <div class="card">
              <h3 class="cn-h2">⏳ دعوة دفعة من قائمة الانتظار</h3>
              <p class="small muted">منتظرين الآن: <b>${num(wc.waiting?.n ?? wc.waiting ?? 0)}</b> · تم دعوتهم: <b>${num(wc.invited?.n ?? wc.invited ?? 0)}</b></p>
              <div class="row" style="gap:8px;margin-top:8px">
                <input class="gt-in" id="gcWlN" type="number" min="1" max="20" value="5" style="width:80px">
                <button type="button" class="btn p" id="gcWlInvite">📨 دعوة من الانتظار</button>
              </div>
            </div>
          </div>

          ${invite3dCard()}

          <div class="card" style="margin-top:12px">
            <h3 class="cn-h2">📋 كل الروابط والأكواد النشطة (${activeInvites.length + activeAccessCodes.length + (G.codes || []).length + promoItems.length})</h3>
            <div class="uh-table-wrap">
              <table class="uh-table">
                <thead><tr><th>النوع</th><th>الوصف / الكود</th><th>الاستخدام</th><th>ينتهي</th><th>إجراء</th></tr></thead>
                <tbody>
                  ${activeInvites.map((inv) => {
                    const isFull = inv.max_uses != null && Number(inv.uses) >= Number(inv.max_uses);
                    return `<tr><td><span class="pill ${isFull ? 'warn' : 'ok'}">${isFull ? 'مكتمل' : 'رابط دعوة'}</span></td><td>${esc(inv.label || inv.prefix || inv.id)}</td><td>${num(inv.uses)} / ${num(inv.max_uses)}</td><td>${when(inv.expires_at)}</td><td><button type="button" class="btn s" data-rev-inv="${esc(inv.id)}">إلغاء</button></td></tr>`;
                  }).join('')}
                  ${activeAccessCodes.map((ac) => `<tr><td><span class="pill info">كود دخول</span></td><td><bdi dir="ltr">${esc(ac.prefix || ac.code || ac.id)}</bdi> ${esc(ac.label || '')}</td><td>${num(ac.uses)}</td><td>${ac.expires_at ? when(ac.expires_at) : 'دائم'}</td><td><button type="button" class="btn s" data-rev-ac="${esc(ac.id)}">إلغاء</button></td></tr>`).join('')}
                  ${(G.codes || []).map((gc) => `<tr><td><span class="pill mut">كود بوابة</span></td><td><bdi dir="ltr">${esc(gc.prefix)}</bdi></td><td>${esc(gc.src)}</td><td>${num(gc.hoursLeft)} ساعة</td><td><button type="button" class="btn s" data-rev-gc="${esc(gc.id)}">إلغاء</button></td></tr>`).join('')}
                  ${promoItems.map((pc) => {
                    const pDesc = pc.kind === 'percent' ? `${pc.value}%` : pc.kind === 'fixed' ? `${pc.value} ج` : `${pc.upgrade_tier || ''} ${pc.upgrade_days || ''}ي`;
                    return `<tr><td><span class="pill warn">كود باقة</span></td><td><bdi dir="ltr">${esc(pc.code)}</bdi> (${esc(pDesc)})</td><td>${num(pc.uses)} / ${pc.max_uses != null ? num(pc.max_uses) : '∞'}</td><td>${when(pc.expires_at)}</td><td><button type="button" class="btn s" data-href="#/commerce-center">إدارة</button></td></tr>`;
                  }).join('')}
                  ${!(activeInvites.length + activeAccessCodes.length + (G.codes || []).length + promoItems.length) ? '<tr><td colspan="5" class="muted">لا توجد أكواد أو روابط نشطة دلوقتي</td></tr>' : ''}
                </tbody>
              </table>
            </div>
          </div>
        `;
      } else if (activeTab === 'guard') {
        const d = G.deepseek || {};
        const dsBar = c.deepseekCap ? Math.min(100, Math.round(((d.used ?? 0) / c.deepseekCap) * 100)) : 0;
        body = `
          <div class="uh-grid2">
            <div class="card">
              <h3 class="cn-h2">🧠 مصدر ذكاء الحارس</h3>
              <div class="col" style="gap:8px">
                ${PROVIDERS.map((p) => `<label class="cn-chip" style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;text-align:right;cursor:pointer"><input type="radio" name="gcProvider" value="${p.id}" ${c.provider === p.id ? 'checked' : ''}><span><b>${esc(p.ar)}</b><br><span class="small muted">${esc(p.hint)}</span></span></label>`).join('')}
              </div>
              <div style="margin-top:12px;padding:10px;border-radius:10px;background:rgba(0,0,0,.18)">
                ${d.linked
                  ? `<div class="row" style="gap:6px;flex-wrap:wrap"><span class="pill ok">🐋 DeepSeek مربوط</span><span class="pill mut" dir="ltr">${esc(d.model || '')}</span></div>
                     <p class="small muted" style="margin:6px 0">استهلاك اليوم: <b>${num(d.used)}</b> من <b>${num(c.deepseekCap)}</b> (${dsBar}%)</p>
                     <div style="height:7px;border-radius:99px;background:rgba(230,186,86,.16);overflow:hidden"><div style="height:100%;width:${dsBar}%;background:linear-gradient(90deg,#e6ba56,#f5d98a)"></div></div>`
                  : '<p class="small muted">مفيش مفتاح DeepSeek متفعّل دلوقتي — الحارس يعتمد على Workers AI المجاني تلقائياً.</p>'}
                <label class="small muted" style="display:block;margin-top:10px">الحد اليومي لـ DeepSeek:
                  <input class="gt-in" id="gcDsCap" type="number" min="1" max="100000" value="${c.deepseekCap ?? 500}" style="width:110px;margin-inline-start:6px">
                </label>
              </div>
            </div>

            <div class="card">
              <h3 class="cn-h2">⚖️ قواعد الاقتناع والكود</h3>
              <div class="col" style="gap:10px">
                <label class="row" style="justify-content:space-between;align-items:center"><span class="small muted">رسايل لكل شبكة يومياً</span><input class="gt-in" id="gcDailyCap" type="number" min="1" max="50" value="${c.dailyCap ?? 15}" style="width:90px"></label>
                <label class="row" style="justify-content:space-between;align-items:center"><span class="small muted">حد الحكم (5 أسهل — 9 أصعب)</span><input class="gt-in" id="gcPassScore" type="number" min="5" max="9" value="${c.passScore ?? 7}" style="width:90px"></label>
                <label class="row" style="justify-content:space-between;align-items:center"><span class="small muted">مرات الاقتناع المطلوبة</span><input class="gt-in" id="gcNeedWins" type="number" min="1" max="5" value="${c.needWins ?? 2}" style="width:90px"></label>
                <label class="row" style="justify-content:space-between;align-items:center"><span class="small muted">صلاحية كود الزائر (ساعات)</span><input class="gt-in" id="gcCodeTtl" type="number" min="1" max="168" value="${c.codeTtlHours ?? 24}" style="width:90px"></label>
              </div>
            </div>
          </div>

          <div class="card" style="margin-top:12px">
            <h3 class="cn-h2">🗣️ شخصية وتوجيه الحارس (Persona)</h3>
            <textarea class="gt-in" id="gcPersona" rows="5" style="width:100%;font-family:inherit">${esc(c.persona ?? G.personaDefault ?? '')}</textarea>
            <div class="row" style="gap:8px;margin-top:10px">
              <button type="button" class="btn p" id="gcSaveGuard">💾 حفظ إعدادات الحارس والمزامنة</button>
              <button type="button" class="btn s" id="gcResetPersona">↩️ استعادة الشخصية الافتراضية</button>
            </div>
          </div>
        `;
      } else if (activeTab === 'games') {
        const banned = SHIELD.bans || SHIELD.banned || [];
        body = `
          <div class="uh-grid2">
            <div class="card">
              <h3 class="cn-h2">🎮 التحكم المباشر بألعاب الحارس (Zero-D1 KV)</h3>
              <div class="uh-row-toggle">
                <div><b>تفعيل ألعاب الحارس في البوابة</b><div class="small muted">تحدي السعر + عجلة الحارس + الفزورة</div></div>
                <button type="button" role="switch" aria-checked="${(syncCtrl.guardGamesEnabled !== false) ? 'true' : 'false'}" class="switch ${syncCtrl.guardGamesEnabled !== false ? 'on' : ''}" id="gcGamesToggle" aria-label="تفعيل أو إيقاف ألعاب البوابة"></button>
              </div>
              <div class="uh-row-toggle">
                <div><b>نسبة السماح في تحدي السعر (±%)</b><div class="small muted">الافتراضي ±18% لفرصة فوز عادلة</div></div>
                <div class="row" style="gap:6px;align-items:center">
                  <input class="gt-in" id="gcTolPct" type="number" min="5" max="35" value="${syncCtrl.priceChallengeTolerancePct ?? 18}" style="width:72px">
                  <button type="button" class="btn s" id="gcSaveTol">حفظ</button>
                </div>
              </div>
              <div style="margin-top:10px;padding:10px;border-radius:10px;background:rgba(34,197,94,.08);border:1px solid rgba(34,197,94,.25)" class="small">
                🛡️ <b>مضاد الغش نشط:</b> جميع جولات العجلة والفزورة وتحدي السعر محمية بتوقيع HMAC + Nonce أحادي الاستخدام في KV لمنع التكرار أو التلاعب.
              </div>
            </div>

            <div class="card">
              <h3 class="cn-h2">🛡️ الدرع الحي وحالات الاشتباه (${abuseItems.length})</h3>
              <p class="small muted">محظورين مؤقتاً بالدرع: <b>${num(banned.length)}</b></p>
              ${abuseItems.length ? abuseItems.slice(0, 12).map((it) => {
                const fp = it.fp_hash || it.fp || '';
                const ip = it.ip_hash || it.ip || '';
                const label = (fp || ip || it.id || '—').slice(0, 18);
                return `
                <div class="uh-row-toggle">
                  <div class="small"><b><bdi dir="ltr">${esc(label)}</bdi></b> ${it.level ? `<span class="pill warn">مستوى ${num(it.level)}</span>` : ''} ${it.violations ? `<span class="pill mut">${num(it.violations)} مخالفة</span>` : ''}<div class="muted">${esc(it.reason || it.note || 'محاولة متكررة')}</div></div>
                  <div class="row" style="gap:6px">
                    <button type="button" class="btn s" data-ab-act="clear" data-fp="${esc(fp)}" data-ip="${esc(ip)}">✅ تبرئة</button>
                    <button type="button" class="btn s" data-ab-act="ban" data-fp="${esc(fp)}" data-ip="${esc(ip)}">🚫 حظر</button>
                  </div>
                </div>`;
              }).join('') : '<p class="small muted">✨ لا توجد حالات غش أو اشتباه معلّقة دلوقتي.</p>'}
            </div>
          </div>
        `;
      }

      v.innerHTML = hero + body;

      // Wire common events
      v.querySelector('#gcMasterToggle')?.addEventListener('click', () => {
        const next = !c.enabled;
        if (!next && !confirm('إيقاف البوابة سيفتح الموقع لجميع الزوار فوراً. هل أنت متأكد؟')) return;
        saveGate({ enabled: next }, next ? '▶️ تم تشغيل البوابة ومزامنتها' : '⏸️ تم إيقاف البوابة مؤقتاً');
      });
      v.querySelector('#gcRefresh')?.addEventListener('click', async () => { await load(); draw(); toast('🔄 تم التحديث'); });
      v.querySelector('#gcRetryLoad')?.addEventListener('click', async () => { await load(); draw(); toast(loadErrors.length ? '⚠️ ما زالت بعض الأقسام غير متاحة' : '✅ تم تحديث كل الأقسام'); });
      v.querySelectorAll('[data-gctab]').forEach((b) => b.addEventListener('click', () => { activeTab = b.dataset.gctab; play('tap'); draw(); }));
      v.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => copyText(b.dataset.copy)));

      // Tab 1 events
      v.querySelectorAll('[data-sess]').forEach((b) => b.addEventListener('click', () => saveGate3({ sessionHours: Number(b.dataset.sess) })));
      v.querySelectorAll('[data-level]').forEach((b) => b.addEventListener('click', () => saveGate3({ level: b.dataset.level })));
      v.querySelectorAll('[data-ts]').forEach((b) => b.addEventListener('click', () => saveGate3({ tsMode: b.dataset.ts })));
      v.querySelector('#gcWaitlistToggle')?.addEventListener('click', () => saveGate3({ waitlist: !c3.waitlist }));
      v.querySelector('#gcSaveQuotas')?.addEventListener('click', () => saveGate3({
        memberQuota: Number(v.querySelector('#gcQuota').value),
        inviteUses: Number(v.querySelector('#gcInvUses').value),
        inviteDays: Number(v.querySelector('#gcInvDays').value),
      }));
      v.querySelector('#gcKillSessions')?.addEventListener('click', () => {
        if (!confirm('إنهاء كل جلسات الزوار الحالية وإجبارهم على عبور البوابة من جديد؟')) return;
        saveGate3({ endAllSessions: true }, '🚪 تم إنهاء كل جلسات الزوار الحالية');
      });

      // Tab 2 events — 3D Named Invite controls (Zero-D1 KV live sync)
      v.querySelectorAll('#gcInvite3dCard .switch').forEach((b) => b.addEventListener('click', () => {
        const on = !b.classList.contains('on');
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        play('tap');
      }));
      v.querySelector('#iv3dSave')?.addEventListener('click', async () => {
        const btn = v.querySelector('#iv3dSave');
        const status = v.querySelector('#iv3dStatus');
        const on = (id) => Boolean(v.querySelector(`#${id}`)?.classList.contains('on'));
        const invite3d = {
          enabled: on('iv3dEnabled'),
          cloudsAndRays: on('iv3dClouds'),
          allowThemeSwitch: on('iv3dSwitch'),
          themeMode: v.querySelector('#iv3dTheme').value,
          finaleIntensity: v.querySelector('#iv3dFinale').value,
          customSubtitle: v.querySelector('#iv3dSubtitle').value.trim().slice(0, 160),
        };
        btn.disabled = true;
        if (status) status.textContent = '⏳ جاري الحفظ والمزامنة…';
        try {
          const r = await post('/api/v6/hub/sync', { invite3d, source: 'hub-invite3d' });
          SYNC = { ...(SYNC || {}), ...r };
          setSyncState({ ...(SYNC || {}) });
          play('ok');
          toast('✨ تم حفظ تحكم الدعوات بالاسم 3D ومزامنته لايف');
          draw();
          const st = v.querySelector('#iv3dStatus');
          if (st) st.innerHTML = `✅ اتحفظ واتزامن لايف — <span class="pill ok">v${r.syncVersion}</span> · ${cairoTime(r.updatedAt)}`;
        } catch (e) {
          play('no');
          btn.disabled = false;
          if (status) status.textContent = `⚠️ ${e.message}`;
          toast(`⚠️ ${e.message}`);
        }
      });

      const namedModeEl = v.querySelector('#gcNamedMode');
      const namedHoursEl = v.querySelector('#gcNamedHours');
      if (namedModeEl && namedHoursEl) {
        const syncNamedHours = () => {
          const perm = namedModeEl.value === 'perm';
          namedHoursEl.disabled = perm;
          namedHoursEl.style.opacity = perm ? '0.45' : '';
        };
        syncNamedHours();
        namedModeEl.addEventListener('change', syncNamedHours);
      }
      v.querySelector('#gcMkNamed')?.addEventListener('click', async () => {
        const name = v.querySelector('#gcNamedName').value.trim();
        if (name.length < 2) return toast('✍️ اكتب اسم الضيف أولاً');
        try {
          const r = await post('/api/v2/admin/invites/named', {
            name,
            mode: v.querySelector('#gcNamedMode').value,
            hours: Number(v.querySelector('#gcNamedHours').value),
          });
          if (r.link) freshLinks = [r.link, ...freshLinks].slice(0, 10);
          play('ok'); toast('💌 تم إنشاء الدعوة بالاسم'); await load(); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });
      v.querySelector('#gcMkInvite')?.addEventListener('click', async () => {
        try {
          const r = await post('/api/v2/admin/invites', {
            label: v.querySelector('#gcInvLabel').value.trim() || 'دعوة من عمر',
            maxUses: Number(v.querySelector('#gcInvMax').value) || 5,
            days: Number(v.querySelector('#gcInvD').value) || 7,
          });
          if (r.link) freshLinks = [r.link, ...freshLinks].slice(0, 10);
          play('ok'); toast('🔗 الرابط جاهز'); await load(); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });
      v.querySelector('#gcMkAccessCode')?.addEventListener('click', async () => {
        const dur = v.querySelector('#gcCodeHours').value;
        const label = v.querySelector('#gcCodeLabel').value.trim() || 'كود دخول';
        const durPayload = dur === '3d'
          ? { customValue: 3, customUnit: 'days' }
          : dur === '90d'
            ? { customValue: 90, customUnit: 'days' }
            : { preset: dur };
        try {
          const r = await post('/api/v2/admin/access-codes', { label, ...durPayload });
          const val = r.code || r.link;
          if (val) freshLinks = [val, ...freshLinks].slice(0, 10);
          play('ok'); toast('🎟️ تم إصدار كود الدخول'); await load(); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });
      v.querySelector('#gcMkGateCodes')?.addEventListener('click', async () => {
        try {
          const r = await post('/api/v2/admin/gate/codes', { count: 3 });
          freshLinks = [...(r.codes || []), ...freshLinks].slice(0, 12);
          play('ok'); toast('✅ تم إصدار 3 أكواد بوابة'); await load(); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });
      v.querySelector('#gcWlInvite')?.addEventListener('click', async () => {
        const n = Math.max(1, Math.min(20, Number(v.querySelector('#gcWlN').value) || 1));
        if (!confirm(`دعوة ${n} أشخاص من قائمة الانتظار؟`)) return;
        try {
          const r = await post('/api/v2/admin/waitlist/invite', { count: n });
          freshLinks = [...(r.results || []).map((x) => x.link), ...freshLinks].slice(0, 20);
          play('ok'); toast(`✅ تمت دعوة ${r.invited}`); await load(); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });
      v.querySelectorAll('[data-rev-inv]').forEach((b) => b.addEventListener('click', async () => {
        if (!confirm('إلغاء رابط الدعوة؟')) return;
        try {
          await post('/api/v2/admin/invites/revoke', { id: b.dataset.revInv });
          play('ok'); toast('✅ تم الإلغاء'); await load(); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      }));
      v.querySelectorAll('[data-rev-ac]').forEach((b) => b.addEventListener('click', async () => {
        if (!confirm('إلغاء كود الدخول؟')) return;
        try {
          await post('/api/v2/admin/access-codes/revoke', { id: b.dataset.revAc });
          play('ok'); toast('✅ تم الإلغاء'); await load(); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      }));
      v.querySelectorAll('[data-rev-gc]').forEach((b) => b.addEventListener('click', async () => {
        if (!confirm('إلغاء كود البوابة؟')) return;
        try {
          await post('/api/v2/admin/gate/codes/revoke', { id: b.dataset.revGc });
          play('ok'); toast('✅ تم الإلغاء'); await load(); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      }));

      // Tab 3 events
      v.querySelector('#gcSaveGuard')?.addEventListener('click', () => saveGate({
        provider: v.querySelector('input[name="gcProvider"]:checked')?.value || c.provider,
        deepseekCap: Number(v.querySelector('#gcDsCap').value),
        dailyCap: Number(v.querySelector('#gcDailyCap').value),
        passScore: Number(v.querySelector('#gcPassScore').value),
        needWins: Number(v.querySelector('#gcNeedWins').value),
        codeTtlHours: Number(v.querySelector('#gcCodeTtl').value),
        persona: v.querySelector('#gcPersona').value,
      }, '🧠 تم حفظ إعدادات الحارس ومزامنتها'));
      v.querySelector('#gcResetPersona')?.addEventListener('click', () => {
        const ta = v.querySelector('#gcPersona');
        if (ta && G.personaDefault) { ta.value = G.personaDefault; toast('↩️ اضغط حفظ لتطبيق الشخصية الافتراضية'); }
      });

      // Tab 4 events
      v.querySelector('#gcGamesToggle')?.addEventListener('click', async () => {
        try {
          SYNC = await saveLiveControls(post, { guardGamesEnabled: !(syncCtrl.guardGamesEnabled !== false) }, 'gate-games');
          play('ok'); toast('🎮 تم تحديث حالة ألعاب الحارس ومزامنتها'); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });
      v.querySelector('#gcSaveTol')?.addEventListener('click', async () => {
        const pct = Math.max(5, Math.min(35, Number(v.querySelector('#gcTolPct').value) || 18));
        try {
          SYNC = await saveLiveControls(post, { priceChallengeTolerancePct: pct }, 'gate-games');
          play('ok'); toast(`✅ تم ضبط سماح تحدي السعر على ±${pct}% ومزامنته`); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });
      v.querySelectorAll('[data-ab-act]').forEach((b) => b.addEventListener('click', async () => {
        try {
          await post('/api/v2/admin/abuse/review', { fp: b.dataset.fp, ip: b.dataset.ip, action: b.dataset.abAct });
          play('ok'); toast('✅ تم تنفيذ الإجراء'); await load(); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      }));
    };

    v.innerHTML = '<div class="empty"><span class="spin"></span></div>';
    await load();
    draw();
  };
}
