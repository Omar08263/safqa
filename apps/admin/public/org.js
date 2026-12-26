// Safqa Hub — «🤖 فريق الذكاء الاصطناعي»: org chart, live status, permissions, models/providers, proposals inbox, tool log.
// Runs are queued in the OrgDO (instant 202) and this page polls only while something is queued/running.
import { play } from './asmr.js';

export function installOrg({ PAGES, VIEWS, api, post, esc, ago, toast }) {
  PAGES.splice(2, 0, ['agentcenter', '🕸️', 'مركز الوكلاء']);
  PAGES.splice(3, 0, ['aiorg', '🤖', 'إعدادات الوكلاء']);
  PAGES.splice(4, 0, ['agentroom', '💬', 'رِواق الوكلاء']);
  const ST = { idle: ['جاهز', 'ok'], queued: ['في الطابور', 'info'], running: ['شغال دلوقتي', 'warn'], waiting: ['مستني حصة', 'mut'], error: ['حصلت مشكلة', 'bad'], off: ['متوقف', 'mut'] };
  const TIER = { read: ['قراءة', 'info'], auto: ['ينفّذ', 'ok'], approval: ['بموافقتك', 'warn'] };
  const n = (x) => `<bdi>${Number(x || 0).toLocaleString('en-US')}</bdi>`;
  const later = (ms) => { if (!ms) return '—'; const m = Math.round((ms - Date.now()) / 60000); return m <= 0 ? 'دلوقتي' : m < 60 ? `بعد <bdi>${m}</bdi> دقيقة` : `بعد <bdi>${Math.round(m / 60)}</bdi> ساعة`; };
  const shortModel = (m) => (m ? esc(String(m).replace(/^workers-ai\|@cf\//, '').replaceAll('|', ' · ')) : '—');
  let timer = null;
  let last = null;

  const usageBar = (label, used, cap, sub) => {
    const pct = cap ? Math.min(100, Math.round((used / cap) * 100)) : 0;
    return `<div class="org-use"><div class="row" style="justify-content:space-between"><b>${label}</b><span class="small muted">${cap ? `${n(used)} / ${n(cap)}` : `${n(used)} · من غير حد`}</span></div><div class="org-meter ${pct > 85 ? 'hot' : ''}"><i style="width:${cap ? pct : 100}%"></i></div>${sub ? `<small class="muted">${sub}</small>` : ''}</div>`;
  };

  function agentCard(o, a) {
    const rt = o.rt.agents[a.id] || { status: 'idle', runs: 0, runsToday: 0 };
    const cfg = o.cfg.agents[a.id] || {};
    const on = cfg.enabled !== false;
    const st = ST[on ? rt.status : 'off'] || ST.idle;
    const tools = a.tools.map((id) => o.tools.find((t) => t.id === id)).filter(Boolean);
    const models = [['', '🔁 تلقائي (أحسن المتاح)'], ...Object.values(o.models.workersAi).flat().filter((m, i, arr) => arr.indexOf(m) === i).map((m) => [`workers-ai|${m}`, `☁️ ${m.replace('@cf/', '')}`]), ...o.providers.flatMap((p) => p.models.map((m) => [`${p.id}|${m}`, `${p.kind === 'selfhost' ? '🖥️' : '🔑'} ${p.label} · ${m}`]))];
    const busy = rt.status === 'queued' || rt.status === 'running';
    return `<div class="card org-agent ${busy ? 'busy' : ''}" data-a="${esc(a.id)}">
      <div class="row" style="align-items:flex-start;gap:10px">
        <span class="org-ava" aria-hidden="true">${a.emoji}</span>
        <div class="col" style="flex:1;min-width:0;gap:2px"><b>${esc(a.ar)}</b><small class="muted">${esc(a.title)}</small></div>
        ${a.every ? `<button type="button" role="switch" aria-checked="${(on) ? 'true' : 'false'}" class="switch ${on ? 'on' : ''}" data-en aria-label="تشغيل/إيقاف ${esc(a.ar)}"></button>` : ''}
      </div>
      <div class="row small" style="flex-wrap:wrap;gap:6px;margin-top:8px"><span class="pill ${st[1]}">${busy ? '<span class="spin sm"></span>' : ''}${st[0]}</span>
        ${a.every ? `<span class="pill mut">كل <bdi>${a.every >= 60 ? a.every / 60 : a.every}</bdi> ${a.every >= 60 ? 'ساعة' : 'دقيقة'}</span>` : a.id === 'deputy' ? '<span class="pill mut">دور MCP — نائب المالك</span>' : '<span class="pill mut">بيراجع قبل التنفيذ</span>'}
        <span class="pill mut">النهارده ${n(rt.runsToday)} / ${n(a.dailyRuns)}</span></div>
      <div class="small muted" style="margin-top:6px">آخر تشغيل: ${rt.lastRun ? ago(rt.lastRun) : '—'}${a.every ? ` · الجاي: ${later(rt.nextRun)}` : ''} · الموديل: <span dir="ltr" class="mono">${shortModel(rt.model)}</span></div>
      ${rt.note ? `<p class="org-note">${esc(rt.note)}</p>` : ''}
      ${(rt.lastActions || []).length ? `<ul class="org-did">${rt.lastActions.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${tools.length ? `<div class="org-tools" aria-label="أدوات ${esc(a.ar)}">${tools.map((t) => { const off = cfg.perms?.[t.id] === false; return `<button type="button" class="org-tool ${t.tier} ${off ? 'off' : ''}" data-tool="${esc(t.id)}" title="${esc(t.desc)} — ${off ? 'مقفولة' : 'مسموحة'} (دوس للتبديل)">${off ? '🚫' : t.tier === 'approval' ? '✋' : t.tier === 'auto' ? '⚡' : '👁️'} ${esc(t.ar)}</button>`; }).join('')}</div>` : ''}
      <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
        <select class="org-model" data-pin aria-label="الموديل">${models.map(([v, l]) => `<option value="${esc(v)}" ${String(cfg.pin || '') === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        ${a.every ? `<button type="button" class="btn s p" data-run ${busy || !on || o.cfg.kill ? 'disabled' : ''} data-sfx="tap">${busy ? '⏳ ' + st[0] : '▶ شغّله دلوقتي'}</button>` : ''}
      </div></div>`;
  }

  function providersHtml(o) {
    const wa = o.use.prov['workers-ai'] || {};
    const pres = o.models.presets;
    const cbNote = (u) => (u && u.openUntil && u.openUntil > Date.now() ? ` · <span class="pill warn">🔌 مفصول مؤقتًا لحد ${new Date(u.openUntil).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' })}</span>` : '');
    const waOff = Object.entries(o.use.prov).filter(([k, u]) => k.startsWith('wa:') && (u.exhausted || (u.openUntil && u.openUntil > Date.now()))).map(([k, u]) => `${k.slice(4).split('/').pop()}${u.exhausted ? ' (متاح بكرة)' : ''}`);
    return `<div class="card"><div class="row" style="justify-content:space-between;flex-wrap:wrap"><b style="font-size:17px">🔌 الموديلات والحصص (مفتوحة المصدر بس)</b><span class="small muted">الترتيب: سيرفرك ← Workers AI ← المفاتيح (اللي فاضلها حصة أكتر الأول) — وأي مزوّد بيقع بيتفصل لوحده دقايق</span></div>
      <div class="grid g2" style="margin-top:10px">
        ${usageBar('☁️ Cloudflare Workers AI — نصيب الفريق', Math.round(o.use.neurons), o.neuronBudget, `${n(wa.req)} طلب · ${n(wa.fail)} فشل${wa.err ? ` · آخر خطأ: ${esc(wa.err)}` : ''} · Qwen3.8 · Gemma 4 · Llama 3.3/4 · gpt-oss · Mistral · GLM${waOff.length ? ` · <span class="pill warn">واقف مؤقتًا: <span dir="ltr">${esc(waOff.join(', '))}</span></span>` : ''}`)}
        ${usageBar('🗄️ قراءات قاعدة البيانات (نصيب الفريق)', o.use.reads || 0, o.readBudget, 'استعلامات بفهارس وحدود بس — مفيش مسح للجداول')}
        ${(o.hubConnections?.items || []).map((x) => usageBar(`🔌 ${esc(x.name)} <small class="muted">(من «الربط والمفاتيح»)</small>`, o.use.prov[`conn:${x.id}`]?.req || 0, x.dailyCap, `<span dir="ltr">${esc(x.model)}</span> · ${x.mode === 'key_url' ? 'رابط خاص — بيتجرب الأول' : 'مفتاح بس'} · <a href="#/connections">عدّلها من الربط والمفاتيح</a>`)).join('')}
        ${o.providers.map((p) => usageBar(`${p.kind === 'selfhost' ? '🖥️' : '🔑'} ${esc(p.label)} ${p.enabled ? '' : '(متوقف)'}`, p.use?.req || 0, p.dailyCap, `${esc(p.models.join(' · ') || 'لسه مفيش موديل — دوس اختبار')}${p.lastTest ? ` · آخر اختبار: ${p.lastTest.ok ? '✅' : '⚠️'} ${esc(p.lastTest.note)}` : ''}${cbNote(p.use)}${p.use?.err ? ` · آخر خطأ: ${esc(p.use.err)}` : ''}<span class="row" style="gap:6px;margin-top:6px"><button type="button" class="btn s" data-ptest="${esc(p.id)}">🧪 اختبار</button><button type="button" class="btn s" data-ptoggle="${esc(p.id)}">${p.enabled ? '⏸️ وقّف' : '▶️ شغّل'}</button><button type="button" class="btn s" data-prm="${esc(p.id)}">🗑️ شيل</button></span>`)).join('')}
      </div>
      ${o.use.queuedNoQuota ? `<p class="hint small">⏸️ اتأجل ${n(o.use.queuedNoQuota)} تشغيل النهارده لأن الحصص خلصت — بيكملوا لوحدهم بعدين (ومفيش حاجة بتقع).</p>` : ''}
      <details class="org-add"><summary>➕ ضيف سيرفر أو مفتاح</summary>
        <form id="padd" class="col" style="gap:8px;margin-top:8px" autocomplete="off">
          <select id="pkind">${Object.entries(pres).map(([k, v]) => `<option value="${k}">${esc(v.ar)}</option>`).join('')}</select>
          <p class="small muted" id="pnote"></p>
          <input class="input" id="pbase" dir="ltr" placeholder="https://qwen.example.com/v1" />
          <input class="input" id="pkey" type="password" dir="ltr" autocomplete="new-password" placeholder="API key (اختياري للسيرفر الخاص)" />
          <input class="input" id="pmodels" dir="ltr" placeholder="qwen3:8b" />
          <div class="row" style="gap:8px"><button class="btn p" type="submit">حفظ</button><a class="btn s" id="psign" target="_blank" rel="noopener noreferrer" style="display:none">جيب مفتاح مجاني ↗</a></div>
          <p class="small muted">🔒 المفتاح بيتشفّر (AES-GCM) ومش بيرجع للصفحة تاني. حساب ومفتاح واحد لكل مزوّد — من غير تجميع حصص.</p>
        </form></details>
      <details class="org-add"><summary>🐙 توكن GitHub (لفتح Pull Requests للمحتوى بس)</summary>
        <form id="ghf" class="col" style="gap:8px;margin-top:8px" autocomplete="off">
          <p class="small muted">${o.cfg.github?.hasKey ? `✅ متوصل بـ <span dir="ltr">${esc(o.cfg.github.repo)}</span>` : 'مش متوصل — أداة «فتح PR» مش هتشتغل.'} استخدم Fine-grained token على ريبو صفقة بس بصلاحية Contents + Pull requests. الدمج دايمًا بموافقتك.</p>
          <input class="input" id="ghrepo" dir="ltr" value="${esc(o.cfg.github?.repo || 'Omar08263/safqa')}" />
          <input class="input" id="ghkey" type="password" dir="ltr" autocomplete="new-password" placeholder="github_pat_…" />
          <div class="row" style="gap:8px"><button class="btn p" type="submit">حفظ</button>${o.cfg.github ? '<button class="btn s" type="button" id="ghrm">شيل</button>' : ''}</div>
        </form></details></div>`;
  }

  function councilHtml(o) {
    const c = o.rt.council;
    const nm = (id) => { const a = o.agents.find((x) => x.id === id); return a ? `${a.emoji} ${esc(a.ar)}` : esc(id); };
    const live = c ? `<div class="org-council-live" aria-live="polite">
        <div class="row small" style="gap:6px;flex-wrap:wrap"><b>«${esc(c.topic)}»</b><span class="pill ${c.status === 'running' ? 'warn' : c.status === 'done' ? 'ok' : 'mut'}">${c.status === 'running' ? '<span class="spin sm"></span>بيتناقشوا دلوقتي' : c.status === 'done' ? 'خلص' : c.status === 'waiting' ? 'مستني حصة' : 'وقف'}</span><span class="muted">${c.participants.map(nm).join(' · ')} · ${n(Object.keys(c.evidence || {}).length)} دليل من الأدوات</span></div>
        ${c.messages.map((m) => `<div class="org-msg ${m.dropped ? 'dropped' : ''} ${m.agent === 'mudir' && m.round === 4 ? 'decision' : ''}"><b>${nm(m.agent)}</b> <span class="small muted">${m.round <= 2 ? `جولة <bdi>${m.round}</bdi>` : m.round === 3 ? 'مراجعة' : 'القرار'}</span>
          ${m.dropped ? `<p class="small muted">🚫 ${esc(m.dropped)}</p>` : `<p>${esc(m.claim)}</p>${m.critique ? `<p class="small">🗡️ ${esc(m.critique)}</p>` : ''}${m.proposal ? `<p class="small">💡 يقترح <span dir="ltr" class="mono">${esc(m.proposal.tool)}</span> — ${esc(m.proposal.why || '')}</p>` : ''}${m.cites?.length ? `<div class="org-cites">${m.cites.map((id) => `<span class="pill info" title="${esc(c.evidence[id] || '')}" dir="ltr">${esc(id)}</span>`).join('')}</div>` : ''}`}</div>`).join('') || '<p class="small muted">⏳ الوكلاء بيجمعوا أدلة من الأدوات…</p>'}
      </div>` : '';
    return `<div class="card"><div class="row" style="justify-content:space-between;flex-wrap:wrap"><b style="font-size:17px">🏛️ مجلس الوكلاء</b><span class="small muted">كل وكيل بيستشهد بأدلة من أدواته · ممنوع التكرار · جولتين بالكتير · المدير بيقرر وبعدين بيتنفذ</span></div>
      <form id="cform" class="row" style="gap:8px;margin-top:10px"><input class="input" id="ctopic" placeholder="مثلًا: إزاي نزوّد ثقة الناس في عروض الموبايلات الأسبوع ده؟" ${o.cfg.kill ? 'disabled' : ''} /><button class="btn p" type="submit" ${o.cfg.kill || c?.status === 'running' ? 'disabled' : ''}>اعقد المجلس</button></form>
      ${live}
      ${(o.councils || []).filter((x) => x.id !== c?.id).length ? `<details class="org-add"><summary>مجالس قبل كده</summary>${o.councils.filter((x) => x.id !== c?.id).map((x) => { const d = (() => { try { return JSON.parse(x.decision || '{}'); } catch { return {}; } })(); return `<div class="finding"><span>🏛️</span><div style="flex:1;min-width:0"><b>${esc(x.topic)}</b><small class="muted">${esc(d.text || x.status)} · ${ago(x.at)}</small></div></div>`; }).join('')}</details>` : ''}</div>`;
  }

  const helpHtml = () => `<details class="card org-help"><summary><b>🖥️ إزاي تشغّل Qwen على جهازك أو سيرفرك ببلاش ومن غير حد</b></summary>
    <ol class="small" style="line-height:2">
      <li>نزّل <b>Ollama</b> من <span dir="ltr">ollama.com</span> (ويندوز/ماك/لينكس) أو على سيرفر Oracle المجاني (الدليل في <span dir="ltr" class="mono">docs/self-host-qwen.md</span>).</li>
      <li>شغّل: <code dir="ltr">ollama pull qwen3:8b</code> (جهاز 8–16 جيجا رام) أو <code dir="ltr">qwen3:4b</code> لو الجهاز أضعف.</li>
      <li>اعمل رابط https آمن للجهاز: <code dir="ltr">cloudflared tunnel --url http://localhost:11434</code> — هيديك رابط زي <span dir="ltr">https://xxxx.trycloudflare.com</span>.</li>
      <li>هنا في «ضيف سيرفر أو مفتاح» اختار «سيرفرك الخاص»، الصق الرابط وبعده <span dir="ltr">/v1</span>، واكتب <span dir="ltr">qwen3:8b</span>، ودوس حفظ وبعدين 🧪 اختبار.</li>
      <li>من اللحظة دي الفريق بيستخدم سيرفرك <b>الأول</b> (من غير حصة)، ولو قفلت الجهاز بيرجع لوحده لـ Workers AI.</li>
    </ol><p class="small muted">مفيش ذكاء اصطناعي «واعي» — دي موديلات قوية بتنفّذ أدوار محددة، وأي حاجة فيها فلوس أو حظر أو مسح بيانات بتستناك.</p></details>`;

  let freshToken = null; // shown once, right after it is created; never stored
  let tokenNeedsSelect = false;
  function mcpRoleOptions(o) {
    const agents = (o.agents || []).filter((a) => a.every > 0 || a.id === 'deputy');
    const mcpRoles = o.mcpRoles || [];
    return [...agents.filter((a) => a.id === 'mudir'), ...mcpRoles, ...agents.filter((a) => a.id !== 'mudir')];
  }
  function mcpHtml(o) {
    const roles = mcpRoleOptions(o);
    const roleName = (id) => roles.find((a) => a.id === id)?.ar || 'دور غير متاح';
    const cl = (o.cfg.mcp || []).filter((c) => !c.revoked);
    const acts = o.actions.filter((x) => String(x.agent).startsWith('mcp:')).slice(0, 8);
    const url = 'https://safqa-api.safqaeg.workers.dev/mcp';
    return `<div class="card"><b style="font-size:17px">🔌 ربط Cue والعملاء عبر MCP</b>
      <p class="small muted">كل توكن يرتبط بدور واحد ويشوف أدواته المسموحة فقط. دور «نائب بلاك كيو» مستقل عن الوكلاء المجدولين، ويتيح قدرات القراءة والتنفيذ؛ الأدوات الحساسة تظل اقتراحات تنتظر موافقتك. الرابط: <span dir="ltr" class="mono">${esc(url)}</span> — الشرح في <span dir="ltr" class="mono">docs/mcp.md</span>.</p>
      ${freshToken ? `<div class="org-note" role="status"><b>🔑 انسخ التوكن دلوقتي — مش هيتعرض تاني:</b><small class="muted" style="display:block">لو النسخ التلقائي ما اشتغلش، اضغط على الحقل وحدد التوكن وانسخه يدويًا.</small><div class="row" style="gap:6px;margin-top:6px"><input class="input mono" dir="ltr" readonly id="mtok" aria-label="توكن MCP الظاهر مرة واحدة" value="${esc(freshToken)}" /><button class="btn s" type="button" id="mcopy">نسخ</button></div></div>` : ''}
      ${cl.length ? cl.map((c) => `<div class="finding"><span>🔌</span><div style="flex:1;min-width:0"><b>${esc(c.name)}</b> <span class="pill info">${c.agentId ? esc(roleName(c.agentId)) : 'قديم — أعد ربطه'}</span> ${c.agentId ? `<span class="pill ${c.scopes.includes('auto') ? 'warn' : 'info'}">${c.scopes.includes('auto') ? 'قراءة + أدوات الدور' : 'قراءة فقط'}</span>${c.scopes.includes('control') ? '<span class="pill warn">تحكم بالفريق</span>' : ''}` : '<span class="pill mut">الأدوات مقيدة للقراءة فقط</span>'}<small class="muted">${n(c.calls)} استدعاء · ${c.lastUsed ? `آخر استخدام ${ago(c.lastUsed)}` : 'لسه ما اتصلش'} · اتعمل ${ago(c.createdAt)}</small></div><button type="button" class="btn s danger" data-mrv="${esc(c.id)}">إلغاء</button></div>`).join('') : '<p class="small muted">مفيش عملاء لسه.</p>'}
      <form id="mform" class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><input class="input" id="mname" placeholder="اسم العميل (مثلًا Cue)" maxlength="40" style="flex:1;min-width:180px" /><select id="magent" aria-label="الدور المسموح للتوكن" required><option value="mudir" selected>🧭 المدير — متابعة وتنسيق</option>${roles.filter((a) => a.id !== 'mudir').map((a) => `<option value="${esc(a.id)}">${a.emoji} ${esc(a.ar)} — ${esc(a.title)}</option>`).join('')}</select><label class="small row" style="gap:4px"><input type="checkbox" id="mauto" /> أدوات التنفيذ والاقتراحات لهذا الدور</label><label class="small row" id="mcontrol-wrap" style="gap:4px"><input type="checkbox" id="mcontrol" /> تحكم بالوكلاء وإرسال رسائل الغرفة</label><button class="btn s p" type="submit">➕ إنشاء توكن MCP</button></form>
      <small class="muted">التنفيذ والتحكم صلاحيتان منفصلتان؛ يمكنك تركهما مقفولين. التوكنات القديمة غير المربوطة بالدور أصبحت للقراءة فقط، والأفضل إلغاؤها وإصدار توكن محدد.</small>
      ${acts.length ? `<b style="display:block;margin-top:12px">آخر حاجات عملها عملاء MCP</b>${acts.map((x) => `<div class="finding"><span>🔌</span><div style="flex:1;min-width:0"><b>${esc(x.agent.slice(4))} · <span dir="ltr" class="mono">${esc(x.tool)}</span></b> ${x.ok ? '' : '<span class="pill bad">مانفعش</span>'}<small class="muted org-res">${esc(x.result || '')}</small><small class="muted">${ago(x.at)}</small></div></div>`).join('')}` : ''}
    </div>`;
  }

  function render(v, o) {
    last = o;
    const byTeam = (t) => o.agents.filter((a) => a.team === t);
    const pend = o.proposals.length;
    const actRows = o.actions.slice(0, 40).map((x) => { const a = o.agents.find((y) => y.id === x.agent); const t = TIER[x.tier] || [x.tier === 'owner' ? 'المالك' : x.tier === 'denied' ? 'مرفوض' : x.tier, x.tier === 'denied' ? 'bad' : 'mut']; return `<div class="finding"><span>${a?.emoji || (String(x.agent).startsWith('mcp:') ? '🔌' : '🤖')}</span><div style="flex:1;min-width:0"><b>${a ? esc(a.ar) : String(x.agent).startsWith('mcp:') ? `<bdi>${esc(String(x.agent).slice(4))}</bdi>` : esc(x.agent)} · <span dir="ltr" class="mono">${esc(x.tool)}</span></b> <span class="pill ${t[1]}">${t[0]}</span> ${x.ok ? '' : '<span class="pill bad">مانفعش</span>'}<small class="muted org-res">${esc(x.result || '')}</small><small class="muted">${ago(x.at)}${x.ms ? ` · <bdi>${x.ms}</bdi> مللي ثانية` : ''}${x.model ? ` · <span dir="ltr">${shortModel(x.model)}</span>` : ''}</small></div></div>`; }).join('');
    v.innerHTML = `
      <div class="card hero" style="padding:18px"><div class="aurora"></div>
        <div class="row" style="position:relative;align-items:flex-start;flex-wrap:wrap;gap:14px">
          <div class="col" style="flex:1;min-width:240px;gap:6px">
            <b style="font-size:21px">🤖 فريق الذكاء الاصطناعي</b>
            <span class="small muted">${n(o.agents.length)} وكلاء بموديلات مفتوحة المصدر · المدير بيخطط والناقد بيراجع وانت بتوافق · ${o.cfg.kill ? '<b style="color:var(--st-bad)">🛑 متوقف بالكامل</b>' : 'شغال لوحده 24 ساعة'}</span>
            <label class="small muted" for="goal">🎯 هدف الفريق</label>
            <div class="row" style="gap:8px"><input class="input" id="goal" value="${esc(o.cfg.goal)}" /><button type="button" class="btn s" id="goalsave">حفظ</button></div>
            ${o.rt.plan ? `<p class="org-note" style="margin:4px 0 0">🧭 خطة المدير (${ago(o.rt.plan.at)}): ${esc(o.rt.plan.summary)}</p>` : ''}
          </div>
          <div class="col" style="gap:8px;align-items:stretch;min-width:200px">
            <button type="button" class="btn p" id="runall" ${o.cfg.kill ? 'disabled' : ''} data-sfx="tap">▶ شغّل الفريق كله</button>
            <button type="button" class="btn ${o.cfg.kill ? 'p' : 'danger'}" id="kill">${o.cfg.kill ? '▶️ رجّع الفريق يشتغل' : '🛑 إيقاف كامل'}</button>
            <div class="row small" style="gap:6px;flex-wrap:wrap"><span class="pill ${pend ? 'warn' : 'ok'}">${n(pend)} مستني قرارك</span><span class="pill info">${n(o.rt.queue.length)} في الطابور</span></div>
          </div></div></div>
      ${o.rt.pauseUntil && o.rt.pauseUntil > Date.now() ? `<div class="card" role="status" style="border-color:var(--st-warn)"><b>⏸️ الفريق واقف مؤقتًا</b><p class="small muted">${esc(o.rt.pauseWhy || '')}</p></div>` : ''}
      ${councilHtml(o)}
      ${pend ? `<div class="card"><b style="font-size:17px">✋ مستني موافقتك (${n(pend)})</b>${o.proposals.map((p) => `<div class="finding" data-p="${esc(p.id)}"><span>📝</span><div style="flex:1;min-width:0"><b>${esc(p.title)}</b><small class="muted">${esc(p.why || '')}${p.critic ? ` · 🦉 ${esc(p.critic)}` : ''} · ${ago(p.at)}</small><pre class="org-pre" dir="ltr">${esc(p.input)}</pre></div><div class="col" style="gap:6px"><button type="button" class="btn s p" data-d="approve">✅ وافق</button><button type="button" class="btn s" data-d="reject">❌ ارفض</button></div></div>`).join('')}</div>` : ''}
      <div class="org-chart">
        <div class="org-owner">👑 عمر — مجلس الإدارة <small class="muted">(كل القرارات الحساسة عندك)</small></div>
        <div class="org-line"></div>
        <div class="grid g2 org-lead">${byTeam('lead').map((a) => agentCard(o, a)).join('')}</div>
        <div class="org-line"></div>
        <div class="org-teams">${['deals', 'voice', 'site'].map((t) => `<div class="org-team"><h3>${esc(o.teams[t])}</h3>${byTeam(t).map((a) => agentCard(o, a)).join('')}</div>`).join('')}</div>
      </div>
      ${providersHtml(o)}
      ${mcpHtml(o)}
      ${helpHtml()}
      <div class="grid2">
        <div class="card"><b style="font-size:17px">🧾 آخر حاجات عملها الفريق</b><p class="small muted">كل استدعاء أداة متسجّل: مين، إيه، المدخلات، النتيجة.</p>${actRows || '<p class="muted small">لسه مفيش — دوس «شغّل الفريق كله».</p>'}</div>
        <div class="card"><b style="font-size:17px">📋 لوحة المهام المشتركة</b>${o.board.length ? o.board.map((t) => { const a = o.agents.find((y) => y.id === t.agent); return `<div class="finding"><span>${a?.emoji || '•'}</span><div style="flex:1;min-width:0"><b>${esc(t.title)}</b><small class="muted">${esc(a?.ar || t.agent)} · ${t.status === 'done' ? '✅ خلصت' : t.status === 'queued' ? '⏸️ مستنية حصة' : '🕓 لسه'} · ${ago(t.updated_at)}</small>${t.result ? `<small class="muted org-res">${esc(t.result)}</small>` : ''}</div></div>`; }).join('') : '<p class="muted small">المدير لسه موزعش مهام.</p>'}
          ${o.decided.length ? `<b style="display:block;margin-top:12px">قرارات اتاخدت</b>${o.decided.map((p) => `<div class="finding"><span>${p.status === 'applied' ? '✅' : p.status === 'rejected' ? '❌' : '⚠️'}</span><div style="flex:1;min-width:0"><b>${esc(p.title)}</b><small class="muted">${esc(p.result || p.status)} · ${p.decided_at ? ago(p.decided_at) : ''}</small></div></div>`).join('')}` : ''}
        </div></div>`;
    bind(v, o);
  }

  function bind(v, o) {
    const again = () => VIEWS.aiorg(v, true);
    const act = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (x) { play('no'); toast(`⚠️ ${x.message}`); } finally { again(); } };
    v.querySelector('#runall').onclick = (e) => { e.target.disabled = true; e.target.textContent = '⏳ اتضاف للطابور…'; v.querySelectorAll('.org-agent [data-run]').forEach((b) => { b.disabled = true; b.textContent = '⏳ في الطابور'; }); act(() => post('/api/v2/hub/org/run', { agent: 'all' }), '⏳ الفريق كله اتضاف للطابور — هتشوف كل وكيل وهو شغال'); play('chime'); };
    v.querySelector('#kill').onclick = () => { const k = !o.cfg.kill; if (k && !confirm('توقف الفريق كله فورًا؟ (مفيش أي أداة هتشتغل)')) return; act(() => post('/api/v2/hub/org/settings', { kill: k }), k ? '🛑 الفريق وقف' : '▶️ الفريق رجع'); };
    v.querySelector('#goalsave').onclick = () => act(() => post('/api/v2/hub/org/settings', { goal: v.querySelector('#goal').value }), '🎯 الهدف اتحفظ');
    v.querySelectorAll('.org-agent').forEach((c) => {
      const id = c.dataset.a;
      const run = c.querySelector('[data-run]');
      if (run) run.onclick = () => { run.disabled = true; run.innerHTML = '<span class="spin sm"></span> في الطابور'; c.classList.add('busy'); play('tap'); act(() => post('/api/v2/hub/org/run', { agent: id }), '⏳ اتضاف للطابور — بيبدأ خلال ثواني'); };
      const en = c.querySelector('[data-en]');
      if (en) en.onclick = () => { en.classList.toggle('on'); act(() => post(`/api/v2/hub/org/agent/${id}`, { enabled: en.classList.contains('on') })); };
      c.querySelector('[data-pin]').onchange = (e) => act(() => post(`/api/v2/hub/org/agent/${id}`, { pin: e.target.value || null }), '🧠 الموديل اتغيّر');
      c.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => { const off = !b.classList.contains('off'); b.classList.toggle('off'); act(() => post(`/api/v2/hub/org/agent/${id}`, { perms: { [b.dataset.tool]: !off } }), off ? '🚫 الأداة اتقفلت للوكيل ده' : '✅ الأداة اتفتحت'); }; });
    });
    v.querySelectorAll('[data-p]').forEach((r) => r.querySelectorAll('[data-d]').forEach((b) => { b.onclick = () => { if (b.dataset.d === 'approve' && !confirm('توافق وتنفّذ؟')) return; r.style.opacity = '.5'; act(async () => { const x = await post(`/api/v2/hub/org/proposals/${r.dataset.p}`, { decision: b.dataset.d }); toast(x.note || (x.status === 'rejected' ? '❌ اترفض' : '✅')); play(x.ok ? 'chime' : 'no'); }); }; }));
    v.querySelectorAll('[data-ptest]').forEach((b) => { b.onclick = () => { b.disabled = true; b.textContent = '🧪 بيختبر…'; act(async () => { const r = await post('/api/v2/hub/org/providers', { op: 'test', id: b.dataset.ptest }); toast(`${r.test.ok ? '✅' : '⚠️'} ${r.test.note}`); }); }; });
    v.querySelectorAll('[data-ptoggle]').forEach((b) => { b.onclick = () => { const p = o.providers.find((x) => x.id === b.dataset.ptoggle); act(() => post('/api/v2/hub/org/providers', { op: 'update', id: p.id, enabled: !p.enabled })); }; });
    v.querySelectorAll('[data-prm]').forEach((b) => { b.onclick = () => { if (confirm('تشيل المزوّد ده ومفتاحه؟')) act(() => post('/api/v2/hub/org/providers', { op: 'remove', id: b.dataset.prm }), '🗑️ اتشال'); }; });
    const kind = v.querySelector('#pkind');
    const sync = () => { const p = o.models.presets[kind.value]; v.querySelector('#pnote').textContent = p.note; const base = v.querySelector('#pbase'); base.value = kind.value === 'selfhost' ? '' : p.base; base.readOnly = kind.value !== 'selfhost'; v.querySelector('#pmodels').value = p.models.join(', '); const s = v.querySelector('#psign'); s.style.display = p.signup ? '' : 'none'; if (p.signup) s.href = p.signup; };
    kind.onchange = sync; sync();
    v.querySelector('#padd').onsubmit = (e) => { e.preventDefault(); const models = v.querySelector('#pmodels').value.split(',').map((x) => x.trim()).filter(Boolean); act(() => post('/api/v2/hub/org/providers', { op: 'add', kind: kind.value, baseUrl: v.querySelector('#pbase').value, key: v.querySelector('#pkey').value, models }), '🔌 اتضاف — دوس 🧪 اختبار'); };
    v.querySelector('#ghf').onsubmit = (e) => { e.preventDefault(); act(() => post('/api/v2/hub/org/settings', { github: { repo: v.querySelector('#ghrepo').value, key: v.querySelector('#ghkey').value } }), '🐙 اتحفظ'); };
    v.querySelector('#cform').onsubmit = (e) => { e.preventDefault(); const topic = v.querySelector('#ctopic').value.trim(); if (topic.length < 4) return toast('اكتب موضوع'); e.target.querySelector('button').disabled = true; play('chime'); act(() => post('/api/v2/hub/org/council', { topic }), '🏛️ المجلس اتعقد — هتشوف النقاش وهو بيحصل'); };
    const mrole = v.querySelector('#magent');
    const mcontrolWrap = v.querySelector('#mcontrol-wrap');
    const roles = mcpRoleOptions(o);
    const syncMcpScopes = () => {
      const role = roles.find((x) => x.id === mrole.value);
      const canControl = mrole.value === 'mudir' || mrole.value === 'deputy' || Boolean(role?.control);
      mcontrolWrap.hidden = !canControl;
      if (!canControl) v.querySelector('#mcontrol').checked = false;
      if (role?.defaultAuto) v.querySelector('#mauto').checked = true;
      if (role?.control) v.querySelector('#mcontrol').checked = true;
    };
    mrole.onchange = syncMcpScopes; syncMcpScopes();
    v.querySelector('#mform').onsubmit = (e) => {
      e.preventDefault();
      const name = v.querySelector('#mname').value.trim(); if (!name) return toast('اكتب اسم');
      const agentId = mrole.value; const auto = v.querySelector('#mauto').checked; const control = v.querySelector('#mcontrol').checked;
      if (!agentId) return toast('اختار دور صفقة');
      const actions = [auto ? 'أدوات التنفيذ والاقتراحات الخاصة بالدور' : '', control ? 'تشغيل/إيقاف الوكلاء وإرسال رسائل الغرفة' : ''].filter(Boolean).join(' و');
      if ((auto || control) && !confirm(`التوكن مربوط بدور ${mrole.options[mrole.selectedIndex].text}. الصلاحيات الإضافية: ${actions}. الحساس يظل محتاج موافقتك. تكمل؟`)) return;
      act(async () => { const r = await post('/api/v2/hub/org/mcp', { op: 'create', name, agentId, auto, control }); freshToken = r.token; tokenNeedsSelect = true; }, '🔑 التوكن اتعمل — انسخه');
    };
    v.querySelectorAll('[data-mrv]').forEach((b) => { b.onclick = () => { if (confirm('تلغي العميل ده؟ هيتقفل فورًا.')) act(() => post('/api/v2/hub/org/mcp', { op: 'revoke', id: b.dataset.mrv }), 'اتلغى'); }; });
    const mtok = v.querySelector('#mtok'); if (mtok && freshToken && tokenNeedsSelect) { mtok.focus(); mtok.select(); tokenNeedsSelect = false; }
    const mc = v.querySelector('#mcopy'); if (mc) mc.onclick = async () => {
      const field = v.querySelector('#mtok'); field?.focus(); field?.select();
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(freshToken);
        else if (!document.execCommand('copy')) throw new Error('clipboard unavailable');
        toast('📋 اتنسخ — احتفظ به في مكان آمن'); freshToken = null; tokenNeedsSelect = false; again();
      } catch { toast('التوكن لسه ظاهر: حدده من الحقل وانسخه يدويًا قبل ما تسيب الصفحة'); }
    };
    const ghrm = v.querySelector('#ghrm'); if (ghrm) ghrm.onclick = () => act(() => post('/api/v2/hub/org/settings', { github: null }), 'اتشال');
  }

  const roomMessages = (items) => (items || []).map((m) => `<article class="agent-room-msg ${m.role === 'owner' ? 'owner' : 'agent'}"><header><b>${esc(m.author)}</b><span class="small muted">${ago(m.at)}</span></header><p>${esc(m.text)}</p></article>`).join('') || '<p class="empty small">لسه مفيش رسائل. ابدأ الكلام مع الفريق من هنا.</p>';
  const roomAgents = (d) => (d.agents || []).filter((a) => a.every > 0).map((a) => {
    const rt = d.state?.agents?.[a.id] || { status: 'idle', runsToday: 0 };
    const on = d.cfg?.agents?.[a.id]?.enabled !== false;
    const status = ST[on ? rt.status : 'off'] || ST.idle;
    const busy = rt.status === 'queued' || rt.status === 'running';
    return `<article class="agent-room-agent"><div class="row" style="gap:8px"><span class="org-ava">${a.emoji}</span><div style="flex:1;min-width:0"><b>${esc(a.ar)}</b><small class="muted" style="display:block">${esc(a.title)} · ${n(rt.runsToday)} تشغيل النهارده</small></div><span class="pill ${status[1]}">${busy ? '<span class="spin sm"></span>' : ''}${status[0]}</span></div><div class="row" style="gap:7px;margin-top:8px"><button type="button" role="switch" aria-checked="${(on) ? 'true' : 'false'}" class="switch ${on ? 'on' : ''}" data-room-toggle="${esc(a.id)}" data-enabled="${on}" aria-label="${on ? 'إيقاف' : 'تشغيل'} ${esc(a.ar)}" ${d.cfg?.kill && !on ? 'disabled' : ''}></button><span class="small muted">${on ? 'شغال' : 'متوقف'}</span><span class="sp"></span><button type="button" class="btn s" data-room-run="${esc(a.id)}" ${!on || busy || d.cfg?.kill ? 'disabled' : ''}>▶ شغّله</button></div></article>`;
  }).join('');
  const roomTasks = (items, agents) => (items || []).map((t) => {
    const a = agents.find((x) => x.id === t.agent);
    const state = { request: '📥 طلب تطوير — يحتاج فرز', queued: '⏳ في الطابور', todo: '🕓 مستنية', doing: '⚙️ شغالة', done: '✅ خلصت' }[t.status] || t.status;
    return `<article class="agent-room-task"><div class="row" style="gap:6px"><b>${esc(t.title)}</b><span class="sp"></span><span class="pill mut">${esc(state)}</span></div><small class="muted">${esc(a?.ar || t.agent)} · من ${esc(t.by_agent || 'المالك')} · ${ago(t.updated_at || t.at)}</small>${t.detail ? `<p class="small">${esc(t.detail)}</p>` : ''}${t.result ? `<small class="muted org-res">${esc(t.result)}</small>` : ''}</article>`;
  }).join('') || '<p class="small muted">مفيش مهام في الطابور.</p>';
  const roomTeams = (d) => {
    const teams = d.state?.teams || [];
    const dms = d.state?.dm || [];
    const name = (id) => (d.agents || []).find((a) => a.id === id)?.ar || id;
    const teamRows = teams.map((t) => `<article class="agent-room-task"><div class="row" style="gap:6px"><b>${esc(t.title)}</b><span class="sp"></span><span class="pill ${t.status === 'open' ? 'ok' : 'mut'}">${t.status === 'open' ? '🟢 شغال' : '✅ اتقفل'}</span></div><small class="muted">قائد: ${esc(name(t.leader))} · ${t.members.length} أعضاء · ${t.count} رسالة${t.taskId ? ' · مرتبط بمهمة' : ''}</small>${t.summary ? `<p class="small">${esc(t.summary)}</p>` : ''}</article>`).join('');
    const dmRows = dms.map((t) => `<article class="agent-room-task"><div class="row" style="gap:6px"><b>💬 ${esc(name(t.parties[0]))} ↔ ${esc(name(t.parties[1]))}</b><span class="sp"></span><span class="pill mut">${t.count} رسالة</span></div><small class="muted">آخر نشاط ${ago(t.lastAt)}</small></article>`).join('');
    return (teamRows + dmRows) || '<p class="small muted">لسه مفيش فرق أو رسائل خاصة — الوكلاء بيفتحوها بأدوات team_room وteam_dm.</p>';
  };
  function drawRoom(v, d) {
    const box = v.querySelector('#room-messages');
    const input = v.querySelector('#room-text');
    const oldTop = box?.scrollTop ?? 0;
    const atBottom = box ? box.scrollHeight - box.scrollTop - box.clientHeight < 36 : true;
    const draft = input?.value ?? '';
    const focused = input === document.activeElement;
    const start = focused ? input.selectionStart : 0;
    const end = focused ? input.selectionEnd : 0;
    if (!v.querySelector('#room-messages')) {
      v.innerHTML = `<div class="agent-room-head card"><div><b style="font-size:20px">💬 رِواق الوكلاء</b><p class="small muted">غرفة واحدة تجمعك بوكلاء صفقة وعملاء MCP المتصلين.</p></div><a class="btn s" href="#/aiorg">إعدادات الفريق وMCP ↗</a></div>
        ${d.cfg?.kill ? '<div class="card agent-room-stop"><b>🛑 التنفيذ متوقف بالكامل.</b> الدردشة والقراءة ما زالت متاحة؛ أعد تشغيل الفريق من <a href="#/aiorg">إعدادات الفريق</a>.</div>' : ''}
        <div class="agent-room-grid"><section class="card agent-room-chat"><div class="row" style="justify-content:space-between"><b>المحادثة المشتركة</b><span class="pill info">تتحدّث تلقائيًا</span></div><div id="room-messages" class="agent-room-messages" role="log" aria-live="polite"></div><form id="room-form" class="agent-room-send"><textarea class="input" id="room-text" maxlength="1500" rows="2" placeholder="اكتب رسالة للغرفة…" aria-label="رسالة رواق الوكلاء"></textarea><button class="btn p" type="submit">إرسال</button></form><small class="muted">الرسالة تظهر للمالك ووكلاء MCP المصرح لهم بالدردشة.</small></section>
          <div class="agent-room-side"><section class="card"><div class="row" style="justify-content:space-between"><b>وكلاء صفقة</b><span class="pill room-run-state ${d.cfg?.kill ? 'bad' : 'ok'}">${d.cfg?.kill ? 'الإيقاف شغال' : 'جاهزين للتحكم'}</span></div><div id="room-agents" class="agent-room-agents"></div></section>
          <section class="card"><b>وزّع مهمة</b><form id="room-dispatch" class="col" style="gap:8px;margin-top:8px"><select id="room-agent" aria-label="اختر الوكيل">${(d.agents || []).filter((a) => a.every > 0 && d.cfg?.agents?.[a.id]?.enabled !== false).map((a) => `<option value="${esc(a.id)}">${a.emoji} ${esc(a.ar)}</option>`).join('')}</select><input class="input" id="room-title" maxlength="160" placeholder="عنوان مختصر للمهمة" required /><textarea class="input" id="room-detail" maxlength="600" rows="3" placeholder="التفاصيل المطلوبة" required></textarea><button class="btn p" type="submit" ${d.cfg?.kill || !(d.agents || []).some((a) => a.every > 0 && d.cfg?.agents?.[a.id]?.enabled !== false) ? 'disabled' : ''}>📋 وزّع المهمة</button></form></section>
          <section class="card"><b>المهام الأخيرة</b><div id="room-tasks" class="agent-room-tasks"></div></section>
          <section class="card"><b>فرق المهام والرسائل الخاصة</b><div id="room-teams" class="agent-room-tasks"></div></section></div></div>`;
    }
    const msgBox = v.querySelector('#room-messages');
    const liveInput = v.querySelector('#room-text');
    if (msgBox) msgBox.innerHTML = roomMessages(d.messages);
    const agentsBox = v.querySelector('#room-agents'); if (agentsBox) agentsBox.innerHTML = roomAgents(d) || '<p class="small muted">مفيش وكلاء قابلين للتشغيل.</p>';
    const tasksBox = v.querySelector('#room-tasks'); if (tasksBox) tasksBox.innerHTML = roomTasks(d.board, d.agents || []);
    const teamsBox = v.querySelector('#room-teams'); if (teamsBox) teamsBox.innerHTML = roomTeams(d);
    const runnable = (d.agents || []).filter((a) => a.every > 0 && d.cfg?.agents?.[a.id]?.enabled !== false);
    const agentSelect = v.querySelector('#room-agent');
    if (agentSelect) { const selected = agentSelect.value; agentSelect.innerHTML = runnable.map((a) => `<option value="${esc(a.id)}">${a.emoji} ${esc(a.ar)}</option>`).join(''); if (runnable.some((a) => a.id === selected)) agentSelect.value = selected; }
    const dispatchButton = v.querySelector('#room-dispatch button'); if (dispatchButton) dispatchButton.disabled = Boolean(d.cfg?.kill || !runnable.length);
    const runState = v.querySelector('.room-run-state');
    if (runState) { runState.classList.toggle('bad', Boolean(d.cfg?.kill)); runState.classList.toggle('ok', !d.cfg?.kill); runState.textContent = d.cfg?.kill ? 'الإيقاف شغال' : 'جاهزين للتحكم'; }
    const headStop = v.querySelector('.agent-room-stop');
    if (d.cfg?.kill && !headStop) v.querySelector('.agent-room-head')?.insertAdjacentHTML('afterend', '<div class="card agent-room-stop"><b>🛑 التنفيذ متوقف بالكامل.</b> الدردشة والقراءة ما زالت متاحة؛ أعد تشغيل الفريق من <a href="#/aiorg">إعدادات الفريق</a>.</div>');
    if (!d.cfg?.kill) headStop?.remove();
    if (liveInput) { liveInput.value = draft; if (focused) { liveInput.focus(); liveInput.setSelectionRange(start, end); } }
    if (msgBox) msgBox.scrollTop = atBottom ? msgBox.scrollHeight : oldTop;
  }
  function bindRoom(v) {
    const run = async (action) => { try { await action(); await VIEWS.agentroom(v, true); } catch (e) { toast(`⚠️ ${e.message}`); } };
    const form = v.querySelector('#room-form');
    if (form) form.onsubmit = async (e) => { e.preventDefault(); const input = v.querySelector('#room-text'); const text = input.value.trim(); if (!text) return; const button = form.querySelector('button'); button.disabled = true; try { await post('/api/v2/hub/org/room', { text }); input.value = ''; toast('وصلت رسالتك لرِواق الوكلاء'); await VIEWS.agentroom(v, true); } catch (x) { toast(`⚠️ ${x.message}`); } finally { if (button.isConnected) button.disabled = false; } };
    v.querySelectorAll('[data-room-toggle]').forEach((b) => { b.onclick = () => { const enabled = b.dataset.enabled === 'true'; run(() => post(`/api/v2/hub/org/agent/${b.dataset.roomToggle}`, { enabled: !enabled })); }; });
    v.querySelectorAll('[data-room-run]').forEach((b) => { b.onclick = () => run(() => post('/api/v2/hub/org/run', { agent: b.dataset.roomRun })); });
    const dispatch = v.querySelector('#room-dispatch');
    if (dispatch) dispatch.onsubmit = async (e) => { e.preventDefault(); const button = dispatch.querySelector('button'); button.disabled = true; try { await post('/api/v2/hub/org/dispatch', { agent: v.querySelector('#room-agent').value, title: v.querySelector('#room-title').value.trim(), detail: v.querySelector('#room-detail').value.trim() }); toast('📋 المهمة اتوزعت واتضافت للطابور'); await VIEWS.agentroom(v, true); } catch (x) { toast(`⚠️ ${x.message}`); button.disabled = false; } };
  }

  const centerDigest = (o) => {
    const agents = (o.agents || []).filter((a) => a.every > 0);
    const running = agents.filter((a) => ['queued', 'running'].includes(o.rt?.agents?.[a.id]?.status)).length;
    const clients = (o.cfg?.mcp || []).filter((c) => !c.revoked);
    const callers = clients.filter((c) => c.lastUsed).length;
    const tasks = o.board || [];
    const pending = o.proposals?.length || 0;
    const failed = (o.actions || []).filter((a) => !a.ok).length;
    const date = new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }).format(new Date());
    return [
      'صفقة Hub — ملخص مركز الوكلاء',
      `وقت اللقطة: ${date} (توقيت القاهرة)`,
      `حالة التنفيذ: ${o.cfg?.kill ? 'متوقف بزر الإيقاف' : 'مسموح وفق الصلاحيات الحالية'}`,
      `الوكلاء القابلون للتشغيل: ${agents.length} · نشطون/في الطابور الآن: ${running}`,
      `مهام اللوحة المعروضة: ${tasks.length} · اقتراحات بانتظار المالك: ${pending}`,
      `سجلات عملاء MCP: ${clients.length} · سبق لهم الاستدعاء: ${callers} (وجود سجل لا يعني اتصالًا دائمًا أو أن الدور مفعّل)`,
      `استدعاءات غير ناجحة ضمن السجل المعروض: ${failed}`,
      'المصدر: لقطة من بيانات Hub المتاحة وقت التصدير؛ لا تتضمن مفاتيح أو رموز دخول ولا تثبت حالة النشر الإنتاجي.'
    ].join('\n');
  };

  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename; a.style.display = 'none';
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  async function saveDigestPng(o) {
    const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 820;
    const c = canvas.getContext('2d'); if (!c) throw new Error('تعذر تجهيز صورة الحالة');
    const bg = c.createLinearGradient(0, 0, 1200, 820); bg.addColorStop(0, '#111827'); bg.addColorStop(1, '#211a13');
    c.fillStyle = bg; c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = '#d7ad63'; c.beginPath(); c.roundRect(44, 42, 1112, 736, 28); c.fill();
    c.fillStyle = '#111318'; c.beginPath(); c.roundRect(52, 50, 1096, 720, 22); c.fill();
    c.direction = 'rtl'; c.textAlign = 'right'; c.fillStyle = '#f4d799'; c.font = '700 42px "IBM Plex Sans Arabic", sans-serif';
    c.fillText('صفقة — مركز الوكلاء', 1090, 122);
    c.fillStyle = '#e7e9ee'; c.font = '500 27px "IBM Plex Sans Arabic", sans-serif';
    const lines = centerDigest(o).split('\n').slice(1);
    let y = 190;
    for (const line of lines) {
      let part = '';
      for (const word of line.split(/\s+/)) {
        const next = part ? `${part} ${word}` : word;
        if (part && c.measureText(next).width > 990) { c.fillText(part, 1090, y); y += 48; part = word; }
        else part = next;
      }
      if (part) { c.fillText(part, 1090, y); y += 64; }
    }
    c.fillStyle = '#9aa3b2'; c.font = '400 20px "IBM Plex Sans Arabic", sans-serif';
    c.fillText('صورة ملخص محلية — لم تُرفع إلى أي خدمة', 1090, 720);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('تعذر إنشاء صورة الحالة');
    saveBlob(blob, 'safqa-agent-center-status.png');
  }

  async function captureCenter(o) {
    const display = navigator.mediaDevices?.getDisplayMedia;
    if (!display) { await saveDigestPng(o); toast('📷 حُفظت صورة ملخص الحالة على جهازك'); return; }
    let stream;
    try {
      stream = await display.call(navigator.mediaDevices, { video: { displaySurface: 'browser' }, audio: false });
      const video = document.createElement('video'); video.muted = true; video.srcObject = stream;
      await new Promise((resolve, reject) => { video.onloadedmetadata = resolve; video.onerror = reject; });
      await video.play();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const settings = stream.getVideoTracks()[0]?.getSettings?.() || {};
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(settings.width || video.videoWidth, 3840); canvas.height = Math.min(settings.height || video.videoHeight, 2160);
      const c = canvas.getContext('2d'); if (!c) throw new Error('تعذر تجهيز لقطة الشاشة');
      c.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('تعذر حفظ لقطة الشاشة');
      saveBlob(blob, 'safqa-hub-agent-center.png');
      toast('📷 حُفظت اللقطة محليًا — لم تُرفع إلى صفقة');
    } catch (e) {
      if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') toast('لم تُلتقط صورة. اختر صفحة Hub من نافذة المشاركة أو ألغِ العملية.');
      else throw e;
    } finally { stream?.getTracks?.().forEach((track) => { track.stop(); }); }
  }

  function renderCenter(v, o, room) {
    const agents = (o.agents || []).filter((a) => a.every > 0);
    const enabled = agents.filter((a) => o.cfg?.agents?.[a.id]?.enabled !== false);
    const running = agents.filter((a) => ['queued', 'running'].includes(o.rt?.agents?.[a.id]?.status));
    const clients = (o.cfg?.mcp || []).filter((c) => !c.revoked);
    const cue = clients.find((c) => /cue/i.test(c.name));
    const muse = clients.find((c) => /muse/i.test(c.name));
    const actions = (o.actions || []).slice(0, 8);
    const taskRows = (room.board || o.board || []).slice(0, 6);
    const agentName = (id) => agents.find((a) => a.id === id)?.ar || id || 'الفريق';
    const state = o.cfg?.kill ? ['إيقاف شامل', 'bad'] : running.length ? ['فيه عمل جارٍ', 'warn'] : ['جاهز', 'ok'];
    const mcpUrl = 'https://safqa-api.safqaeg.workers.dev/mcp';
    v.innerHTML = `<section class="agent-center-hero card">
      <div class="agent-center-orb" aria-hidden="true"></div>
      <div class="agent-center-hero-copy"><span class="pill info">لوحة تشغيل موحّدة</span><h2>مركز وكلاء صفقة</h2><p>مكان واحد لمتابعة الفريق، توزيع العمل، مراجعة أثر الأدوات، وربط عملاء MCP بحدود صلاحيات واضحة.</p><div class="row" style="gap:7px;flex-wrap:wrap"><span class="pill ${state[1]}">${state[0]}</span><span class="pill info">${n(enabled.length)} من ${n(agents.length)} وكيل مفعّل</span><span class="pill ${o.proposals?.length ? 'warn' : 'ok'}">${n(o.proposals?.length)} موافقة تنتظر المالك</span></div></div>
      <div class="agent-center-hero-actions"><a class="btn p" href="#/agentroom">💬 افتح رِواق الوكلاء</a><a class="btn s" href="#/aiorg">⚙️ الصلاحيات والمزوّدون</a></div>
    </section>

    <section class="agent-center-kpis" aria-label="ملخص الفريق">
      <article class="card agent-center-kpi"><span>🧠</span><b>${n(agents.length)}</b><small>وكيل قابل للتشغيل</small></article>
      <article class="card agent-center-kpi"><span>⚙️</span><b>${n(running.length)}</b><small>جارٍ أو في الطابور</small></article>
      <article class="card agent-center-kpi"><span>📋</span><b>${n(taskRows.length)}</b><small>مهام ظاهرة في اللوحة</small></article>
      <article class="card agent-center-kpi"><span>🔌</span><b>${n(clients.length)}</b><small>سجل عميل MCP (ليس اتصالًا دائمًا)</small></article>
    </section>

    <section class="agent-center-toolbar card"><div><b>مشاركة وتوثيق</b><small class="muted">الملخص لا يحتوي رموز دخول. اللقطة والصورة تُحفظان محليًا.</small></div><div class="row agent-center-buttons"><button class="btn s" type="button" data-center-shot>📸 لقطة شاشة / صورة حالة</button><button class="btn s" type="button" data-center-copy>📋 نسخ ملخص آمن</button><button class="btn s" type="button" data-center-share>↗ مشاركة الملخص</button><button class="btn s" type="button" data-center-room>💬 إرسال الملخص للرِواق</button><button class="btn s" type="button" data-center-md>⬇️ تنزيل تقرير</button></div></section>

    <div class="agent-center-main-grid">
      <section class="card"><div class="row"><div><b>الوكلاء الآن</b><small class="muted" style="display:block">الحالة من آخر قراءة لـ Hub</small></div><span class="sp"></span><button class="btn s" type="button" data-center-refresh>تحديث</button></div>
        <div class="agent-center-agents">${agents.map((a) => { const rt = o.rt?.agents?.[a.id] || {}; const on = o.cfg?.agents?.[a.id]?.enabled !== false; const st = ST[on ? rt.status : 'off'] || ST.idle; const busy = ['queued', 'running'].includes(rt.status); return `<article class="agent-center-agent"><span class="org-ava">${a.emoji}</span><div class="agent-center-agent-copy"><b>${esc(a.ar)}</b><small>${esc(a.title)}</small><small class="muted">${n(rt.runsToday)} تشغيل اليوم${rt.lastRun ? ` · آخر تشغيل ${ago(rt.lastRun)}` : ''}</small></div><span class="pill ${st[1]}">${busy ? '<span class="spin sm"></span>' : ''}${st[0]}</span><a class="btn s" href="#/aiorg">إدارة</a></article>`; }).join('')}</div>
      </section>

      <section class="card agent-center-integrations"><div class="row"><div><b>شبكة الوكلاء والعملاء</b><small class="muted" style="display:block">MCP هو بوابة التوافق الحالية؛ كل عميل مستقل وقابل للإلغاء.</small></div><span class="sp"></span><a class="btn s" href="#/aiorg">إدارة العملاء</a></div>
        <div class="agent-center-connector"><div class="agent-center-connector-icon">◉</div><div><b>Cue</b><small class="muted">${cue ? `يوجد عميل مُسجّل بهذا الاسم · ${cue.lastUsed ? `آخر استدعاء ${ago(cue.lastUsed)}` : 'لم يُسجّل استدعاء بعد'}؛ هذا لا يثبت اتصالًا دائمًا.` : 'غير مُعدّ في Hub بعد. أنشئ عميل MCP باسم Cue ثم اربطه من إعدادات Cue.'}</small></div><span class="pill ${cue?.lastUsed ? 'info' : 'mut'}">${cue?.lastUsed ? 'سجل استخدام' : 'غير متحقق'}</span></div>
        <div class="agent-center-connector"><div class="agent-center-connector-icon future">M</div><div><b>Muse</b><small class="muted">${muse ? `يوجد عميل مُسجّل بالاسم؛ ${muse.lastUsed ? `آخر استدعاء ${ago(muse.lastUsed)}` : 'لم يُسجّل استدعاء بعد'}، وهذا لا يثبت اتصالًا دائمًا أو توافقًا موثقًا.` : 'غير مُعدّ. نجهّز واجهة MCP عامة، لكن يلزم اختبار توافق Muse ومراجعة/اعتماد المنصة قبل الادعاء بوجود تكامل.'}</small></div><span class="pill mut">${muse ? 'مُسجّل فقط' : 'جاهزية مستقبلية'}</span></div>
        <div class="agent-center-connector"><div class="agent-center-connector-icon">＋</div><div><b>عملاء آخرون</b><small class="muted">يمكن إضافة حتى 10 عملاء MCP بأدوار ونطاقات منفصلة؛ لا توجد صلاحية جماعية افتراضية.</small></div><span class="pill info">MCP Streamable HTTP</span></div>
        <div class="agent-center-endpoint"><small class="muted">عنوان الخادم</small><code dir="ltr">${mcpUrl}</code><button class="btn s" type="button" data-center-endpoint>نسخ العنوان</button></div>
        <div class="agent-center-scopes"><b>قاعدة الأمان</b><p class="small muted">ابدأ بالقراءة فقط. التنفيذ والتحكم منفصلان، والتحكم يقتصر على دور المدير. الحظر والنشر والمال وتغيير الأمان تبقى مقترحات تحتاج قرار المالك.</p></div>
      </section>
    </div>

    <div class="agent-center-main-grid agent-center-lower-grid">
      <section class="card"><div class="row"><div><b>الوارد المهم وسجل الأثر</b><small class="muted" style="display:block">آخر سجلات الأدوات؛ المحتوى التفصيلي يبقى في Hub.</small></div><span class="sp"></span><a class="btn s" href="#/aiorg">السجل الكامل ↗</a></div>
        ${actions.length ? actions.map((x) => { const tier = TIER[x.tier] || ['مراجعة', 'warn']; return `<article class="agent-center-log"><span class="pill ${x.ok ? tier[1] : 'bad'}">${x.ok ? tier[0] : 'تعذر'}</span><div><b>${esc(agentName(x.agent))} · <span dir="ltr" class="mono">${esc(x.tool)}</span></b><small class="muted">${esc(String(x.result || '').slice(0, 170))}</small></div><time>${ago(x.at)}</time></article>`; }).join('') : '<p class="empty small">لا توجد استدعاءات مسجلة حتى الآن.</p>'}
      </section>
      <section class="card"><div class="row"><div><b>المهام والموافقات</b><small class="muted" style="display:block">التنفيذ الحساس لا يتجاوز قرار المالك.</small></div><span class="sp"></span><a class="btn s" href="#/agentroom">إدارة المهام ↗</a></div>
        ${(taskRows.length ? taskRows.map((t) => `<article class="agent-center-task"><div><b>${esc(t.title)}</b><small class="muted">${esc(agentName(t.agent))} · ${esc(t.status || 'مهمة')} · ${ago(t.updated_at || t.at)}</small></div><span class="pill ${t.status === 'request' ? 'warn' : t.status === 'done' ? 'ok' : t.status === 'queued' ? 'info' : 'mut'}">${t.status === 'request' ? 'يحتاج فرز' : t.status === 'done' ? 'تمت' : t.status === 'queued' ? 'في الطابور' : 'مفتوحة'}</span></article>`).join('') : '<p class="empty small">لا توجد مهام مسجلة.</p>')}
        <div class="agent-center-dev"><b>🛠️ استقبال طلب تطوير أو تحسين</b><p class="small muted">يُحفظ في قائمة «يحتاج فرز» فقط، ولا يُرسل لوكيل ولا يُضاف لطابور التنفيذ. لا يغيّر الشفرة ولا ينشرها؛ يتطلب أي تنفيذ لاحق مراجعة وموافقة المالك.</p><form id="center-dev-form"><input class="input" id="center-dev-title" maxlength="120" placeholder="عنوان الطلب (مثل: تحسين بحث الهاتف)" required /><textarea class="input" id="center-dev-detail" maxlength="550" rows="3" placeholder="السلوك الحالي، المطلوب، وخطوات إعادة المشكلة إن وجدت" required></textarea><button class="btn p" type="submit">📥 سجّل طلبًا للفرز</button></form></div>
      </section>
    </div>
    <p class="agent-center-foot muted small">خصوصية: لقطة الشاشة قد تشمل ما تختاره في نافذة النظام؛ اختر تبويب Safqa Hub فقط. لا يرسل زر اللقطة شيئًا إلى الخادم. لا يظهر أي توكن في هذه الصفحة.</p>`;

    const digest = centerDigest(o);
    v.querySelector('[data-center-refresh]').onclick = () => VIEWS.agentcenter(v, true).catch((e) => toast(`⚠️ ${e.message}`));
    v.querySelector('[data-center-shot]').onclick = async () => { try { await captureCenter(o); } catch (e) { toast(`⚠️ ${e.message}`); } };
    v.querySelector('[data-center-copy]').onclick = async () => { try { await navigator.clipboard.writeText(digest); toast('📋 اتنسخ ملخص الحالة الآمن'); } catch { toast('تعذر النسخ تلقائيًا؛ جرّب زر المشاركة أو التقرير'); } };
    v.querySelector('[data-center-share]').onclick = async () => { try { if (navigator.share) await navigator.share({ title: 'صفقة — ملخص مركز الوكلاء', text: digest }); else { await navigator.clipboard.writeText(digest); toast('النسخ متاح بدل قائمة المشاركة'); } } catch (e) { if (e?.name !== 'AbortError') toast(`⚠️ ${e.message}`); } };
    v.querySelector('[data-center-room]').onclick = async () => { if (!confirm('سيُرسل ملخص الحالة إلى رِواق الوكلاء، وسيظهر للعملاء المصرح لهم بقراءة الغرفة. لا يتضمن الملخص أسرارًا. متابعة؟')) return; try { await post('/api/v2/hub/org/room', { text: digest }); toast('وصل ملخص الحالة إلى رِواق الوكلاء'); } catch (e) { toast(`⚠️ ${e.message}`); } };
    v.querySelector('[data-center-md]').onclick = () => saveBlob(new Blob([digest, '\n'], { type: 'text/markdown;charset=utf-8' }), `safqa-agent-center-${new Date().toISOString().slice(0, 10)}.md`);
    v.querySelector('[data-center-endpoint]').onclick = async () => { try { await navigator.clipboard.writeText(mcpUrl); toast('اتنسخ عنوان MCP'); } catch { toast(mcpUrl); } };
    const devForm = v.querySelector('#center-dev-form');
    devForm.onsubmit = async (e) => {
      e.preventDefault(); const button = devForm.querySelector('button'); button.disabled = true;
      const title = v.querySelector('#center-dev-title').value.trim(); const detail = v.querySelector('#center-dev-detail').value.trim();
      try {
        await post('/api/v2/hub/org/dev-request', { title, detail });
        toast('📥 سُجل الطلب للفرز فقط؛ لم يُرسل لوكيل ولم يدخل طابور التنفيذ.'); devForm.reset(); await VIEWS.agentcenter(v, true);
      } catch (e2) { toast(`⚠️ ${e2.message}`); button.disabled = false; }
    };
  }

  VIEWS.agentcenter = async (v, keepScroll) => {
    clearTimeout(timer); const y = window.scrollY;
    const tok = Symbol('agentcenter'); v.__orgTok = tok;
    const [o, room] = await Promise.all([api('/api/v2/hub/org'), api('/api/v2/hub/org/room').catch(() => ({ board: [] }))]);
    if (!v.isConnected || v.__orgTok !== tok) return;
    renderCenter(v, o, room); if (keepScroll) window.scrollTo(0, y);
    timer = setTimeout(() => { if (v.isConnected && v.__orgTok === tok) VIEWS.agentcenter(v, true).catch(() => 0); }, 15_000);
  };

  VIEWS.agentroom = async (v, keepScroll) => {
    clearTimeout(timer);
    const y = window.scrollY;
    const tok = Symbol('agentroom'); v.__orgTok = tok;
    const d = await api('/api/v2/hub/org/room');
    if (!v.isConnected || v.__orgTok !== tok) return;
    drawRoom(v, d); bindRoom(v);
    if (keepScroll) window.scrollTo(0, y);
    timer = setTimeout(async () => {
      if (!v.isConnected || v.__orgTok !== tok) return;
      try { const next = await api('/api/v2/hub/org/room'); if (v.isConnected && v.__orgTok === tok) { drawRoom(v, next); bindRoom(v); timer = setTimeout(() => { if (v.isConnected && v.__orgTok === tok) VIEWS.agentroom(v, true).catch(() => 0); }, 3500); } } catch { timer = setTimeout(() => { if (v.isConnected && v.__orgTok === tok) VIEWS.agentroom(v, true).catch(() => 0); }, 5000); }
    }, 3500);
  };

  VIEWS.aiorg = async (v, keepScroll) => {
    clearTimeout(timer);
    const y = window.scrollY;
    const tok = Symbol('aiorg'); v.__orgTok = tok;
    const o = await api('/api/v2/hub/org');
    if (!v.isConnected || v.__orgTok !== tok) return;
    const open = [...v.querySelectorAll('details[open] > summary')].map((s) => s.textContent);
    try { window.__offaiRemember?.(o); } catch { /* snapshot is best-effort */ }
    render(v, o);
    v.querySelectorAll('details > summary').forEach((s) => { if (open.includes(s.textContent)) s.parentElement.open = true; });
    if (keepScroll) window.scrollTo(0, y);
    const busy = o.rt.queue.length || o.rt.council?.status === 'running' || Object.values(o.rt.agents).some((r) => r.status === 'running' || r.status === 'queued');
    const prevBusy = last && last !== o;
    if (busy) timer = setTimeout(() => { if (v.isConnected && v.__orgTok === tok) VIEWS.aiorg(v, true).catch(() => 0); }, 2500);
    void prevBusy;
  };
}
