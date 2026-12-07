// Safqa Hub — «⚡ Nexus OS v2.0»: Sovereign Autonomous Control Plane integrated natively into safqa-admin.pages.dev/#/hub.
// Connects live to Omar08263/safqa-nexus (OODA state, Git Time-Travel timeline, Agent Packs) + OrgDO External Federation (A2A/MCP).
const NEXUS_RAW = 'https://raw.githubusercontent.com/Omar08263/safqa-nexus/main';
const NEXUS_REPO = 'https://github.com/Omar08263/safqa-nexus';
const A2A_CARD_URL = 'https://safqa-api.safqaeg.workers.dev/.well-known/agent.json';
const PACK_IDS = ['egypt-commerce', 'visual-qa', 'security-swe'];

export function installNexus({ PAGES, VIEWS, api, post, esc, ago, toast }) {
  PAGES.splice(2, 0, ['nexus', '⚡', 'Nexus OS']);

  const num = (x) => `<bdi>${Number(x || 0).toLocaleString('en-US')}</bdi>`;

  async function loadNexusState() {
    const [latest, timeline, org, packs] = await Promise.all([
      fetch(`${NEXUS_RAW}/state/latest.json`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`${NEXUS_RAW}/state/timeline.json`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
      api('/api/v2/hub/org').catch(() => null),
      Promise.all(PACK_IDS.map((id) => fetch(`${NEXUS_RAW}/packs/${id}.pack.json`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null))),
    ]);
    return { latest, timeline: Array.isArray(timeline) ? timeline : [], org, packs: packs.filter(Boolean) };
  }

  VIEWS.nexus = async (el) => {
    el.innerHTML = '<div class="card"><div class="row"><b>⚡ جاري تحميل لوحة Nexus OS السيادية...</b></div></div>';
    const data = await loadNexusState();
    const { latest, timeline, org, packs } = data;
    const score = latest?.score ?? null;
    const scoreCls = score == null ? '' : score >= 85 ? 'nx-score-ok' : score >= 60 ? 'nx-score-warn' : 'nx-score-bad';
    const externals = org?.cfg?.external ?? [];

    el.innerHTML = `
      <div class="col" style="gap:14px">
        <div class="card">
          <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:10px">
            <div>
              <h2 style="margin:0;font-size:19px">⚡ Safqa Nexus OS v2.0 — القيادة السيادية الشاملة</h2>
              <small class="muted">تحكم موحّد في <b>safqaeg.pages.dev</b> + <b>صفقة هاب</b> + <b>GitHub Actions ($0/شهر)</b> + الوكلاء الخارجيين (A2A &amp; MCP)</small>
            </div>
            <div class="row" style="gap:8px;flex-wrap:wrap">
              <button class="btn" data-nx-refresh>🔄 تحديث حي</button>
              <a class="btn" href="${NEXUS_REPO}/actions" target="_blank" rel="noopener">⚙️ Actions</a>
              <a class="btn" href="https://safqaeg.pages.dev/" target="_blank" rel="noopener">🛒 الموقع الحي</a>
            </div>
          </div>
          <div class="nx-grid" style="margin-top:14px">
            <div class="nx-kpi">
              <span class="k">مؤشر صحة المنظومة (OODA)</span>
              <span class="v ${scoreCls}">${score != null ? `${num(score)}/100` : '—'}</span>
              <small class="muted">${esc(latest?.status || 'بانتظار دورة')}</small>
            </div>
            <div class="nx-kpi">
              <span class="k">الكتالوج الحي</span>
              <span class="v">${num(latest?.site?.products)}</span>
              <small class="muted">${num(latest?.site?.offers)} عرض · ${num(latest?.site?.storesCount)} متجر</small>
            </div>
            <div class="nx-kpi">
              <span class="k">ربط MCP مع الهاب</span>
              <span class="v">${latest?.hub?.connected ? 'متصل ✅' : 'تحقق ⚠️'}</span>
              <small class="muted">${latest?.at ? `آخر دورة ${ago(latest.at)}` : '—'}</small>
            </div>
            <div class="nx-kpi">
              <span class="k">الوكلاء الخارجيون (A2A/MCP)</span>
              <span class="v">${num(externals.length)}</span>
              <small class="muted">${num(packs.length)} حزم مفتوحة المصدر</small>
            </div>
          </div>
        </div>

        <div class="card">
          <h3 style="margin:0">🎮 أوامر القيادة الفورية (تشغيل فوري للوكلاء)</h3>
          <small class="muted">شغّل أي وكيل فوراً داخل صفقة هاب أو أرسل توجيهاً سيادياً لغرفة الوكلاء</small>
          <div class="nx-pills">
            ${[
              ['mudir', '🧭 المدير'],
              ['chief', '🎖️ الشيف'],
              ['hunter', '🎯 صياد العروض'],
              ['auditor', '🔍 مراجع الأسعار'],
              ['availability', '📦 مراقب التوفر'],
              ['qa', '🧪 مراقب الجودة'],
              ['perf', '⚡ مراقب الأداء'],
              ['security', '🛡️ مهندس الأمان'],
            ].map(([id, label]) => `<button class="btn" data-nx-wake="${id}">${label}</button>`).join('')}
          </div>
          <div class="nx-form" style="margin-top:12px">
            <input type="text" data-nx-cmd placeholder="اكتب أمراً تنفيذياً لـ رِواق الوكلاء (مثال: راجعوا المتاجر الفارغة اليوم)..." />
            <button class="btn primary" data-nx-send-cmd style="max-width:220px">🚀 إرسال للرِواق</button>
          </div>
        </div>

        <div class="card">
          <h3 style="margin:0">🔍 التشخيص الذاتي والإجراءات المنفذة (آخر دورة OODA)</h3>
          <ul class="nx-list">
            ${(latest?.findings?.length
              ? latest.findings.map((f) => `<li class="nx-item">
                  <span><b>[${esc(f.severity)}]</b> ${esc(f.detail)}</span>
                  ${(f.wake || []).map((w) => `<button class="btn" data-nx-wake="${esc(w)}">▶️ تشغيل ${esc(w)}</button>`).join('')}
                </li>`).join('')
              : '<li class="nx-item"><span>✅ لا توجد أعطال مرصودة في آخر دورة OODA.</span></li>')}
          </ul>
          ${latest?.executed?.length ? `<div class="nx-pills">${latest.executed.map((e) => `<span class="badge ${e.ok ? 'ok' : 'warn'}">${esc(e.agent)}: ${e.ok ? 'تم الإيقاظ ✅' : 'تعذر'}</span>`).join('')}</div>` : ''}
        </div>

        <div class="card">
          <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
            <div>
              <h3 style="margin:0">🌐 فيدرالية الوكلاء الخارجيين (A2A + MCP + Webhook)</h3>
              <div class="nx-mono">بطاقة صفقة A2A: ${esc(A2A_CARD_URL)}</div>
            </div>
            <button class="btn" data-nx-copy-card>📋 نسخ رابط A2A</button>
          </div>
          <div class="nx-form">
            <select data-nx-ext-kind>
              <option value="a2a">A2A Agent (Google/LF)</option>
              <option value="mcp">External MCP Server</option>
              <option value="webhook">Signed Webhook / n8n</option>
            </select>
            <input type="text" data-nx-ext-name placeholder="اسم الوكيل الخارجي (مثال: OpenHands Coder)" />
            <input type="url" data-nx-ext-url placeholder="رابط https://... (أو رابط agent.json)" />
            <input type="password" data-nx-ext-token placeholder="Bearer Token (اختياري — يُشفّر بـ AES-GCM)" />
          </div>
          <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">
            <button class="btn" data-nx-ext-discover>🔎 اكتشاف A2A Card</button>
            <button class="btn primary" data-nx-ext-add>➕ إضافة وكيل خارجي</button>
          </div>
          <ul class="nx-list">
            ${externals.length
              ? externals.map((x) => `<li class="nx-item">
                  <div>
                    <b>${esc(x.name)}</b> <span class="badge info">${esc(x.kind.toUpperCase())}</span>
                    <div class="nx-mono">${esc(x.url)}</div>
                    ${x.description ? `<small class="muted">${esc(x.description)}</small>` : ''}
                  </div>
                  <div class="row" style="gap:6px">
                    <button class="btn" data-nx-ext-toggle="${esc(x.id)}">${x.enabled ? '⏸️ إيقاف' : '▶️ تفعيل'}</button>
                    <button class="btn bad" data-nx-ext-del="${esc(x.id)}">🗑️ حذف</button>
                  </div>
                </li>`).join('')
              : '<li class="nx-item"><span class="muted">لا يوجد وكلاء خارجيون مسجلون بعد — يمكنك إضافة أي وكيل A2A أو خادم MCP من الأعلى.</span></li>'}
          </ul>
        </div>

        <div class="card">
          <h3 style="margin:0">📦 حزم الوكلاء المفتوحة المصدر (Agent Packs — $0/شهر)</h3>
          <ul class="nx-list">
            ${packs.map((p) => `<li class="nx-item">
              <div><b>${esc(p.arName || p.name)}</b> <span class="badge ok">${esc(p.cost || '$0')}</span><div class="nx-mono">${esc(p.id)} · ${esc(p.protocol)}</div></div>
              <span class="muted small">${(p.targetAgents || []).map(esc).join(' · ')}</span>
            </li>`).join('')}
          </ul>
        </div>

        <div class="card">
          <h3 style="margin:0">🕒 الذاكرة الزمنية (Git Time-Travel Timeline)</h3>
          <ul class="nx-list">
            ${timeline.length
              ? timeline.slice(0, 8).map((row) => `<li class="nx-item">
                  <span><b>${num(row.score)}/100</b> (${esc(row.status)}) · ${num(row.products)} منتج · ${num(row.findings)} ملاحظة</span>
                  <span class="nx-mono">${esc(row.at)}</span>
                </li>`).join('')
              : '<li class="nx-item"><span class="muted">لا توجد لقطات زمنية بعد.</span></li>'}
          </ul>
        </div>
      </div>
    `;

    el.querySelector('[data-nx-refresh]')?.addEventListener('click', () => VIEWS.nexus(el));
    el.querySelector('[data-nx-copy-card]')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(A2A_CARD_URL); toast('تم نسخ رابط A2A Card'); } catch { toast(A2A_CARD_URL); }
    });
    for (const btn of el.querySelectorAll('[data-nx-wake]')) {
      btn.addEventListener('click', async () => {
        const agent = btn.getAttribute('data-nx-wake');
        btn.disabled = true;
        try {
          await post('/api/v2/hub/org/run', { agent });
          toast(`تم تشغيل الوكيل ${agent} وإضافته للطابور ✅`);
        } catch (e) { toast(`تعذّر التشغيل: ${e.message || e}`, 'bad'); }
        finally { btn.disabled = false; }
      });
    }
    el.querySelector('[data-nx-send-cmd]')?.addEventListener('click', async () => {
      const inp = el.querySelector('[data-nx-cmd]');
      const text = (inp?.value || '').trim();
      if (!text) return toast('اكتب أمراً أولاً', 'warn');
      try {
        await post('/api/v2/hub/org/room', { text: `⚡ [أمر سيادي من Nexus OS] ${text}` });
        inp.value = '';
        toast('وصل الأمر السيادي إلى رِواق الوكلاء ✅');
      } catch (e) { toast(`تعذّر الإرسال: ${e.message || e}`, 'bad'); }
    });
    el.querySelector('[data-nx-ext-discover]')?.addEventListener('click', async () => {
      const url = (el.querySelector('[data-nx-ext-url]')?.value || '').trim();
      if (!url) return toast('أدخل رابط الوكيل أولاً', 'warn');
      try {
        const r = await post('/api/v2/hub/org/external', { op: 'discover', url });
        if (r?.name) el.querySelector('[data-nx-ext-name]').value = r.name;
        if (r?.url) el.querySelector('[data-nx-ext-url]').value = r.url;
        toast(`تم اكتشاف الوكيل: ${r.name || 'OK'} ✅`);
      } catch (e) { toast(`فشل الاكتشاف: ${e.message || e}`, 'bad'); }
    });
    el.querySelector('[data-nx-ext-add]')?.addEventListener('click', async () => {
      const kind = el.querySelector('[data-nx-ext-kind]')?.value || 'a2a';
      const name = (el.querySelector('[data-nx-ext-name]')?.value || '').trim();
      const url = (el.querySelector('[data-nx-ext-url]')?.value || '').trim();
      const token = (el.querySelector('[data-nx-ext-token]')?.value || '').trim();
      if (!name || !url) return toast('اكتب اسم الوكيل ورابطه', 'warn');
      try {
        await post('/api/v2/hub/org/external', { op: 'add', kind, name, url, token: token || undefined });
        toast('تمت إضافة الوكيل الخارجي بنجاح ✅');
        VIEWS.nexus(el);
      } catch (e) { toast(`تعذّرت الإضافة: ${e.message || e}`, 'bad'); }
    });
    for (const btn of el.querySelectorAll('[data-nx-ext-toggle]')) {
      btn.addEventListener('click', async () => {
        try {
          await post('/api/v2/hub/org/external', { op: 'toggle', id: btn.getAttribute('data-nx-ext-toggle') });
          VIEWS.nexus(el);
        } catch (e) { toast(`خطأ: ${e.message || e}`, 'bad'); }
      });
    }
    for (const btn of el.querySelectorAll('[data-nx-ext-del]')) {
      btn.addEventListener('click', async () => {
        try {
          await post('/api/v2/hub/org/external', { op: 'remove', id: btn.getAttribute('data-nx-ext-del') });
          toast('تم حذف الوكيل الخارجي');
          VIEWS.nexus(el);
        } catch (e) { toast(`خطأ: ${e.message || e}`, 'bad'); }
      });
    }
  };
}
