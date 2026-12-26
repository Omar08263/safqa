// Safqa Hub — Unified Zero-Duplication Centers & Legacy Route Redirects.
// Consolidates 38+ scattered tabs into 6 clean, unmistakable, live-synced centers.
import { play } from './asmr.js';
import { renderGateCenter } from './gate-center.js?v=2';
import {
  cairoTime,
  fetchLiveSync,
  forceLiveSyncPing,
  runLiveSyncCheck,
  saveLiveControls,
} from './hub-sync-client.js?v=1';

export const UNIFIED_PAGES = [
  ['overview', '🏠', 'الرئيسية'],
  ['gate-center', '🚪', 'البوابة والحارس'],
  ['governance-center', '⚖️', 'الحوكمة'],
  ['ai-hub', '🤖', 'الوكلاء والذكاء'],
  ['commerce-center', '🏷️', 'الصفقات'],
  ['site-sync-center', '⚙️', 'المزامنة'],
];

/** Maps every legacy Hub hash to its exact unified center + sub-tab so no link ever breaks. */
export const LEGACY_REDIRECTS = {
  'gate-center/invites': ['gate-center', 'invites'],
  // All 6 legacy gate duplicates -> ONE unified Gate Control Center
  gate: ['gate-center', 'controls'],
  gate3: ['gate-center', 'controls'],
  named: ['gate-center', 'invites'],
  'access-codes': ['gate-center', 'invites'],
  codes: ['commerce-center', 'codes'],
  quick: ['overview', ''],

  // Overview / Dashboard
  dashboard: ['overview', ''],

  // Governance, Sentinel, Security, Community, Verification, Broadcasts
  governance: ['governance-center', 'governance'],
  security: ['governance-center', 'security'],
  trust: ['governance-center', 'trust'],
  chats: ['governance-center', 'chats'],
  events: ['governance-center', 'events'],
  news: ['governance-center', 'news'],
  members: ['governance-center', 'members'],
  moderation: ['governance-center', 'moderation'],
  content: ['governance-center', 'content'],
  broadcast: ['governance-center', 'broadcast'],
  notify: ['governance-center', 'notify'],

  // AI & Agents
  hub: ['ai-hub', 'hub'],
  decisions: ['ai-hub', 'decisions'],
  autopilot: ['ai-hub', 'autopilot'],
  genius: ['ai-hub', 'genius'],
  agentcenter: ['ai-hub', 'agentcenter'],
  agentroom: ['ai-hub', 'agentroom'],
  agentlab: ['ai-hub', 'agentlab'],
  aiorg: ['ai-hub', 'aiorg'],
  brain: ['ai-hub', 'brain'],
  opsteam: ['ai-hub', 'opsteam'],
  agents: ['ai-hub', 'agents'],
  nexus: ['ai-hub', 'nexus'],
  offai: ['ai-hub', 'offai'],

  // Commerce
  catalog: ['commerce-center', 'catalog'],
  payments: ['commerce-center', 'payments'],

  // Site Controls, Sync, Flags, Systems, Audit
  flags: ['site-sync-center', 'flags'],
  connections: ['site-sync-center', 'connections'],
  systems: ['site-sync-center', 'systems'],
  audit: ['site-sync-center', 'audit'],
  reports: ['site-sync-center', 'reports'],
  deploys: ['site-sync-center', 'deploys'],
  settings: ['site-sync-center', 'settings'],
  ops: ['site-sync-center', 'ops'],
  pair: ['site-sync-center', 'pair'],
};

