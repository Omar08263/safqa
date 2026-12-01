// Safqa Hub — «🤖 فريق الذكاء الاصطناعي»: org chart, live status, permissions, models/providers, proposals inbox, tool log.
// Runs are queued in the OrgDO (instant 202) and this page polls only while something is queued/running.
import { play } from './asmr.js';

export function installOrg({ PAGES, VIEWS, api, post, esc, ago, toast }) {
  PAGES.splice(2, 0, ['aiorg', '🤖', 'فريق الذكاء الاصطناعي']);
  const ST = { idle: ['جاهز', 'ok'], queued: ['في الطابور', 'info'], running: ['شغال دلوقتي', 'warn'], waiting: ['مستني حصة', 'mut'], error: ['حصلت مشكلة', 'bad'], off: ['متوقف', 'mut'] };
  const TIER = { read: ['قراءة', 'info'], auto: ['ينفّذ', 'ok'], approval: ['بموافقتك', 'warn'] };
  const n = (x) => `<bdi>${Number(x || 0).toLocaleString('en-US')}</bdi>`;
  const later = (ms) => { if (!ms) return '—'; const m = Math.round((ms - Date.now()) / 60000); return m <= 0 ? 'دلوقتي' : m < 60 ? `بعد <bdi>${m}</bdi> دقيقة` : `بعد <bdi>${Math.round(m / 60)}</bdi> ساعة`; };
  const shortModel = (m) => (m ? esc(String(m).replace(/^workers-ai\|@cf\//, '').replace('|', ' · ')) : '—');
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
        ${a.every ? `<button class="switch ${on ? 'on' : ''}" data-en aria-label="تشغيل/إيقاف ${esc(a.ar)}"></button>` : ''}
      </div>
      <div class="row small" style="flex-wrap:wrap;gap:6px;margin-top:8px"><span class="pill ${st[1]}">${busy ? '<span class="spin sm"></span>' : ''}${st[0]}</span>
        ${a.every ? `<span class="pill mut">كل <bdi>${a.every >= 60 ? a.every / 60 : a.every}</bdi> ${a.every >= 60 ? 'ساعة' : 'دقيقة'}</span>` : '<span class="pill mut">بيراجع قبل التنفيذ</span>'}
        <span class="pill mut">النهارده ${n(rt.runsToday)} / ${n(a.dailyRuns)}</span></div>
      <div class="small muted" style="margin-top:6px">آخر تشغيل: ${rt.lastRun ? ago(rt.lastRun) : '—'}${a.every ? ` · الجاي: ${later(rt.nextRun)}` : ''} · الموديل: <span dir="ltr" class="mono">${shortModel(rt.model)}</span></div>
      ${rt.note ? `<p class="org-note">${esc(rt.note)}</p>` : ''}
      ${(rt.lastActions || []).length ? `<ul class="org-did">${rt.lastActions.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${tools.length ? `<div class="org-tools" aria-label="أدوات ${esc(a.ar)}">${tools.map((t) => { const off = cfg.perms?.[t.id] === false; return `<button type="button" class="org-tool ${t.tier} ${off ? 'off' : ''}" data-tool="${esc(t.id)}" title="${esc(t.desc)} — ${off ? 'مقفولة' : 'مسموحة'} (دوس للتبديل)">${off ? '🚫' : t.tier === 'approval' ? '✋' : t.tier === 'auto' ? '⚡' : '👁️'} ${esc(t.ar)}</button>`; }).join('')}</div>` : ''}
      <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
        <select class="org-model" data-pin aria-label="الموديل">${models.map(([v, l]) => `<option value="${esc(v)}" ${String(cfg.pin || '') === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        ${a.every ? `<button class="btn s p" data-run ${busy || !on || o.cfg.kill ? 'disabled' : ''} data-sfx="tap">${busy ? '⏳ ' + st[0] : '▶ شغّله دلوقتي'}</button>` : ''}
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
        ${o.providers.map((p) => usageBar(`${p.kind === 'selfhost' ? '🖥️' : '🔑'} ${esc(p.label)} ${p.enabled ? '' : '(متوقف)'}`, p.use?.req || 0, p.dailyCap, `${esc(p.models.join(' · ') || 'لسه مفيش موديل — دوس اختبار')}${p.lastTest ? ` · آخر اختبار: ${p.lastTest.ok ? '✅' : '⚠️'} ${esc(p.lastTest.note)}` : ''}${cbNote(p.use)}${p.use?.err ? ` · آخر خطأ: ${esc(p.use.err)}` : ''}<span class="row" style="gap:6px;margin-top:6px"><button class="btn s" data-ptest="${esc(p.id)}">🧪 اختبار</button><button class="btn s" data-ptoggle="${esc(p.id)}">${p.enabled ? '⏸️ وقّف' : '▶️ شغّل'}</button><button class="btn s" data-prm="${esc(p.id)}">🗑️ شيل</button></span>`)).join('')}
      </div>
      ${o.use.queuedNoQuota ? `<p class="hint small">⏸️ اتأجل ${n(o.use.queuedNoQuota)} تشغيل النهارده لأن الحصص خلصت — بيكملوا لوحدهم بعدين (ومفيش حاجة بتقع).</p>` : ''}
      <details class="org-add"><summary>➕ ضيف سيرفر أو مفتاح</summary>
        <form id="padd" class="col" style="gap:8px;margin-top:8px" autocomplete="off">
          <select id="pkind">${Object.entries(pres).map(([k, v]) => `<option value="${k}">${esc(v.ar)}</option>`).join('')}</select>
          <p class="small muted" id="pnote"></p>
          <input class="input" id="pbase" dir="ltr" placeholder="https://qwen.example.com/v1" />
          <input class="input" id="pkey" type="password" dir="ltr" autocomplete="new-password" placeholder="API key (اختياري للسيرفر الخاص)" />
          <input class="input" id="pmodels" dir="ltr" placeholder="qwen3:8b" />
          <div class="row" style="gap:8px"><button class="btn p" type="submit">حفظ</button><a class="btn s" id="psign" target="_blank" rel="noopener" style="display:none">جيب مفتاح مجاني ↗</a></div>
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
  function mcpHtml(o) {
    const cl = (o.cfg.mcp || []).filter((c) => !c.revoked);
    const acts = o.actions.filter((x) => String(x.agent).startsWith('mcp:')).slice(0, 8);
    const url = 'https://safqa-api.safqaeg.workers.dev/mcp';
    return `<div class="card"><b style="font-size:17px">🔌 عملاء MCP — أي وكيل يتحكم في صفقة</b>
      <p class="small muted">Claude أو Cursor أو وكيل Ollama/Hermes على جهازك أو n8n يقدروا يستخدموا نفس أدوات الفريق ونفس القيود: أدوات القراءة بتشتغل، أدوات الكتابة بس لو سمحت، والحاجات الحساسة بتيجي هنا كاقتراح تستنى موافقتك. الرابط: <span dir="ltr" class="mono">${esc(url)}</span> — الشرح في <span dir="ltr" class="mono">docs/mcp.md</span>.</p>
      ${freshToken ? `<div class="org-note" role="status"><b>🔑 انسخ التوكن دلوقتي — مش هيظهر تاني:</b><div class="row" style="gap:6px;margin-top:6px"><input class="input mono" dir="ltr" readonly id="mtok" value="${esc(freshToken)}" /><button class="btn s" id="mcopy">نسخ</button></div></div>` : ''}
      ${cl.length ? cl.map((c) => `<div class="finding"><span>🔌</span><div style="flex:1;min-width:0"><b>${esc(c.name)}</b> <span class="pill ${c.scopes.includes('auto') ? 'warn' : 'info'}">${c.scopes.includes('auto') ? 'قراءة + تنفيذ' : 'قراءة بس'}</span><small class="muted">${n(c.calls)} استدعاء · ${c.lastUsed ? `آخر استخدام ${ago(c.lastUsed)}` : 'لسه ما اتصلش'} · اتعمل ${ago(c.createdAt)}</small></div><button class="btn s danger" data-mrv="${esc(c.id)}">إلغاء</button></div>`).join('') : '<p class="small muted">مفيش عملاء لسه.</p>'}
      <form id="mform" class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><input class="input" id="mname" placeholder="اسم العميل (مثلًا Claude على اللابتوب)" maxlength="40" style="flex:1;min-width:180px" /><label class="small row" style="gap:4px"><input type="checkbox" id="mauto" /> يسمح بالتنفيذ (⚡)</label><button class="btn s p">➕ توكن جديد</button></form>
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
            <div class="row" style="gap:8px"><input class="input" id="goal" value="${esc(o.cfg.goal)}" /><button class="btn s" id="goalsave">حفظ</button></div>
            ${o.rt.plan ? `<p class="org-note" style="margin:4px 0 0">🧭 خطة المدير (${ago(o.rt.plan.at)}): ${esc(o.rt.plan.summary)}</p>` : ''}
          </div>
          <div class="col" style="gap:8px;align-items:stretch;min-width:200px">
            <button class="btn p" id="runall" ${o.cfg.kill ? 'disabled' : ''} data-sfx="tap">▶ شغّل الفريق كله</button>
            <button class="btn ${o.cfg.kill ? 'p' : 'danger'}" id="kill">${o.cfg.kill ? '▶️ رجّع الفريق يشتغل' : '🛑 إيقاف كامل'}</button>
            <div class="row small" style="gap:6px;flex-wrap:wrap"><span class="pill ${pend ? 'warn' : 'ok'}">${n(pend)} مستني قرارك</span><span class="pill info">${n(o.rt.queue.length)} في الطابور</span></div>
          </div></div></div>
      ${o.rt.pauseUntil && o.rt.pauseUntil > Date.now() ? `<div class="card" role="status" style="border-color:var(--st-warn)"><b>⏸️ الفريق واقف مؤقتًا</b><p class="small muted">${esc(o.rt.pauseWhy || '')}</p></div>` : ''}
      ${councilHtml(o)}
      ${pend ? `<div class="card"><b style="font-size:17px">✋ مستني موافقتك (${n(pend)})</b>${o.proposals.map((p) => `<div class="finding" data-p="${esc(p.id)}"><span>📝</span><div style="flex:1;min-width:0"><b>${esc(p.title)}</b><small class="muted">${esc(p.why || '')}${p.critic ? ` · 🦉 ${esc(p.critic)}` : ''} · ${ago(p.at)}</small><pre class="org-pre" dir="ltr">${esc(p.input)}</pre></div><div class="col" style="gap:6px"><button class="btn s p" data-d="approve">✅ وافق</button><button class="btn s" data-d="reject">❌ ارفض</button></div></div>`).join('')}</div>` : ''}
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
    v.querySelector('#mform').onsubmit = (e) => { e.preventDefault(); const name = v.querySelector('#mname').value.trim(); if (!name) return toast('اكتب اسم'); const auto = v.querySelector('#mauto').checked; if (auto && !confirm('التوكن ده هيقدر ينفّذ أدوات ⚡ (نشر عروض متأكد منها، إشعارات للمشتركين، مسودات). الحساس برضه هيستنى موافقتك. تمام؟')) return; act(async () => { const r = await post('/api/v2/hub/org/mcp', { op: 'create', name, auto }); freshToken = r.token; }, '🔑 التوكن اتعمل — انسخه'); };
    v.querySelectorAll('[data-mrv]').forEach((b) => { b.onclick = () => { if (confirm('تلغي العميل ده؟ هيتقفل فورًا.')) act(() => post('/api/v2/hub/org/mcp', { op: 'revoke', id: b.dataset.mrv }), 'اتلغى'); }; });
    const mc = v.querySelector('#mcopy'); if (mc) mc.onclick = () => { navigator.clipboard?.writeText(freshToken).then(() => { toast('📋 اتنسخ'); freshToken = null; }); };
    const ghrm = v.querySelector('#ghrm'); if (ghrm) ghrm.onclick = () => act(() => post('/api/v2/hub/org/settings', { github: null }), 'اتشال');
  }

  VIEWS.aiorg = async (v, keepScroll) => {
    clearTimeout(timer);
    const y = window.scrollY;
    const o = await api('/api/v2/hub/org');
    if (!v.isConnected) return;
    const open = [...v.querySelectorAll('details[open] > summary')].map((s) => s.textContent);
    try { window.__offaiRemember?.(o); } catch { /* snapshot is best-effort */ }
    render(v, o);
    v.querySelectorAll('details > summary').forEach((s) => { if (open.includes(s.textContent)) s.parentElement.open = true; });
    if (keepScroll) window.scrollTo(0, y);
    const busy = o.rt.queue.length || o.rt.council?.status === 'running' || Object.values(o.rt.agents).some((r) => r.status === 'running' || r.status === 'queued');
    const prevBusy = last && last !== o;
    if (busy) timer = setTimeout(() => { if (location.hash.includes('aiorg') && v.isConnected) VIEWS.aiorg(v, true).catch(() => 0); }, 2500);
    void prevBusy;
  };
}
