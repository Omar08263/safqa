// Safqa Hub → «🎉 المناسبات» + «💬 الدردشات والإشراف».
// Events: create/schedule, theme + effect + banner + featured deals, opt-in campaign, preview link, auto on/off.
// Chats: stats, public rooms, reports queue, owner-approval proposals, moderation log, and the E2E support inbox
// (this browser holds the support device key in IndexedDB — the server never sees support conversations in clear).
import { play } from './asmr.js';
import { loadDevice, saveDeviceId, seal, open, safetyNumber } from './e2e.js';

export function installCommunity({ PAGES, VIEWS, api, post, esc, ago, toast }) {
  const at = PAGES.findIndex((p) => p[0] === 'moderation');
  PAGES.splice(at < 0 ? PAGES.length : at + 1, 0, ['events', '🎉', 'المناسبات'], ['chats', '💬', 'الدردشات والإشراف']);
  if (!document.querySelector('link[data-cm-css]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/community.css'; l.dataset.cmCss = '1'; document.head.append(l); }
  const num = (n) => `<bdi class="num">${Number(n ?? 0).toLocaleString('en-US')}</bdi>`;
  const run = async (fn) => { try { return await fn(); } catch (e) { play('no'); toast(`⚠️ ${e.message}`); return null; } };
  const local = (iso) => { if (!iso) return ''; const d = new Date(iso); const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  const when = (iso) => `<bdi>${new Date(iso).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' })}</bdi>`;
  const ST = { active: ['ok', 'شغالة دلوقتي'], scheduled: ['warn', 'متجدولة'], draft: ['mut', 'مسودة'], ended: ['mut', 'خلصت'] };

  // ---------------- 🎉 events ----------------
  let E = null;
  VIEWS.events = async (v) => {
    E = await api('/api/v2/hub/occasions');
    v.innerHTML = `<div class="card cm-top"><div class="cm-row"><h2 class="cm-h2">🎉 المناسبات</h2><button type="button" class="btn p" data-new>➕ مناسبة جديدة</button></div>
      <p class="small muted">كل مناسبة ليها ميعاد بداية ونهاية، وبتشتغل وتقفل لوحدها كل 10 دقايق. ليها ثيم وتأثير خاص وبانر وعروض مختارة، وحملة إشعارات للمشتركين اللي وافقوا بس (${num(E.optedIn)} مشترك دلوقتي). وتقدر تعاينها قبل ما تنزل.</p>
      <div class="cm-presets">${E.presets.map((p) => `<button type="button" class="cm-preset" data-preset="${esc(p.id)}" style="--pa:${esc(p.theme.accent)};--pb:${esc(p.theme.accent2)}"><b>${esc(p.ar)}</b><span class="small muted">${esc(p.dates)}</span></button>`).join('')}</div></div>
      <div id="evForm"></div>
      <div class="cm-list">${E.items.length ? E.items.map(evCard).join('') : '<div class="card cm-empty">لسه مفيش مناسبات. اختار قالب من فوق وابدأ.</div>'}</div>`;
    v.querySelector('[data-new]').onclick = () => form(v, null, 'custom');
    v.querySelectorAll('[data-preset]').forEach((b) => (b.onclick = () => { play('tap'); form(v, null, b.dataset.preset); }));
    v.querySelectorAll('.cm-ev').forEach((card) => {
      const ev = E.items.find((x) => x.id === card.dataset.id);
      card.querySelector('[data-edit]').onclick = () => form(v, ev, ev.kind);
      card.querySelector('[data-prev]').onclick = () => window.open(`${E.site}/?event-preview=${encodeURIComponent(ev.id)}&t=${encodeURIComponent(ev.previewToken)}`, '_blank', 'noopener');
      card.querySelectorAll('[data-to]').forEach((b) => (b.onclick = () => run(async () => { await post(`/api/v2/hub/occasions/${ev.id}/state`, { to: b.dataset.to }); play('ok'); toast('✅ اتغيرت حالة المناسبة'); VIEWS.events(v); })));
      card.querySelector('[data-camp]')?.addEventListener('click', () => run(async () => { if (!confirm(`هتتبعت تنبيه داخل الموقع لـ ${E.optedIn} مشترك وافقوا على الإشعارات بس. أكمّل؟`)) return; const r = await post(`/api/v2/hub/occasions/${ev.id}/campaign`, {}); play('ok'); toast(`📣 اتبعتت لـ ${r.sent} مشترك`); VIEWS.events(v); }));
      card.querySelector('[data-del]').onclick = () => run(async () => { if (!confirm('تمسح المناسبة دي؟')) return; await api(`/api/v2/hub/occasions/${ev.id}`, { method: 'DELETE' }); toast('🗑️ اتمسحت'); VIEWS.events(v); });
    });
  };
  function evCard(e) {
    const [cls, lab] = ST[e.status] || ['mut', e.status];
    const c = e.campaign || {};
    return `<div class="card cm-ev" data-id="${esc(e.id)}" style="--pa:${esc(e.theme.accent || '#888')};--pb:${esc(e.theme.accent2 || '#444')}">
      <div class="cm-ev-strip" aria-hidden="true"></div>
      <div class="cm-row"><b class="cm-t">${esc(e.name)}</b><span class="pill ${cls}">${lab}</span>${e.auto ? '<span class="pill mut">تلقائي</span>' : '<span class="pill mut">يدوي</span>'}</div>
      <div class="small muted">من ${when(e.startsAt)} لحد ${when(e.endsAt)}</div>
      <div class="cm-meta small"><span class="pill mut">✨ ${esc(e.theme.effect || 'none')}</span><span class="pill mut">🖼️ ${esc(e.banner.art || 'none')}</span><span class="pill mut">🛍️ ${num((e.deals.ids || []).length)} منتج${e.deals.query ? ` · «${esc(e.deals.query)}»` : ''}</span>
      <span class="pill ${c.sentAt ? 'ok' : c.enabled ? 'warn' : 'mut'}">📣 ${c.sentAt ? `اتبعتت لـ ${num(c.sent)}` : c.enabled ? (c.auto ? 'هتتبعت أول ما تبدأ' : 'جاهزة للإرسال') : 'من غير حملة'}</span></div>
      <p class="cm-banner-prev"><b>${esc(e.banner.title)}</b><br><span class="small">${esc(e.banner.subtitle || '')}</span></p>
      <div class="cm-row cm-actions"><button type="button" class="btn s p" data-prev>👁️ معاينة</button><button type="button" class="btn s" data-edit>✏️ تعديل</button>
      ${e.status !== 'active' ? '<button type="button" class="btn s" data-to="active">▶️ شغّل دلوقتي</button>' : '<button type="button" class="btn s" data-to="ended">⏹️ وقّف</button>'}
      ${c.enabled && !c.sentAt ? '<button type="button" class="btn s" data-camp>📣 ابعت الحملة</button>' : ''}<button type="button" class="btn s" data-del>🗑️</button></div></div>`;
  }
  function form(v, ev, kind) {
    const p = E.presets.find((x) => x.id === kind) || E.presets.at(-1);
    const t = { ...p.theme, ...(ev?.theme || {}) }; const b = { ...p.banner, ...(ev?.banner || {}) }; const d = ev?.deals || p.deals || {}; const c = ev?.campaign || {};
    const now = Date.now();
    const box = v.querySelector('#evForm');
    box.innerHTML = `<form class="card cm-form" id="evf"><h3 class="cm-h2">${ev ? '✏️ تعديل' : '➕ مناسبة جديدة'}: ${esc(p.ar)}</h3>
      <div class="cm-grid">
        <label>الاسم<input name="name" value="${esc(ev?.name || p.ar)}" maxlength="80" required></label>
        <label>البداية<input type="datetime-local" name="startsAt" value="${local(ev?.startsAt || new Date(now + 3600_000).toISOString())}" required></label>
        <label>النهاية<input type="datetime-local" name="endsAt" value="${local(ev?.endsAt || new Date(now + 7 * 86400_000).toISOString())}" required></label>
        <label>اللون الأساسي<input type="color" name="accent" value="${esc(t.accent)}"></label>
        <label>اللون التاني<input type="color" name="accent2" value="${esc(t.accent2)}"></label>
        <label>التأثير<select name="effect">${E.effects.map((x) => `<option ${x === t.effect ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <label>الشدة<select name="intensity">${[1, 2, 3].map((x) => `<option ${x === t.intensity ? 'selected' : ''} value="${x}">${['', 'خفيف', 'متوسط', 'قوي'][x]}</option>`).join('')}</select></label>
        <label>الرسمة<select name="art">${E.arts.map((x) => `<option ${x === b.art ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      </div>
      <div class="cm-grid">
        <label>عنوان البانر<input name="title" value="${esc(b.title)}" maxlength="80"></label>
        <label>السطر التاني<input name="subtitle" value="${esc(b.subtitle)}" maxlength="160"></label>
        <label>نص الزرار<input name="cta" value="${esc(b.cta)}" maxlength="40"></label>
        <label>رابط الزرار (جوه الموقع)<input name="href" value="${esc(b.href)}" dir="ltr" maxlength="200"></label>
        <label>عروض مختارة (أرقام منتجات بفاصلة)<input name="ids" value="${esc((d.ids || []).join(', '))}" dir="ltr"></label>
        <label>أو كلمة بحث للعروض<input name="query" value="${esc(d.query || '')}" maxlength="60"></label>
      </div>
      <div class="cm-checks"><label><input type="checkbox" name="tint" ${t.tint ? 'checked' : ''}> لون خفيف على خلفية الموقع</label><label><input type="checkbox" name="sound" ${t.sound ? 'checked' : ''}> نغمة ترحيب (لو الزائر مفعّل الأصوات)</label><label><input type="checkbox" name="auto" ${ev ? (ev.auto ? 'checked' : '') : 'checked'}> تشتغل وتقفل لوحدها في ميعادها</label><label><input type="checkbox" name="draft" ${ev?.status === 'draft' ? 'checked' : ''}> مسودة (مش هتظهر)</label></div>
      <fieldset class="cm-fs"><legend>📣 حملة الإشعارات (للمشتركين اللي وافقوا بس)</legend>
        <label><input type="checkbox" name="cEnabled" ${c.enabled ? 'checked' : ''}> فعّل الحملة</label> <label><input type="checkbox" name="cAuto" ${c.auto ? 'checked' : ''}> ابعتها لوحدها أول ما المناسبة تبدأ</label>
        <div class="cm-grid"><label>العنوان<input name="cTitle" value="${esc(c.title || b.title)}" maxlength="80"></label><label>النص<input name="cBody" value="${esc(c.body || b.subtitle)}" maxlength="240"></label></div>
        <p class="small muted">بتتبعت كتنبيه جوه الموقع بس، ومرة واحدة لكل مناسبة. مفيش إيميلات ولا نشر على تيليجرام.</p></fieldset>
      <div class="cm-row"><button class="btn p" type="submit">💾 احفظ</button><button class="btn" type="button" data-cancel>إلغاء</button></div></form>`;
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    box.querySelector('[data-cancel]').onclick = () => { box.innerHTML = ''; };
    box.querySelector('#evf').onsubmit = (e) => { e.preventDefault(); const f = new FormData(e.target); const g = (k) => f.get(k); const on = (k) => f.get(k) === 'on';
      const body = { kind, name: g('name'), startsAt: new Date(g('startsAt')).toISOString(), endsAt: new Date(g('endsAt')).toISOString(), auto: on('auto'), status: on('draft') ? 'draft' : undefined,
        theme: { accent: g('accent'), accent2: g('accent2'), effect: g('effect'), intensity: Number(g('intensity')), tint: on('tint'), sound: on('sound') },
        banner: { title: g('title'), subtitle: g('subtitle'), cta: g('cta'), href: g('href'), art: g('art') },
        deals: { ids: String(g('ids') || '').split(/[,\s]+/).filter(Boolean), query: g('query'), max: 6 },
        campaign: { enabled: on('cEnabled'), auto: on('cAuto'), title: g('cTitle'), body: g('cBody') } };
      run(async () => { await api(ev ? `/api/v2/hub/occasions/${ev.id}` : '/api/v2/hub/occasions', { method: ev ? 'PUT' : 'POST', body: JSON.stringify(body) }); play('ok'); toast('✅ اتحفظت المناسبة'); VIEWS.events(v); }); };
  }

  // ---------------- 💬 chats & moderation ----------------
  let tab = 'overview';
  VIEWS.chats = async (v) => {
    const tabs = [['overview', '📊 نظرة عامة'], ['reports', '🚩 البلاغات'], ['proposals', '⚖️ مستني موافقتك'], ['log', '📜 سجل الإشراف'], ['support', '🔒 الدعم المشفّر'], ['rooms', '🏠 الغرف']];
    v.innerHTML = `<div class="cm-tabs" role="tablist">${tabs.map(([id, ar]) => `<button type="button" class="cm-tab ${tab === id ? 'on' : ''}" role="tab" aria-selected="${tab === id}" data-tab="${id}">${ar}</button>`).join('')}</div><div id="cmBody"><div class="card">⏳</div></div>`;
    v.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; play('tap'); VIEWS.chats(v); }));
    const body = v.querySelector('#cmBody');
    await ({ overview, reports, proposals, log, support, rooms }[tab])(body, v);
  };
  async function overview(el) {
    const o = await api('/api/v2/hub/chat/overview');
    const s = o.stats;
    el.innerHTML = `<div class="cm-stats">${[['🔒 محادثات خاصة', s.dmConvs], ['🎧 محادثات دعم', s.supportConvs], ['📱 أجهزة مشفّرة', s.devices], ['🚩 بلاغات مفتوحة', s.reportsOpen], ['🤖 إجراءات الوكلاء (24 ساعة)', s.actions24h], ['⚖️ مستني موافقتك', s.proposalsPending]].map(([l, n]) => `<div class="card cm-stat"><span class="small muted">${l}</span><b>${num(n)}</b></div>`).join('')}</div>
      <div class="card"><h3 class="cm-h2">🛡️ وكلاء الإشراف الصارمين</h3><div class="cm-agents">${o.agents.map((a) => `<div class="cm-agent"><span>${a.emoji}</span><div><b>${esc(a.name)}</b><span class="small muted">${esc(a.role)}</span></div></div>`).join('')}</div>
      <p class="small"><b>بيعملوا لوحدهم:</b> ${o.limits.auto.map((x) => esc(x.ar)).join(' · ')} (أقصى مدة ${num(o.limits.maxAutoHours)} ساعة).</p>
      <p class="small"><b>محتاجين موافقتك:</b> ${o.limits.gated.map((x) => esc(x.ar)).join(' · ')}.</p>
      <p class="small muted">كل عقوبة ليها سبب ودليل وزرار تظلم، وكلها بتتسجل. الرسايل الخاصة مشفّرة، فمحدش يقدر يقراها، والإشراف عليها بيحصل بالبلاغات المتأكدة بس.${o.cached ? ' (الأرقام متخزنة لمدة 5 دقايق عشان نوفّر قراءات قاعدة البيانات)' : ''}</p></div>`;
  }
  async function reports(el) {
    const r = await api('/api/v2/hub/chat/reports?status=open');
    el.innerHTML = r.items.length ? r.items.map((x) => { const vd = (() => { try { return JSON.parse(x.ai_verdict || 'null'); } catch { return null; } })();
      return `<div class="card cm-rep" data-id="${esc(x.id)}"><div class="cm-row"><b>🚩 ${esc(x.target_name || x.target)}</b><span class="pill ${x.verified ? 'ok' : 'warn'}">${x.verified ? 'متأكد (مطابق للرسالة الأصلية)' : 'غير متأكد'}</span><span class="pill mut">${x.where_ === 'room' ? 'غرفة عامة' : x.where_ === 'support' ? 'دعم' : 'رسالة خاصة'}</span><span class="small muted">${ago(x.at)}</span></div>
      <blockquote class="cm-quote">${esc(x.text)}</blockquote><p class="small">المبلّغ: ${esc(x.reporter_name || x.reporter)}${x.reason ? ` · السبب: ${esc(x.reason)}` : ''}</p>
      ${vd ? `<p class="small muted">🤖 رأي الوكيل: خطورة ${num(vd.sev)}${vd.reasons?.length ? ` · ${esc(vd.reasons.join('، '))}` : ''}${vd.note ? ` · ${esc(vd.note)}` : ''}</p>` : ''}
      <div class="cm-row cm-actions">${[['warn', '⚠️ إنذار'], ['mute', '🔇 كتم ساعة'], ['hide', '🙈 إخفاء'], ['remove_link', '🛡️ حذف رابط'], ['slow', '🐢 تبطيء'], ['suspend', '⛔ إيقاف أسبوع'], ['ban', '🚫 حظر نهائي'], ['dismiss', '✖️ تجاهل']].map(([a, l]) => `<button type="button" class="btn s ${a === 'ban' || a === 'suspend' ? 'danger' : ''}" data-act="${a}">${l}</button>`).join('')}</div></div>`; }).join('') : '<div class="card cm-empty">🎉 مفيش بلاغات مفتوحة.</div>';
    el.querySelectorAll('.cm-rep').forEach((c) => c.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => run(async () => {
      const a = b.dataset.act;
      if ((a === 'ban' || a === 'suspend') && !confirm(a === 'ban' ? 'حظر نهائي؟ ده قرارك انت وهيتسجل في سجل الإدارة.' : 'إيقاف الحساب أسبوع؟')) return;
      await post(`/api/v2/hub/chat/reports/${c.dataset.id}`, { action: a, minutes: a === 'mute' ? 60 : a === 'slow' ? 120 : a === 'suspend' ? 7 * 1440 : 0 });
      play('ok'); toast('✅ اتنفذ'); c.remove();
    }))));
  }
  async function proposals(el) {
    const r = await api('/api/v2/hub/moderation/proposals?status=pending');
    el.innerHTML = `<div class="card small muted">الوكلاء مش مسموحلهم يحظروا نهائي، أو يوقفوا حساب أكتر من 24 ساعة، أو يمسحوا بيانات حد. أي حاجة زي دي بتستنى هنا لحد ما توافق أو ترفض.</div>` + (r.items.length ? r.items.map((p) => `<div class="card cm-prop" data-id="${esc(p.id)}"><div class="cm-row"><b>${esc(r.labels[p.action] || p.action)}</b><span class="pill warn">مستني</span><span class="small muted">${ago(p.at)} · الوكيل ${esc(p.agent)}</span></div>
      <p>العضو: <b>${esc(p.user_name || p.user_id)}</b>${p.user_handle ? ` <bdi dir="ltr">@${esc(p.user_handle)}</bdi>` : ''}${p.minutes ? ` · المدة المقترحة ${num(Math.round(p.minutes / 60))} ساعة` : ''}</p>
      <p class="small">السبب: ${esc(p.reason)}</p>${p.evidence ? `<blockquote class="cm-quote">${esc(p.evidence)}</blockquote>` : ''}
      <div class="cm-row cm-actions"><button type="button" class="btn s danger" data-yes>✅ موافق</button><button type="button" class="btn s" data-no>✖️ ارفض</button></div></div>`).join('') : '<div class="card cm-empty">مفيش اقتراحات مستنية.</div>');
    el.querySelectorAll('.cm-prop').forEach((c) => {
      c.querySelector('[data-yes]').onclick = () => run(async () => { if (!confirm('متأكد؟ القرار ده هيتنفذ على طول وهيتسجل باسمك.')) return; const x = await post(`/api/v2/hub/moderation/proposals/${c.dataset.id}`, { approve: true }); toast(x.ok ? '✅ اتنفذ' : x.note); c.remove(); });
      c.querySelector('[data-no]').onclick = () => run(async () => { await post(`/api/v2/hub/moderation/proposals/${c.dataset.id}`, { approve: false }); toast('اترفض'); c.remove(); });
    });
  }
  async function log(el) {
    const r = await api('/api/v2/hub/moderation/log');
    el.innerHTML = `<div class="card"><table class="cm-table"><thead><tr><th>الوقت</th><th>العضو</th><th>الإجراء</th><th>السبب</th><th>بواسطة</th><th>التظلم</th></tr></thead><tbody>${r.items.map((l) => `<tr><td class="small">${ago(l.at)}</td><td>${esc(l.user_name || l.user_id)}</td><td>${esc(r.labels[l.action] || l.action)}${l.minutes > 0 ? ` <span class="small muted">(${num(l.minutes >= 60 ? Math.round(l.minutes / 60) : l.minutes)} ${l.minutes >= 60 ? 'ساعة' : 'دقيقة'})</span>` : ''}</td><td class="small">${esc(l.reason)}</td><td class="small">${l.by_ === 'auto' ? `🤖 ${esc(l.agent)}` : '👤 الإدارة'}</td><td class="small">${l.appeal_status ? esc({ pending: '⏳', accepted: '✅ اتقبل', rejected: '❌ اترفض' }[l.appeal_status] || l.appeal_status) : '—'}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">لسه مفيش إجراءات.</td></tr>'}</tbody></table></div>`;
  }
  async function rooms(el) {
    const o = await api('/api/v2/hub/chat/overview');
    el.innerHTML = `<form class="card cm-row" id="newRoom"><input name="emoji" value="💬" maxlength="4" style="width:64px" aria-label="إيموجي"><input name="name" placeholder="اسم الغرفة الجديدة" maxlength="60" required><input name="topic" placeholder="موضوعها" maxlength="200"><button type="submit" class="btn p">➕ أضف غرفة</button></form>
      <div class="cm-list">${o.rooms.map((r) => `<div class="card"><div class="cm-row"><b>${esc(r.emoji || '💬')} ${esc(r.name)}</b><button type="button" class="btn s" data-room="${esc(r.id)}">👁️ آخر الرسايل</button></div><p class="small muted">${esc(r.topic || '')}</p><div data-msgs="${esc(r.id)}"></div></div>`).join('')}</div>`;
    el.querySelector('#newRoom').onsubmit = (e) => { e.preventDefault(); const f = new FormData(e.target); run(async () => { await post('/api/v2/hub/chat/rooms', Object.fromEntries(f)); toast('✅ الغرفة اتعملت'); rooms(el); }); };
    el.querySelectorAll('[data-room]').forEach((b) => (b.onclick = () => run(async () => {
      const box = el.querySelector(`[data-msgs="${CSS.escape(b.dataset.room)}"]`);
      const r = await api(`/api/v2/hub/chat/rooms/${encodeURIComponent(b.dataset.room)}/messages`);
      box.innerHTML = r.items.map((m) => `<div class="cm-msg ${m.status !== 'visible' ? 'hid' : ''}"><span class="small">${esc(m.text)}</span>${m.status === 'visible' && !m.author_id.startsWith('agent:') ? `<button type="button" class="btn s" data-hide="${esc(m.id)}">🙈</button>` : `<span class="pill mut">${esc(m.status)}</span>`}</div>`).join('') || '<p class="small muted">مفيش رسايل.</p>';
      box.querySelectorAll('[data-hide]').forEach((h) => (h.onclick = () => run(async () => { await post(`/api/v2/hub/chat/messages/${h.dataset.hide}/hide`, {}); toast('اتخفت واتسجلت كإنذار قابل للتظلم'); h.closest('.cm-msg').classList.add('hid'); h.remove(); })));
    })));
  }

  // ---------- 🔒 E2E support inbox (support device key lives in this browser only) ----------
  let supDev = null;
  async function supportDevice() {
    if (supDev?.id) return supDev;
    const d = await loadDevice('support');
    if (!d.id) { const r = await api('/api/v2/e2e/devices?as=support', { method: 'POST', body: JSON.stringify({ pub: d.pub, label: 'Hub' }) }); await saveDeviceId(d, r.id, r.fp); }
    supDev = d; return d;
  }
  let sockets = [];
  async function support(el) {
    sockets.forEach((s) => s.close()); sockets = [];
    if (!window.indexedDB || !crypto?.subtle) { el.innerHTML = '<div class="card">المتصفح ده مش بيدعم التشفير.</div>'; return; }
    const dev = await supportDevice();
    const r = await api('/api/v2/e2e/convs?as=support');
    el.innerHTML = `<div class="card small">🔒 محادثات الدعم متشفّرة من طرف لطرف. مفتاح الدعم الخاص متخزن في المتصفح ده بس${dev.fp ? ` (بصمته <bdi dir="ltr" class="mono">${esc(dev.fp)}</bdi>)` : ''}. الرسايل اللي اتبعتت قبل ما تفتح الـ Hub من هنا مش هتتفتح هنا. لو فتحت الـ Hub من جهاز تاني، هيتسجل كجهاز دعم جديد.</div>
      <div class="cm-sup"><div class="cm-sup-list">${r.items.map((c) => `<button type="button" class="cm-sup-item" data-c="${esc(c.id)}"><b>${esc(c.name || 'عضو')}</b><span class="small muted">${c.last_at ? ago(c.last_at) : 'جديدة'}</span></button>`).join('') || '<p class="small muted">مفيش محادثات دعم لسه.</p>'}</div><div class="cm-sup-pane" id="supPane"><p class="muted">اختار محادثة.</p></div></div>`;
    el.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => openConv(el.querySelector('#supPane'), b.dataset.c, dev)));
  }
  async function openConv(pane, id, dev) {
    sockets.forEach((s) => s.close()); sockets = [];
    const info = await api(`/api/v2/e2e/convs/${id}?as=support`);
    const h = await api(`/api/v2/e2e/convs/${id}/messages?as=support`);
    const sd = (m) => info.devices.find((d) => d.id === m.dev);
    const mine = info.devices.filter((d) => d.owner === 'support' && !d.revoked).map((d) => d.pub);
    const theirs = info.devices.filter((d) => d.owner !== 'support' && !d.revoked).map((d) => d.pub);
    pane.innerHTML = `<div class="cm-row"><b>${esc(info.other?.name || 'عضو')}</b><span class="small muted">رقم الأمان: <bdi dir="ltr" class="mono">${theirs.length ? esc(await safetyNumber(mine, theirs)) : '—'}</bdi></span></div><div class="cm-thread" id="thr"></div><form class="cm-row" id="supf"><input class="input" name="t" placeholder="رد مشفّر…" maxlength="4000" required style="flex:1"><button type="submit" class="btn p">إرسال 🔒</button></form>`;
    const thr = pane.querySelector('#thr');
    const seen = new Set();
    const bubble = (mine, text, at) => { const div = document.createElement('div'); div.className = `cm-bub ${mine ? 'me' : ''}`; div.textContent = text; const s = document.createElement('span'); s.className = 'small muted'; s.textContent = ` ${new Date(at).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' })}`; div.append(s); thr.append(div); thr.scrollTop = thr.scrollHeight; };
    const show = async (m) => { if (seen.has(m.id)) return; seen.add(m.id); const env = m.wraps ? await open(dev, id, m, sd(m)) : null; if (env?.k === 'reaction') return; bubble(m.sender === 'support', env ? env.t : '🔒 مش متشفّرة لجهاز الدعم ده', m.at); };
    for (const m of h.items) await show(m);
    try { const ws = new WebSocket(API_WS + info.ws); ws.onmessage = (e) => { try { const j = JSON.parse(e.data); if (j.t === 'msg') { show(j.m); if (j.m.sender !== 'support') play('bell'); } } catch { /* */ } }; sockets.push(ws); } catch { /* live updates optional */ }
    pane.querySelector('#supf').onsubmit = (e) => { e.preventDefault(); const t = new FormData(e.target).get('t'); run(async () => {
      const targets = info.devices.filter((d) => !d.revoked);
      if (!targets.some((d) => d.owner !== 'support')) { toast('العضو معندوش جهاز مشفّر شغال'); return; }
      const s = await seal(dev, id, 'support', targets, { t, k: 'text' });
      const r = await api(`/api/v2/e2e/convs/${id}/messages?as=support`, { method: 'POST', body: JSON.stringify(s) }); e.target.reset(); play('ok');
      if (r?.id && !seen.has(r.id)) { seen.add(r.id); bubble(true, String(t), r.at || Date.now()); }
    }); };
  }
  const API_WS = 'wss://safqa-api.safqaeg.workers.dev';
}