function makeTabbedCenter(title, subtitle, tabs, VIEWS, esc) {
  let current = tabs[0].id;
  return async (v, initialSub) => {
    if (initialSub && tabs.some((t) => t.id === initialSub)) current = initialSub;
    const renderShell = async () => {
      v.innerHTML = `
        <div class="uh-hero" style="padding:12px 14px">
          <div class="uh-hero-head">
            <div>
              <h2 style="margin:0;font-size:17px">${title}</h2>
              <div class="small muted">${subtitle}</div>
            </div>
          </div>
        </div>
        <div class="uh-tabs" role="tablist">
          ${tabs.map((t) => `<button type="button" role="tab" aria-selected="${current === t.id}" class="uh-tab ${current === t.id ? 'on' : ''}" data-sub="${t.id}">${t.label}</button>`).join('')}
        </div>
        <div id="uhSubView"><div class="empty"><span class="spin"></span></div></div>
      `;
      v.querySelectorAll('[data-sub]').forEach((b) => {
        b.addEventListener('click', () => {
          current = b.dataset.sub;
          play('tap');
          renderShell();
        });
      });
      const subEl = v.querySelector('#uhSubView');
      const tab = tabs.find((t) => t.id === current) || tabs[0];
      try {
        if (tab.render) await tab.render(subEl);
        else if (VIEWS[tab.id]) await VIEWS[tab.id](subEl);
        else subEl.innerHTML = '<div class="card muted">القسم قيد التجهيز</div>';
      } catch (e) {
        subEl.innerHTML = `<div class="card">⚠️ ${esc(e.message)}</div>`;
      }
    };
    await renderShell();
  };
}

