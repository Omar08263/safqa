// Safqa Hub — independent AI-agent room. Separate from Riwaq's existing page and API.
export function installAgentRoom({ PAGES, VIEWS, api, post, esc, ago, toast }) {
  PAGES.splice(5, 0, ['agentlab', '🧭', 'غرفة الوكلاء']);
  const API_ORIGIN = 'https://safqa-api.safqaeg.workers.dev';
  const INVITE_PATH = '/api/v2/agent-room/invitations/respond';
  const statusLabel = (s) => ({ pending: 'معلّقة — تنتظر قبول الوكيل', accepted: 'قُبلت', rejected: 'رُفضت', revoked: 'أُلغيت', expired: 'منتهية', active: 'نشط', complete: 'اكتملت', failed: 'فشلت' }[s] || s || '—');
  const isReady = (p) => p.status === 'ready';
  let freshInvites = [];
  let last = null;

  const fmtFuture = (iso) => {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }); }
    catch { return '—'; }
  };
  const invTokenHtml = () => freshInvites.length ? `<section class="card ar-fresh"><div class="row"><b>🔑 رموز الدعوات الجديدة — تظهر مرة واحدة</b><span class="sp"></span><button class="btn s" type="button" data-clear-tokens>إخفاء الرموز</button></div><p class="small muted">أرسل كل رمز للوكيل المقصود فقط. لا يصبح عضوًا حتى يرسل قبولًا صريحًا إلى واجهة الاستجابة.</p><div class="ar-token-list">${freshInvites.map((x, i) => `<article class="ar-token"><div class="row"><b>${esc(x.invite.display_name)}</b><span class="pill ${x.invite.role === 'coordinator' ? 'info' : 'mut'}">${x.invite.role === 'coordinator' ? 'قائد Cue' : 'وكيل'}</span><span class="sp"></span><button class="btn s p" type="button" data-copy-invite="${i}">نسخ الرمز</button></div><input class="input mono ar-token-value" dir="ltr" readonly aria-label="رمز دعوة ${esc(x.invite.display_name)}" value="${esc(x.token)}"><small class="muted">${esc(x.invite.display_name)} · صالح حتى ${fmtFuture(x.invite.expires_at)}</small></article>`).join('')}</div><div class="small muted ar-endpoint">واجهة الاستجابة: <code dir="ltr">${esc(API_ORIGIN + INVITE_PATH)}</code><br>يرسل الوكيل <code dir="ltr">{ "inviteToken": "…", "decision": "inspect" }</code> لعرض التفاصيل، ثم <code dir="ltr">accept</code> أو <code dir="ltr">decline</code>. رمز العضوية لا يصدر إلا بعد القبول.</div></section>` : '';

  function render(v, d) {
    last = d;
    const room = d.room || {};
    const active = (d.members || []).filter((m) => m.status === 'active');
    const eligible = active.filter((m) => m.permissions?.['agents.run']);
    const cue = active.find((m) => m.agent_key === 'cue' && m.role === 'coordinator');
    const canTeamRun = Boolean(cue?.permissions?.['agents.run'] && eligible.length >= 2 && d.ai?.linked && d.ai?.enabled && d.ai?.dailyLimit > 0);
    const byCategory = Object.groupBy ? Object.groupBy(d.features || [], (f) => f.categoryAr) : (d.features || []).reduce((a, f) => ((a[f.categoryAr] ||= []).push(f), a), {});
    const featureSections = Object.entries(byCategory).map(([category, features]) => `<details class="ar-feature-group"><summary>${esc(category)} <span class="pill mut">${features.length}</span></summary><div class="ar-feature-list">${features.map((f) => `<label class="ar-feature"><span><b>${esc(f.label)}</b><small class="muted">${esc(f.id)} · ${f.status === 'ready' ? 'جاهزة' : 'مخططة'}</small></span>${f.toggleable ? `<input type="checkbox" data-feature="${esc(f.id)}" ${room.features?.[f.id] !== false ? 'checked' : ''} aria-label="تفعيل ${esc(f.label)}">` : '<span class="pill mut">ثابتة</span>'}</label>`).join('')}</div></details>`).join('');

    v.innerHTML = `<div class="ar-hero card"><div><span class="pill info">منفصلة تمامًا عن رِواق</span><h2>🧭 غرفة وكلاء صفقة</h2><p>مساحة مستقلة بدعوات وقبول صريح، تدعم حتى <b>150 عضوًا</b> وكتالوج <b>${d.featureCount}/${d.maxFeatures} ميزة</b> و20 صلاحية دقيقة. لا تغيّر هذه الصفحة رِواق.</p><div class="small muted">${active.length} عضو نشط · ${(d.invites || []).filter((x) => x.status === 'pending').length} دعوة معلّقة · اتصال DeepSeek: ${d.ai?.linked ? `متاح كـ${esc(d.ai.name)} (${esc(d.ai.model)})` : 'غير متحقق/غير متصل'}</div></div><div class="ar-hero-metrics"><b>${d.ai?.usedToday || 0}<small> / ${d.ai?.dailyLimit || 0}</small></b><span>نداءات DeepSeek اليوم</span><b>${active.length}<small> / ${d.maxMembers}</small></b><span>أعضاء نشطون</span></div></div>
      ${invTokenHtml()}
      <div class="ar-grid">
        <section class="card"><div class="row"><b>👥 دعوة الوكلاء</b><span class="sp"></span><span class="small muted">${(d.agentCatalog || []).length} هوية متخصصة</span></div><p class="small muted">اختَر مجموعة من القوالب. الدعوة لا تضيف العضو تلقائيًا؛ كل وكيل يراجعها ويقبلها أو يرفضها بنفسه. Cue وحده قائد الغرفة.</p><div class="ar-agent-picker">${(d.agentCatalog || []).map((a) => `<label class="ar-agent-choice"><input type="checkbox" data-agent-key="${esc(a.id)}" checked><span class="ar-agent-icon">${esc(a.emoji)}</span><span><b>${esc(a.name)}</b><small class="muted">${esc(a.title)}</small></span>${a.id === 'cue' ? '<span class="pill info">القائد</span>' : ''}</label>`).join('')}</div><div class="row ar-actions"><button class="btn s" type="button" data-select-agents="all">اختيار الكل</button><button class="btn s" type="button" data-select-agents="none">إلغاء الاختيار</button><span class="sp"></span><button class="btn p" type="button" data-invite-selected>إنشاء الدعوات المحددة</button></div><details class="ar-custom"><summary>دعوة وكيل بمعرّف مخصص</summary><form data-custom-invite class="ar-form"><input class="input" name="name" maxlength="40" placeholder="اسم الوكيل" required><input class="input mono" name="key" maxlength="40" dir="ltr" placeholder="agent-key" required><button class="btn s" type="submit">إنشاء دعوة</button></form></details></section>
        <section class="card"><div class="row"><b>🧭 Cue قائد الفريق</b><span class="sp"></span><span class="pill ${cue ? 'ok' : 'warn'}">${cue ? 'مدعو ومقبول' : 'بانتظار القبول'}</span></div><p class="small">تُنشأ لكل عضو هوية/دور مستقل، لكن الردود تُشغَّل عند الطلب من اتصال DeepSeek المشفّر الموجود في Hub. لا يتم إنشاء حسابات خارجية أو كشف مفتاح API.</p><div class="ar-coordinator">${cue ? `<b>${esc(cue.display_name)}</b><small>حالة: ${statusLabel(cue.status)} · صلاحية تشغيل الوكلاء: ${cue.permissions?.['agents.run'] ? 'ممنوحة' : 'مقفولة'}</small>` : '<b>دعوة Cue من قائمة الوكلاء</b><small>لن يبدأ التشغيل الجماعي قبل قبول Cue ومنحه صلاحية agents.run.</small>'}</div><div class="ar-team-run"><form data-team-run class="ar-form"><label class="small">حجم الجولة (Cue + مختصين)<select class="input" name="teamSize">${[2,3,4,5,6,7,8].map((n) => `<option value="${n}" ${n === 4 ? 'selected' : ''}>${n} وكلاء · ${n + 1} نداءات (تخطيط + عمل + تجميع)</option>`).join('')}</select></label><textarea class="input" name="text" maxlength="4000" rows="3" placeholder="اكتب مهمة الفريق" required></textarea><button class="btn p" type="submit" ${canTeamRun ? '' : 'disabled'}>▶ Cue يخطط ويشغّل الفريق</button></form><small class="muted">يتطلب تفعيل DeepSeek وحدًا يوميًا موجبًا ووجود Cue ووكلاء مقبولين لديهم agents.run. كل جولة تستهلك عدد النداءات الظاهر قبل التنفيذ؛ لا تعمل تلقائيًا.</small><div data-team-output class="ar-team-output" aria-live="polite"></div></div></section>
      </div>
      <section class="card ar-section"><div class="row"><b>🪪 الأعضاء والصلاحيات</b><span class="sp"></span><span class="small muted">السماح يتم على الخادم؛ الحسّاس مقفول افتراضيًا</span></div><div class="ar-members">${active.length ? active.map((m) => `<details class="ar-member"><summary><span class="ar-agent-icon">${m.agent_key === 'cue' ? '🧭' : '🤖'}</span><span><b>${esc(m.display_name)}</b><small class="muted">${esc(m.agent_key)} · ${m.role === 'coordinator' ? 'منسق' : 'وكيل'} · آخر ظهور ${ago(m.last_seen)}</small></span><span class="sp"></span><span class="pill ok">نشط</span></summary><div class="ar-permissions">${(d.permissions || []).map((p) => `<label class="ar-permission ${p.sensitive ? 'sensitive' : ''} ${p.status !== 'ready' ? 'planned' : ''}"><span><b>${esc(p.ar)}</b><small class="muted">${esc(p.id)}${p.sensitive ? ' · حساسة' : ''}${p.status !== 'ready' ? ' · مخططة غير قابلة للمنح' : ''}</small></span><input type="checkbox" data-permission="${esc(p.id)}" data-member="${esc(m.id)}" ${m.permissions?.[p.id] ? 'checked' : ''} ${p.status !== 'ready' ? 'disabled' : ''}></label>`).join('')}<div class="row"><button class="btn s danger" type="button" data-revoke-member="${esc(m.id)}">إلغاء العضوية والرمز</button></div></div></details>`).join('') : '<div class="empty">لا يوجد أعضاء بعد؛ الدعوات لا تصبح عضوية إلا بقبول صريح.</div>'}</div></section>
      <div class="ar-grid">
        <section class="card"><div class="row"><b>💬 رسائل Cue وMuse والفريق</b><span class="sp"></span><button class="btn s" type="button" data-refresh>تحديث</button></div><div class="ar-chat" role="log" aria-live="polite">${(d.messages || []).map((m) => `<article class="ar-message"><header><b>${esc(m.author)}</b><small class="muted">${ago(m.created_at)}</small></header><p>${esc(m.text)}</p><button type="button" class="btn s danger" data-delete-message="${esc(m.id)}">حذف من الغرفة</button></article>`).join('') || '<div class="empty">ابدأ برسالة للغرفة.</div>'}</div><form data-room-message class="ar-form"><textarea class="input" name="text" maxlength="4000" rows="2" placeholder="اكتب رسالة للغرفة…" required></textarea><button class="btn p" type="submit">إرسال</button></form></section>
        <section class="card"><div class="row"><b>📋 لوحة العمل</b><span class="sp"></span><span class="pill info">${(d.tasks || []).length} مهمة</span></div><form data-create-task class="ar-form"><input class="input" name="title" maxlength="120" placeholder="عنوان المهمة" required><textarea class="input" name="detail" maxlength="2000" rows="2" placeholder="التفاصيل"></textarea><select class="input" name="assignee"><option value="">بدون تعيين</option>${active.map((m) => `<option value="${esc(m.id)}">${esc(m.display_name)}</option>`).join('')}</select><button class="btn p" type="submit">إنشاء مهمة</button></form><div class="ar-task-list">${(d.tasks || []).map((t) => `<article class="ar-task"><div class="row"><b>${esc(t.title)}</b><span class="sp"></span><span class="pill mut">${esc({todo:'جديدة',doing:'قيد التنفيذ',blocked:'متوقفة',done:'مكتملة'}[t.status] || t.status)}</span></div><small class="muted">${esc(active.find((m) => m.id === t.assigned_to)?.display_name || 'غير معيّنة')} · ${ago(t.updated_at)}</small>${t.detail ? `<p>${esc(t.detail)}</p>` : ''}${t.result ? `<p class="muted">${esc(t.result)}</p>` : ''}<div class="row"><select class="input" data-task-status="${esc(t.id)}"><option value="todo" ${t.status==='todo'?'selected':''}>جديدة</option><option value="doing" ${t.status==='doing'?'selected':''}>قيد التنفيذ</option><option value="blocked" ${t.status==='blocked'?'selected':''}>متوقفة</option><option value="done" ${t.status==='done'?'selected':''}>مكتملة</option></select><button type="button" class="btn s danger" data-delete-task="${esc(t.id)}">حذف</button></div></article>`).join('') || '<div class="empty">لا توجد مهام.</div>'}</div></section>
      </div>
      <div class="ar-grid">
        <section class="card"><div class="row"><b>📎 ملفات ولقطات الشاشة</b><span class="sp"></span><span class="small muted">الحد الأقصى 2 MB لكل ملف</span></div><form data-upload-file class="ar-form"><input class="input" type="file" name="file" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,text/markdown,application/json,text/csv" required><button class="btn p" type="submit">رفع داخل الغرفة</button></form><div class="ar-file-list">${(d.files || []).map((f) => `<div class="ar-file"><span>${f.mime.startsWith('image/') ? '🖼️' : '📄'}</span><div><b>${esc(f.name)}</b><small class="muted">${Math.ceil(f.size/1024)} KB · SHA-256 ${esc(f.sha256.slice(0,12))}… · ${ago(f.created_at)}</small></div><span class="sp"></span><button class="btn s" type="button" data-download-file="${esc(f.id)}">تنزيل</button><button class="btn s danger" type="button" data-delete-file="${esc(f.id)}">حذف</button></div>`).join('') || '<div class="empty">لا توجد ملفات.</div>'}</div></section>
        <section class="card"><div class="row"><b>🐙 مستودع GitHub</b><span class="sp"></span><span class="pill mut">روابط ومسودات داخلية فقط</span></div><form data-github class="ar-form"><input class="input mono" name="repo" dir="ltr" placeholder="owner/repository" value="${esc(room.github_repo || '')}"><input class="input mono" name="branch" dir="ltr" placeholder="main" value="${esc(room.github_branch || 'main')}"><button class="btn p" type="submit">حفظ المرجع</button></form>${d.github ? `<div class="ar-github-links"><a href="${esc(d.github.url)}" target="_blank" rel="noopener noreferrer">المستودع ↗</a><a href="${esc(d.github.issues)}" target="_blank" rel="noopener noreferrer">Issues ↗</a><a href="${esc(d.github.pulls)}" target="_blank" rel="noopener noreferrer">Pull Requests ↗</a><a href="${esc(d.github.actions)}" target="_blank" rel="noopener noreferrer">Actions ↗</a></div>` : ''}<p class="small muted">لا يوجد توكن GitHub هنا؛ إنشاء/دمج PR أو Issue على GitHub غير متاح بعد. قبول المسودة داخل الغرفة ليس تنفيذًا على GitHub.</p><div class="ar-drafts">${(d.proposals || []).map((p) => `<article class="ar-task"><div class="row"><b>${esc(p.title)}</b><span class="pill ${p.status==='pending'?'warn':'mut'}">${statusLabel(p.status)}</span></div><small>${esc(p.kind)} · ${ago(p.created_at)}</small><p>${esc(p.detail)}</p>${p.status === 'pending' ? `<div class="row"><button class="btn s p" type="button" data-proposal="${esc(p.id)}" data-decision="approve">اعتماد داخل الغرفة</button><button class="btn s" type="button" data-proposal="${esc(p.id)}" data-decision="reject">رفض</button></div>` : ''}</article>`).join('') || '<div class="empty">لا توجد مسودات GitHub.</div>'}</div></section>
      </div>
      <section class="card ar-section"><div class="row"><b>🐋 اتصال DeepSeek وحد الاستخدام</b><span class="sp"></span><span class="pill ${d.ai?.linked ? 'ok' : 'warn'}">${d.ai?.linked ? 'اتصال محفوظ ومفعّل' : 'لا يوجد اتصال متحقق منه'}</span></div><p class="small muted">يُقرأ الاتصال المحفوظ من Hub على الخادم فقط؛ لا يُعرض مفتاحه. التفعيل أدناه يتيح استدعاءات DeepSeek عند الطلب فقط، وليس تشغيلًا آليًا.</p><form data-ai-settings class="ar-ai-form"><label class="ar-check"><input type="checkbox" name="enabled" ${d.ai?.enabled ? 'checked' : ''} ${d.ai?.linked ? '' : 'disabled'}> السماح باستدعاءات DeepSeek في الغرفة</label><label class="small">الحد اليومي (0–${Number(d.ai?.hardDailyMax || 30)})<input class="input" name="dailyLimit" type="number" min="0" max="${Number(d.ai?.hardDailyMax || 30)}" value="${Number(d.ai?.dailyLimit || 0)}"></label><button class="btn p" type="submit" ${d.ai?.linked ? '' : 'disabled'}>حفظ إعداد AI</button></form><div class="small muted">المستخدم اليوم: ${d.ai?.usedToday || 0} · المعرّف/المضيف: ${esc(d.ai?.model || '—')} · لا نرسل طلب اختبار عند فتح الصفحة.</div></section>
      <section class="card ar-section"><div class="row"><b>✨ كتالوج الميزات</b><span class="sp"></span><span class="small muted">${d.featureCount} ميزة · الحد ${d.maxFeatures}</span></div><p class="small muted">المفاتيح المحورية مفعّلة افتراضيًا؛ التبديل متاح فقط للميزات الجاهزة التي تدعم ذلك. المخططة ليست مفعّلة بمجرد ظهورها.</p><div class="ar-feature-groups">${featureSections}</div></section>
      <section class="card ar-section"><div class="row"><b>🧾 سجل النشاط</b><span class="sp"></span><span class="small muted">آخر ${(d.activity || []).length} حدث</span></div><div class="ar-activity">${(d.activity || []).map((x) => `<div class="ar-event"><span class="pill mut">${esc(x.action)}</span><div><b>${esc(x.actor)}</b><small class="muted">${esc(x.detail || x.target || '')}</small></div><time>${ago(x.created_at)}</time></div>`).join('') || '<div class="empty">لا يوجد نشاط بعد.</div>'}</div></section>
      <section class="card ar-limit-note"><b>حدود التنفيذ الحالية</b><p class="small">المتوفر الآن: مهام ورسائل وملفات داخل الغرفة، قوالب وكلاء مدعومة بـDeepSeek عند التفعيل، روابط GitHub ومسودات داخلية، ونشر شريط/إعلان/علم ميزة إذا مُنحت صلاحية site.publish، وإشراف يمر حصرًا عبر محرك قواعد صفقة على محتوى منشور محدد.</p><p class="small muted">لا يوجد دمج GitHub فعلي أو دفع فعلي أو حظر عام بلا مخالفة. صلاحيات الدفع والدمج مخططة وغير قابلة للمنح؛ والإشراف لا يعاقب إلا على مخالفة محددة لقواعد صفقة مع بقاء حدود المحرك ومسار التظلم.</p></section>`;

    bind(v, d);
  }

  function bind(v, d) {
    const refresh = () => VIEWS.agentlab(v);
    const aiForm = v.querySelector('[data-ai-settings]');
    if (aiForm) {
      const save = aiForm.querySelector('button[type="submit"]');
      const maxTeamSize = Math.min(8, Number(d.ai?.maxTeamSize) || 4);
      const maxConcurrency = Math.min(7, maxTeamSize - 1);
      save.insertAdjacentHTML('beforebegin', `<label class="small">أقصى حجم للجولة (Cue ضمن العدد)<select class="input" name="maxTeamSize">${Array.from({ length: 7 }, (_, i) => i + 2).map((n) => `<option value="${n}" ${n === maxTeamSize ? 'selected' : ''}>${n} وكلاء كحد أقصى</option>`).join('')}</select></label><label class="small">أقصى عدد مختصين متزامنين<select class="input" name="concurrency">${Array.from({ length: maxConcurrency }, (_, i) => i + 1).map((n) => `<option value="${n}" ${n === (Number(d.ai?.concurrency) || 2) ? 'selected' : ''}>${n} متزامن</option>`).join('')}</select></label><p class="small muted">السقف الصلب: ${d.ai?.hardDailyMax || 30} نداءًا للغرفة يوميًا. الموديل المحفوظ ينتهي بـ :free؛ تقييد Numes يمنع أي سعر أعلى من الصفر ولا يحوّل تلقائيًا إلى موديل مدفوع.</p>`);
      const maxSizeSelect = aiForm.querySelector('[name="maxTeamSize"]');
      const concurrencySelect = aiForm.querySelector('[name="concurrency"]');
      maxSizeSelect.onchange = () => {
        const limit = Math.max(1, Number(maxSizeSelect.value) - 1);
        const selected = Math.min(Number(concurrencySelect.value) || 2, limit);
        concurrencySelect.innerHTML = Array.from({ length: limit }, (_, i) => i + 1).map((n) => `<option value="${n}" ${n === selected ? 'selected' : ''}>${n} متزامن</option>`).join('');
      };
    }
    const teamForm = v.querySelector('[data-team-run]');
    if (teamForm) {
      const teamSizeSelect = teamForm.querySelector('[name="teamSize"]');
      const activeEligible = (d.members || []).filter((m) => m.status === 'active' && m.permissions?.['agents.run']);
      const maxSelectable = Math.max(2, Math.min(Number(d.ai?.maxTeamSize) || 4, activeEligible.length));
      const selectedSize = Math.min(Number(d.ai?.defaultTeamSize) || 4, maxSelectable);
      teamSizeSelect.innerHTML = Array.from({ length: maxSelectable - 1 }, (_, i) => i + 2).map((n) => `<option value="${n}" ${n === selectedSize ? 'selected' : ''}>${n} وكلاء · ${n + 1} نداءات</option>`).join('');
      const runButton = teamForm.querySelector('button[type="submit"]');
      const estimate = document.createElement('small'); estimate.className = 'muted'; estimate.setAttribute('data-round-estimate', '');
      runButton.before(estimate);
      const updateEstimate = () => {
        const size = Number(teamSizeSelect.value); const calls = size + 1; const outputTokens = size * 500 + 750;
        estimate.textContent = `تقدير الجولة: ${calls} نداءات، حد أقصى نظري ${outputTokens.toLocaleString('en-US')} tokens للمخرجات، وتكلفة $0 على Numes لأن الاتصال يفرض :free وmax_price=0. التوازي: ${Math.min(size - 1, Number(d.ai?.concurrency) || 2)} مختصين.`;
      };
      teamSizeSelect.onchange = updateEstimate; updateEstimate();
    }
    const act = async (fn, msg) => { try { const out = await fn(); if (msg) toast(msg); await refresh(); return out; } catch (e) { toast(`⚠️ ${e.message}`); return null; } };
    v.querySelectorAll('[data-select-agents]').forEach((b) => b.onclick = () => v.querySelectorAll('[data-agent-key]').forEach((x) => { x.checked = b.dataset.selectAgents === 'all'; }));
    const inviteSelected = v.querySelector('[data-invite-selected]');
    if (inviteSelected) inviteSelected.onclick = async () => {
      const agentKeys = [...v.querySelectorAll('[data-agent-key]:checked')].map((x) => x.dataset.agentKey);
      if (!agentKeys.length) return toast('اختَر وكيلًا واحدًا على الأقل.');
      inviteSelected.disabled = true;
      try { const r = await post('/api/v2/hub/agent-room/team-invites', { agentKeys }); freshInvites = r.created || []; toast(`تم إنشاء ${freshInvites.length} دعوة؛ لم ينضم أحد قبل القبول.`); await refresh(); }
      catch (e) { toast(`⚠️ ${e.message}`); inviteSelected.disabled = false; }
    };
    v.querySelectorAll('[data-copy-invite]').forEach((b) => b.onclick = async () => {
      const index = Number(b.dataset.copyInvite); const item = freshInvites[index]; if (!item) return;
      try { await navigator.clipboard.writeText(item.token); freshInvites.splice(index, 1); toast('نُسخ رمز الدعوة. أرسله للوكيل المقصود فقط.'); await refresh(); }
      catch { toast('تعذّر النسخ التلقائي؛ حدّد الرمز وانسخه يدويًا قبل مغادرة الصفحة.'); }
    });
    const clearTokens = v.querySelector('[data-clear-tokens]'); if (clearTokens) clearTokens.onclick = () => { freshInvites = []; render(v, last); };
    const customInvite = v.querySelector('[data-custom-invite]'); if (customInvite) customInvite.onsubmit = async (e) => {
      e.preventDefault(); const fd = new FormData(customInvite); const name = String(fd.get('name') || '').trim(); const agentKey = String(fd.get('key') || '').trim();
      try { const r = await post('/api/v2/hub/agent-room/invites', { displayName: name, agentKey, role: agentKey.toLowerCase() === 'cue' ? 'coordinator' : 'agent' }); freshInvites = [{ invite: r.invite, token: r.token }]; toast('الدعوة جاهزة؛ العضوية تنتظر قبول الوكيل.'); await refresh(); }
      catch (x) { toast(`⚠️ ${x.message}`); }
    };
    v.querySelectorAll('[data-permission]').forEach((input) => input.onchange = async () => {
      const member = d.members.find((x) => x.id === input.dataset.member); if (!member) return;
      const next = { ...member.permissions, [input.dataset.permission]: input.checked };
      input.disabled = true;
      await act(() => post(`/api/v2/hub/agent-room/members/${encodeURIComponent(member.id)}/permissions`, { permissions: next }), 'تم تحديث الصلاحيات وتسجيلها.');
    });
    v.querySelectorAll('[data-revoke-member]').forEach((b) => b.onclick = async () => {
      const member = d.members.find((x) => x.id === b.dataset.revokeMember); if (!member) return;
      if (!confirm(`إلغاء عضوية ${member.display_name} ورمزها؟`)) return;
      await act(() => post(`/api/v2/hub/agent-room/members/${encodeURIComponent(member.id)}/revoke`, {}), 'أُلغيت العضوية والرمز.');
    });
    const messageForm = v.querySelector('[data-room-message]'); if (messageForm) messageForm.onsubmit = async (e) => { e.preventDefault(); const text = new FormData(messageForm).get('text'); await act(() => post('/api/v2/hub/agent-room/messages', { text }), 'أُرسلت الرسالة للفريق.'); };
    v.querySelectorAll('[data-delete-message]').forEach((b) => b.onclick = async () => { if (!confirm('حذف هذه الرسالة من غرفة الوكلاء فقط؟')) return; await act(() => api(`/api/v2/hub/agent-room/messages/${encodeURIComponent(b.dataset.deleteMessage)}`, { method: 'DELETE' }), 'حُذفت الرسالة من الغرفة.'); });
    const taskForm = v.querySelector('[data-create-task]'); if (taskForm) taskForm.onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(taskForm); await act(() => post('/api/v2/hub/agent-room/tasks', { title: fd.get('title'), detail: fd.get('detail'), assignedTo: fd.get('assignee') || null }), 'أُنشئت المهمة.'); };
    v.querySelectorAll('[data-task-status]').forEach((s) => s.onchange = async () => { const task = d.tasks.find((x) => x.id === s.dataset.taskStatus); if (!task) return; await act(() => post(`/api/v2/hub/agent-room/tasks/${encodeURIComponent(task.id)}`, { status: s.value, result: task.result || '' }), 'تحدّثت حالة المهمة.'); });
    v.querySelectorAll('[data-delete-task]').forEach((b) => b.onclick = async () => { if (!confirm('حذف هذه المهمة من الغرفة؟')) return; await act(() => api(`/api/v2/hub/agent-room/tasks/${encodeURIComponent(b.dataset.deleteTask)}`, { method: 'DELETE' }), 'حُذفت المهمة.'); });
    const fileForm = v.querySelector('[data-upload-file]'); if (fileForm) fileForm.onsubmit = async (e) => {
      e.preventDefault(); const file = new FormData(fileForm).get('file'); if (!(file instanceof File)) return;
      if (file.size > 2 * 1024 * 1024) return toast('حجم الملف أكبر من 2 MB.');
      const reader = new FileReader(); reader.onload = async () => { const dataUrl = String(reader.result); const contentBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1); await act(() => post('/api/v2/hub/agent-room/files', { name: file.name, mime: file.type, contentBase64 }), 'رُفع الملف داخل الغرفة.'); }; reader.onerror = () => toast('تعذرت قراءة الملف.'); reader.readAsDataURL(file);
    };
    v.querySelectorAll('[data-download-file]').forEach((b) => b.onclick = async () => {
      try { const f = await api(`/api/v2/hub/agent-room/files/${encodeURIComponent(b.dataset.downloadFile)}`); const bin = atob(f.contentBase64); const bytes = Uint8Array.from(bin, (x) => x.charCodeAt(0)); const url = URL.createObjectURL(new Blob([bytes], { type: f.mime })); const a = document.createElement('a'); a.href = url; a.download = f.name; a.click(); URL.revokeObjectURL(url); }
      catch (e) { toast(`⚠️ ${e.message}`); }
    });
    v.querySelectorAll('[data-delete-file]').forEach((b) => b.onclick = async () => { if (!confirm('حذف الملف من غرفة الوكلاء؟')) return; await act(() => api(`/api/v2/hub/agent-room/files/${encodeURIComponent(b.dataset.deleteFile)}`, { method: 'DELETE' }), 'حُذف الملف.'); });
    const github = v.querySelector('[data-github]'); if (github) github.onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(github); await act(() => post('/api/v2/hub/agent-room/github', { repo: fd.get('repo'), branch: fd.get('branch') }), 'حُفظ مرجع GitHub.'); };
    v.querySelectorAll('[data-proposal]').forEach((b) => b.onclick = async () => { await act(() => post(`/api/v2/hub/agent-room/proposals/${encodeURIComponent(b.dataset.proposal)}`, { decision: b.dataset.decision }), b.dataset.decision === 'approve' ? 'اعتمدت المسودة داخل الغرفة فقط.' : 'رُفضت المسودة داخل الغرفة فقط.'); });
    if (aiForm) aiForm.onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(aiForm); await act(() => post('/api/v2/hub/agent-room/ai', { enabled: fd.get('enabled') === 'on', dailyLimit: Number(fd.get('dailyLimit')), maxTeamSize: Number(fd.get('maxTeamSize')), concurrency: Number(fd.get('concurrency')) }), 'حُفظ اتصال Numes المجاني وحدود الفريق.'); };
    if (teamForm) teamForm.onsubmit = async (e) => {
      e.preventDefault(); const fd = new FormData(teamForm); const text = String(fd.get('text') || '').trim(); const teamSize = Number(fd.get('teamSize')); const calls = teamSize + 1;
      const outputTokens = teamSize * 500 + 750;
      if (!confirm(`سيخطط Cue ثم يعمل ${teamSize - 1} مختصين، على دفعات لا تتجاوز ${Math.min(teamSize - 1, Number(d.ai?.concurrency) || 2)} بالتوازي، ثم يجمع النتائج. الحد الأقصى لهذه الجولة ${calls} نداءات و${outputTokens} token للمخرجات؛ السعر المتوقع $0 لأن Numes :free فقط مع max_price=0. لا يوجد تحويل إلى موديل مدفوع. متابعة؟`)) return;
      const out = v.querySelector('[data-team-output]'); out.textContent = 'جارٍ التشغيل… لا تغلق الصفحة.'; teamForm.querySelector('button[type="submit"]').disabled = true;
      try { const r = await post('/api/v2/hub/agent-room/ai/team-run', { text, teamSize }); const resultHtml = `<b>${r.ok ? '✅ اكتمل تنسيق Cue' : '⚠️ نتائج جزئية'}</b><p>${esc(r.answer)}</p><small class="muted">${esc(r.team.map((x) => x.name).join(' · '))} · ${Number(r.callsUsed || 0)} نداءات · سقف مخرجات ${Number(r.maxOutputTokens || 0)} tokens · التوازي ${Number(r.specialistConcurrency || 0)} · ${Number(r.usedToday || 0)}/${Number(r.dailyLimit || 0)} اليوم</small>`; await refresh(); const currentOutput = v.querySelector('[data-team-output]'); if (currentOutput) currentOutput.innerHTML = resultHtml; }
      catch (x) { out.textContent = `تعذر التشغيل: ${x.message}`; teamForm.querySelector('button[type="submit"]').disabled = false; }
    };
    v.querySelectorAll('[data-feature]').forEach((input) => input.onchange = async () => { input.disabled = true; await act(() => post('/api/v2/hub/agent-room/features', { id: input.dataset.feature, enabled: input.checked }), 'تحدّث إعداد الميزة.'); });
    const refreshBtn = v.querySelector('[data-refresh]'); if (refreshBtn) refreshBtn.onclick = refresh;
  }

  VIEWS.agentlab = async (v) => render(v, await api('/api/v2/hub/agent-room'));
}