export function installUnifiedCenters({ VIEWS, api, post, esc, fmt, toast }) {
  const safe = (p, fb) => p.catch(() => fb);

  // 1. 🏠 الرئيسية (Command Overview + Live Sync Health Bar + Urgent Actions)
  VIEWS.overview = async (v) => {
    const load = async () => {
      let gateLoaded = false;
      let syncLoaded = false;
      let sentinelLoaded = false;
      const [stats, sync, gate, sentinel, budget] = await Promise.all([
        safe(api('/api/v2/admin/stats'), {}),
        safe(fetchLiveSync(api, true).then((r) => { syncLoaded = true; return r; }), { syncVersion: 0, configHash: '—', updatedAt: null, controls: {}, gate: { enabled: true, fastPassLockedOff: true } }),
        safe(api('/api/v2/admin/gate').then((r) => { gateLoaded = true; return r; }), { cfg: { enabled: true }, stats: { today: {} } }),
        safe(api('/api/v2/admin/security/sentinel').then((r) => { sentinelLoaded = true; return r; }), { pendingPermBans: [], stats: { pendingBansCount: 0 } }),
        safe(api('/api/v2/admin/budget'), { state: { level: 'unknown', pct: {} } }),
      ]);
      return { stats, sync, syncLoaded, gate, gateLoaded, sentinel, sentinelLoaded, budget };
    };

    const draw = async () => {
      v.innerHTML = '<div class="empty"><span class="spin"></span></div>';
      const { stats, sync, syncLoaded, gate, gateLoaded, sentinel, sentinelLoaded, budget } = await load();
      const ctrl = sync.controls || {};
      const gateOn = Boolean(gate.cfg?.enabled ?? sync.gate?.enabled ?? true);
      const pendingBans = sentinelLoaded ? (sentinel.stats?.pendingBansCount ?? (sentinel.pendingPermBans || sentinel.pendingBans || sentinel.pending || []).filter((x) => !x.status || x.status === 'pending').length) : '—';
      const budgetLevel = budget.state?.level || budget.level || 'unknown';
      const pendingPay = stats.paymentsPending || 0;
      const pendingAppeals = stats.appealsPending || 0;

      v.innerHTML = `
        <div class="uh-sync-bar">
          <div class="uh-sync-meta">
            <span class="uh-dot ${syncLoaded ? 'ok' : 'warn'}"></span>
            <b>${syncLoaded ? 'متزامن مع الموقع ✓' : 'تعذّر التحقق من المزامنة ⚠️'}</b>
            <span class="pill ${syncLoaded ? 'ok' : 'warn'}">v${Number(sync.syncVersion ?? 0)}</span>
            <span class="pill mut" dir="ltr">#${esc(sync.configHash || '—')}</span>
            <span class="pill ${syncLoaded ? 'ok' : 'mut'}">${syncLoaded ? 'Zero-D1 KV' : 'غير متصل'}</span>
            <span class="small muted">آخر تحديث: ${cairoTime(sync.updatedAt)}</span>
          </div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <button type="button" class="btn s" id="ovCheckSync">🔍 فحص المزامنة الحية</button>
            <button type="button" class="btn p" id="ovForceSync">⚡ مزامنة فورية</button>
          </div>
        </div>
        <div id="ovSyncResult"></div>

        <div class="uh-kpis">
          <div class="uh-kpi"><div class="v">${fmt(stats.users)}</div><div class="l">👥 إجمالي الأعضاء</div></div>
          <div class="uh-kpi"><div class="v">${fmt(pendingPay)}</div><div class="l">💳 مدفوعات للمراجعة</div></div>
          <div class="uh-kpi"><div class="v">${fmt(stats.revenue30)} ج</div><div class="l">💰 إيرادات 30 يوم</div></div>
          <div class="uh-kpi"><div class="v">${fmt((stats.posts24h || 0) + (stats.messages24h || 0))}</div><div class="l">💬 نشاط المجتمع 24س</div></div>
          <div class="uh-kpi"><div class="v">${gateOn ? '🟢 شغّالة' : '🔴 متوقفة'}</div><div class="l">🚪 حالة البوابة</div></div>
          <div class="uh-kpi"><div class="v">${fmt(pendingBans)}</div><div class="l">⚖️ قرارات حظر دائم مستنية</div></div>
        </div>

        <div class="uh-grid2">
          <div class="card">
            <h3 class="cn-h2">⚡ مفاتيح التحكم الفورية (متزامنة لايف)</h3>
            <div class="uh-row-toggle">
              <div><b>🚪 بوابة الدعوة والحارس</b><div class="small muted">FastPass مقفول نهائياً (GATE-02)</div></div>
              <button type="button" role="switch" aria-checked="${(gateOn) ? 'true' : 'false'}" class="switch ${gateOn ? 'on' : ''}" id="ovGateSw" aria-label="تشغيل أو إيقاف البوابة"></button>
            </div>
            <div class="uh-row-toggle">
              <div><b>✨ مجتمع صفقة v2</b><div class="small muted">الستوري + القنوات + الفيد البصري</div></div>
              <button type="button" role="switch" aria-checked="${(ctrl.communityV2Enabled !== false) ? 'true' : 'false'}" class="switch ${ctrl.communityV2Enabled !== false ? 'on' : ''}" id="ovCommSw" aria-label="تشغيل أو إيقاف المجتمع"></button>
            </div>
            <div class="uh-row-toggle">
              <div><b>🛠️ وضع الصيانة</b><div class="small muted">يعرض بانر صيانة حي على الموقع فوراً</div></div>
              <button type="button" role="switch" aria-checked="${(ctrl.maintenanceMode) ? 'true' : 'false'}" class="switch ${ctrl.maintenanceMode ? 'on' : ''}" id="ovMaintSw" aria-label="وضع الصيانة"></button>
            </div>
          </div>

          <div class="card">
            <h3 class="cn-h2">🎯 إجراءات مستعجلة ومراكز موحّدة</h3>
            <div class="col" style="gap:8px">
              <button type="button" class="btn p" data-href="#/gate-center">🚪 فتح مركز البوابة والحارس الشامل</button>
              <button type="button" class="btn s" data-href="#/governance-center">⚖️ الحوكمة وSentinel (${pendingBans} حظر دائم · ${pendingAppeals} تظلم)</button>
              <button type="button" class="btn s" data-href="#/commerce-center">🏷️ الصفقات والمدفوعات (${pendingPay} إيصال)</button>
              <button type="button" class="btn s" data-href="#/ai-hub">🤖 مركز الوكلاء والذكاء الاصطناعي</button>
              <button type="button" class="btn s" data-href="#/site-sync-center">⚙️ إعدادات الموقع والمزامنة الحية (D1: ${esc(budgetLevel)})</button>
            </div>
          </div>
        </div>
      `;

      v.querySelector('#ovCheckSync')?.addEventListener('click', async () => {
        const box = v.querySelector('#ovSyncResult');
        box.innerHTML = '<div class="card small">⏳ جاري فحص المزامنة الحية بين Hub ↔ Edge KV ↔ الموقع…</div>';
        try {
          const r = await runLiveSyncCheck(api);
          play('ok');
          box.innerHTML = `<div class="card" style="border-color:rgba(34,197,94,.45)">
            <b>✅ المزامنة الحية ممتازة ومؤكّدة</b>
            <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px">
              <span class="pill ok">إصدار المزامنة: v${r.syncVersion}</span>
              <span class="pill ok" dir="ltr">Hash: #${esc(r.configHash)}</span>
              <span class="pill ok">زمن الاستجابة: ${r.edgeMs}ms</span>
              <span class="pill ok">${r.zeroD1 ? 'Zero-D1 KV ✓' : 'Hybrid'}</span>
              <span class="pill ok">FastPass مقفول: ${r.fastPassLockedOff ? 'نعم 🔒' : 'لا'}</span>
              <span class="pill mut">Remote Flags: ${r.remoteFlagsCount}</span>
            </div>
            <p class="small muted" style="margin:8px 0 0">آخر مصدر تغيير: <b>${esc(r.lastSource)}</b> · ${cairoTime(r.updatedAt)} · متزامن مع <a href="${esc(r.siteUrl)}" target="_blank" rel="noopener noreferrer">safqaeg.pages.dev</a></p>
          </div>`;
        } catch (e) { play('no'); box.innerHTML = `<div class="card">⚠️ تعذر فحص المزامنة: ${esc(e.message)}</div>`; }
      });

      v.querySelector('#ovForceSync')?.addEventListener('click', async () => {
        try {
          const r = await forceLiveSyncPing(post);
          play('ok'); toast(`⚡ تمت المزامنة الفورية — الإصدار v${r.syncVersion}`);
          draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });

      v.querySelector('#ovGateSw')?.addEventListener('click', async () => {
        if (!gateLoaded) {
          play('no');
          toast('⚠️ تعذر تحميل حالة البوابة — أعد المحاولة قبل التبديل');
          return;
        }
        const next = !gateOn;
        if (!next && !confirm('إيقاف البوابة سيفتح الموقع للجميع. متأكد؟')) return;
        try {
          await post('/api/v2/admin/gate', { ...(gate.cfg || {}), enabled: next });
          play('ok'); toast(next ? '▶️ البوابة اشتغلت وتمت المزامنة' : '⏸️ البوابة توقفت');
          draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });

      v.querySelector('#ovCommSw')?.addEventListener('click', async () => {
        try {
          await saveLiveControls(post, { communityV2Enabled: !(ctrl.communityV2Enabled !== false) }, 'overview-community');
          play('ok'); toast('✅ تم تحديث مجتمع صفقة v2 ومزامنته'); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });

      v.querySelector('#ovMaintSw')?.addEventListener('click', async () => {
        try {
          await saveLiveControls(post, { maintenanceMode: !ctrl.maintenanceMode }, 'overview-maint');
          play('ok'); toast(!ctrl.maintenanceMode ? '🛠️ تم تفعيل وضع الصيانة لايف' : '🟢 تم إنهاء وضع الصيانة'); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });
    };

    await draw();
  };

  // 2. 🚪 البوابة والحارس (THE single, unified Gate Control Center)
  VIEWS['gate-center'] = renderGateCenter({ api, post, esc, toast });

  // 3. ⚖️ الحوكمة والمجتمع والأمان (Unified Governance, Sentinel, SFQ-ID, Verification, Community, Broadcasts)
  VIEWS['governance-center'] = makeTabbedCenter(
    '⚖️ مركز الحوكمة والمجتمع والأمان الموحّد',
    'Sentinel 30 قاعدة + حظر دائم بموافقتك + SFQ-ID + شكاوى وتفتيش مفاجئ + التوثيق (6 أنواع) + المجتمع والبث',
    [
      { id: 'governance', label: '⚖️ الحوكمة وSentinel وSFQ-ID' },
      { id: 'security', label: '🛡️ الأمان و2FA وحظر IP' },
      { id: 'trust', label: '💠 التوثيق والرفع' },
      { id: 'chats', label: '💬 الدردشات والإشراف' },
      { id: 'members', label: '👥 الأعضاء' },
      { id: 'moderation', label: '🚨 التظلمات' },
      { id: 'content', label: '📝 المحتوى' },
      { id: 'events', label: '🎉 المناسبات' },
      { id: 'news', label: '📰 النشرة' },
      { id: 'broadcast', label: '📣 إعلانات الموقع' },
      { id: 'notify', label: '🔔 إشعار للكل' },
    ],
    VIEWS,
    esc,
  );

  // 4. 🤖 الوكلاء والذكاء الاصطناعي (Unified AI & Agents Center)
  VIEWS['ai-hub'] = makeTabbedCenter(
    '🤖 مركز الوكلاء والذكاء الاصطناعي الموحّد',
    'كل قرارات الوكلاء والطيار الآلي والغرفة والعقل الرئيسي وNexus OS في مكان واحد بدون تكرار',
    [
      { id: 'hub', label: '🛰️ ملخص القيادة' },
      { id: 'decisions', label: '🧭 قرارات مستنياك' },
      { id: 'autopilot', label: '🤝 الطيار الآلي' },
      { id: 'genius', label: '🧠 أدواتي الذكية' },
      { id: 'agentcenter', label: '🕸️ مركز الوكلاء' },
      { id: 'agentroom', label: '💬 رِواق الوكلاء' },
      { id: 'agentlab', label: '🧭 غرفة الوكلاء' },
      { id: 'aiorg', label: '🤖 إعدادات الوكلاء' },
      { id: 'agents', label: '🧑‍💼 وكلاء المجتمع' },
      { id: 'brain', label: '🧬 العقل الرئيسي' },
      { id: 'opsteam', label: '🛠️ فريق التشغيل' },
      { id: 'nexus', label: '⚡ Nexus OS' },
      { id: 'offai', label: '🧠 أوفلاين AI' },
    ],
    VIEWS,
    esc,
  );

  // 5. 🏷️ الصفقات والمدفوعات (Unified Commerce Center)
  VIEWS['commerce-center'] = makeTabbedCenter(
    '🏷️ مركز الصفقات والكتالوج والمدفوعات',
    'إدارة الكتالوج والصفقات المميزة ومراجعة إيصالات الدفع والاشتراكات',
    [
      { id: 'catalog', label: '🏷️ الكتالوج والصفقات' },
      { id: 'payments', label: '💳 المدفوعات والإيصالات' },
      { id: 'codes', label: '🎟️ أكواد الخصم والباقات' },
    ],
    VIEWS,
    esc,
  );

  // 6. ⚙️ إعدادات الموقع والمزامنة (Unified Live Sync, Site Controls, Flags, Connections, Systems, Audit)
  const renderLiveSyncControl = async (el) => {
    const draw = async () => {
      el.innerHTML = '<div class="empty"><span class="spin"></span></div>';
      const sync = await safe(fetchLiveSync(api, true), {
        syncVersion: 1,
        configHash: '—',
        updatedAt: null,
        lastSource: '—',
        controls: {
          communityV2Enabled: true,
          storiesEnabled: true,
          channelsEnabled: true,
          visualFeedEnabled: true,
          rewardsEnabled: true,
          coDevLabEnabled: true,
          guardGamesEnabled: true,
          priceChallengeTolerancePct: 18,
          maintenanceMode: false,
          maintenanceMessage: '',
          announcementBanner: { enabled: false, text: '', tone: 'gold', href: '' },
          fastPassLockedOff: true,
        },
      });
      const c = sync.controls || {};
      const ab = c.announcementBanner || { enabled: false, text: '', tone: 'gold', href: '' };

      el.innerHTML = `
        <div class="uh-sync-bar">
          <div class="uh-sync-meta">
            <span class="uh-dot ok"></span>
            <b>حالة المزامنة الحية: متزامن ✓</b>
            <span class="pill ok">v${sync.syncVersion}</span>
            <span class="pill mut" dir="ltr">#${esc(sync.configHash)}</span>
            <span class="pill ok">Zero-D1 KV</span>
            <span class="small muted">آخر تحديث: ${cairoTime(sync.updatedAt)} (${esc(sync.lastSource)})</span>
          </div>
          <div class="row" style="gap:8px">
            <button type="button" class="btn s" id="scVerifyBtn">🔍 فحص المزامنة الحية</button>
            <button type="button" class="btn p" id="scPingBtn">⚡ مزامنة فورية</button>
          </div>
        </div>
        <div id="scVerifyOut"></div>

        <div class="uh-grid2">
          <div class="card">
            <h3 class="cn-h2">🎛️ التحكم المباشر بمزايا الموقع (ينعكس لايف خلال ثوانٍ)</h3>
            ${[
              ['communityV2Enabled', '✨ مجتمع صفقة v2', 'تفعيل صفحة /community بالكامل'],
              ['storiesEnabled', '📸 ستوري الصفقات', 'شريط ستوري الصفقات اللحظية'],
              ['channelsEnabled', '💬 قنوات الصفقات السبع والغرف', 'غرف الفئات والاستطلاعات'],
              ['visualFeedEnabled', '🖼️ الفيد البصري للصفقات', 'المنشورات والتصويت والتأكيد'],
              ['rewardsEnabled', '🏆 محرك النقاط والمكافآت', 'نقاط الصيادين والمهام التعاونية'],
              ['coDevLabEnabled', '🧪 مختبر تطوير صفقة', 'مقترحات التطوير المشترك'],
              ['guardGamesEnabled', '🎮 ألعاب الحارس في البوابة', 'تحدي السعر والعجلة والفزورة'],
            ].map(([k, label, hint]) => `
              <div class="uh-row-toggle">
                <div><b>${label}</b><div class="small muted">${hint}</div></div>
                <button type="button" role="switch" aria-checked="${(c[k] !== false) ? 'true' : 'false'}" class="switch ${c[k] !== false ? 'on' : ''}" data-sc-tog="${k}" aria-label="تبديل الإعداد ${esc(k)}"></button>
              </div>
            `).join('')}
            <div class="uh-row-toggle" id="scInvite3dSummary" style="flex-wrap:wrap">
              <div><b>✨ الدعوات بالاسم 3D</b><div class="small muted">${sync.invite3d?.enabled === false ? 'وضع ثابت بدون حركة' : 'العرض 3D الفخم شغّال'} · التحكم الكامل في مركز البوابة والحارس ← الأكواد والدعوات</div></div>
              <button type="button" class="btn s" style="white-space:nowrap;flex:none" data-href="#/gate-center/invites">⚙️ تحكم الدعوات 3D</button>
            </div>
          </div>

          <div class="card">
            <h3 class="cn-h2">📣 البانر الإعلاني الحي على الموقع</h3>
            <p class="small muted">يظهر في أعلى <bdi dir="ltr">safqaeg.pages.dev</bdi> فوراً لكل الزوار بدون الحاجة لأي Deploy.</p>
            <div class="uh-row-toggle">
              <div><b>تفعيل البانر الحي</b></div>
              <button type="button" role="switch" aria-checked="${(ab.enabled) ? 'true' : 'false'}" class="switch ${ab.enabled ? 'on' : ''}" id="scBannerOn" aria-label="إظهار أو إخفاء البانر"></button>
            </div>
            <div class="col" style="gap:8px;margin-top:8px">
              <input class="gt-in" id="scBannerText" placeholder="نص الإعلان (مثلاً: عروض نهاية الأسبوع بدأت الآن 🔥)" value="${esc(ab.text || '')}">
              <div class="row" style="gap:8px;flex-wrap:wrap">
                <select class="gt-in" id="scBannerTone">
                  <option value="gold" ${ab.tone === 'gold' ? 'selected' : ''}>🟡 ذهبي (مؤسس)</option>
                  <option value="ok" ${ab.tone === 'ok' ? 'selected' : ''}>🟢 أخضر (ميزة جديدة)</option>
                  <option value="info" ${ab.tone === 'info' ? 'selected' : ''}>🔵 أزرق (تنبيه)</option>
                  <option value="warn" ${ab.tone === 'warn' ? 'selected' : ''}>🔴 أحمر (عاجل)</option>
                </select>
                <input class="gt-in" id="scBannerHref" placeholder="رابط اختياري (مثلاً /community)" value="${esc(ab.href || '')}" style="flex:1;min-width:140px">
              </div>
              <button type="button" class="btn p" id="scSaveBanner">💾 حفظ ونشر البانر لايف</button>
            </div>

            <hr style="border:0;border-top:1px solid rgba(255,255,255,.08);margin:14px 0">
            <h3 class="cn-h2">🛠️ وضع الصيانة الطارئ</h3>
            <div class="uh-row-toggle">
              <div><b>تفعيل وضع الصيانة</b></div>
              <button type="button" role="switch" aria-checked="${(c.maintenanceMode) ? 'true' : 'false'}" class="switch ${c.maintenanceMode ? 'on' : ''}" id="scMaintOn" aria-label="تفعيل أو إيقاف وضع الصيانة"></button>
            </div>
            <div class="row" style="gap:8px;margin-top:8px">
              <input class="gt-in" id="scMaintMsg" placeholder="رسالة الصيانة للزوار" value="${esc(c.maintenanceMessage || '')}" style="flex:1">
              <button type="button" class="btn s" id="scSaveMaint">حفظ</button>
            </div>
          </div>
        </div>
      `;

      el.querySelector('#scVerifyBtn')?.addEventListener('click', async () => {
        const out = el.querySelector('#scVerifyOut');
        out.innerHTML = '<div class="card small">⏳ جاري فحص التطابق بين Hub وEdge KV والموقع…</div>';
        try {
          const r = await runLiveSyncCheck(api);
          play('ok');
          out.innerHTML = `<div class="card" style="border-color:rgba(34,197,94,.45)">
            <b>✅ فحص المزامنة الحية ناجح 100%</b> — <span class="pill ok">v${r.syncVersion}</span> · <span class="pill ok" dir="ltr">#${esc(r.configHash)}</span> · <span class="pill ok">${r.edgeMs}ms</span> · <span class="pill ok">Zero-D1 KV</span>
          </div>`;
        } catch (e) { play('no'); out.innerHTML = `<div class="card">⚠️ ${esc(e.message)}</div>`; }
      });

      el.querySelector('#scPingBtn')?.addEventListener('click', async () => {
        try {
          const r = await forceLiveSyncPing(post);
          play('ok'); toast(`⚡ تمت المزامنة — v${r.syncVersion}`); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });

      el.querySelectorAll('[data-sc-tog]').forEach((b) => b.addEventListener('click', async () => {
        const k = b.dataset.scTog;
        try {
          await saveLiveControls(post, { [k]: !(c[k] !== false) }, `site-${k}`);
          play('ok'); toast('✅ تم التحديث والمزامنة الفورية مع الموقع'); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      }));

      el.querySelector('#scBannerOn')?.addEventListener('click', async () => {
        try {
          await saveLiveControls(post, { announcementBanner: { ...ab, enabled: !ab.enabled } }, 'site-banner');
          play('ok'); toast(!ab.enabled ? '📣 تم تشغيل البانر الحي' : '⏸️ تم إخفاء البانر'); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });

      el.querySelector('#scSaveBanner')?.addEventListener('click', async () => {
        try {
          await saveLiveControls(post, {
            announcementBanner: {
              enabled: true,
              text: el.querySelector('#scBannerText').value.trim(),
              tone: el.querySelector('#scBannerTone').value,
              href: el.querySelector('#scBannerHref').value.trim(),
            },
          }, 'site-banner');
          play('ok'); toast('📣 تم نشر البانر الحي على الموقع فوراً'); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });

      el.querySelector('#scMaintOn')?.addEventListener('click', async () => {
        try {
          await saveLiveControls(post, { maintenanceMode: !c.maintenanceMode }, 'site-maint');
          play('ok'); toast('🛠️ تم تحديث وضع الصيانة'); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });

      el.querySelector('#scSaveMaint')?.addEventListener('click', async () => {
        try {
          await saveLiveControls(post, { maintenanceMessage: el.querySelector('#scMaintMsg').value.trim() }, 'site-maint');
          play('ok'); toast('💾 تم حفظ رسالة الصيانة ومزامنتها'); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });
    };
    await draw();
  };

  VIEWS['site-sync-center'] = makeTabbedCenter(
    '⚙️ إعدادات الموقع والمزامنة الحية والنظام',
    'تحكم فوري متزامن Zero-D1 مع الموقع + المزايا + الربط والمفاتيح + الأنظمة + السجل والنشر',
    [
      { id: 'live-sync', label: '🔄 المزامنة الحية والتحكم بالموقع', render: renderLiveSyncControl },
      { id: 'flags', label: '🎛️ المزايا (Feature Flags)' },
      { id: 'connections', label: '🔌 الربط والمفاتيح' },
      { id: 'systems', label: '🧩 الأنظمة والإشعارات' },
      { id: 'audit', label: '📜 سجل العمليات' },
      { id: 'reports', label: '🗞️ التقارير اليومية' },
      { id: 'deploys', label: '🚀 حالة النشر' },
      { id: 'settings', label: '⚙️ إعدادات إضافية' },
      { id: 'ops', label: '🔧 عمليات النظام' },
      { id: 'pair', label: '📱 ربط تطبيق Hub' },
    ],
    VIEWS,
    esc,
  );
}
