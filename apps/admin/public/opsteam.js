// Safqa Hub — «🛠️ فريق التشغيل»: four AI operators (SRE, catalog, gate, triage) running on Omar's own «Deepseek»
// connection, with Workers AI then rules as fallbacks. Status, last runs, findings, auto actions (with undo),
// the owner's approval queue, GitHub issue drafts, and every control (on/off, schedule, daily DeepSeek budget).
import { play } from './asmr.js';

export function installOpsTeam({ PAGES, VIEWS, api, post, esc, ago, toast }) {
  PAGES.splice(1, 0, ['opsteam', '🛠️', 'فريق التشغيل']);
  const SEV = { crit: ['حرج', 'bad', '🔴'], warn: ['تنبيه', 'warn', '🟠'], info: ['معلومة', 'mut', '🔵'] };
  const VIA = { deepseek: ['🐋 DeepSeek', 'ok'], 'workers-ai': ['☁️ Workers AI', 'info'], rules: ['📏 قواعد', 'mut'] };
  const via = (x) => `<span class="pill ${(VIA[x] || ['', 'mut'])[1]}">${(VIA[x] || [x])[0]}</span>`;
  const EVERY = [[30, 'كل نص ساعة'], [60, 'كل ساعة'], [120, 'كل ساعتين'], [240, 'كل 4 ساعات'], [360, 'كل 6 ساعات'], [720, 'كل 12 ساعة'], [1440, 'مرة في اليوم']];

  VIEWS.opsteam = async (v) => {
    const o = await api('/api/v2/hub/ops');
    const e = o.engine || {};
    const ds = e.deepseek;
    const used = o.calls?.deepseek ?? 0;
    const pct = o.settings.budget ? Math.min(100, Math.round((used / o.settings.budget) * 100)) : 100;
    const all = o.agents.flatMap((a) => (o.findings[a.id] || []).map((f) => ({ ...f, a })));
    const crit = all.filter((f) => f.sev === 'crit').length, warn = all.filter((f) => f.sev === 'warn').length;
    v.innerHTML = `
      <div class="card hero" style="padding:18px"><div class="aurora"></div>
        <div class="row" style="position:relative;align-items:flex-start;flex-wrap:wrap;gap:14px">
          <div class="brain-orb ${crit ? 'alert' : ''}" aria-hidden="true"><span>🛠️</span></div>
          <div class="col" style="flex:1;min-width:230px;gap:4px">
            <b style="font-size:21px">فريق التشغيل الذكي</b>
            <span class="small muted">4 وكلاء بيديروا الموقع ويكتشفوا المشاكل ويصلّحوا الآمن منها لوحدهم — الباقي بيستنى موافقتك.</span>
            <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">
              ${ds ? `<span class="pill ok">🐋 ${esc(ds.name)} · ${esc(ds.model)}</span>` : '<span class="pill bad">مفيش ربط DeepSeek شغال للوكلاء</span>'}
              ${e.cooldownUntil ? `<span class="pill warn">⏸️ DeepSeek مهدّي لحد ${new Date(e.cooldownUntil).toLocaleTimeString('ar-EG', { timeZone: 'Africa/Cairo', timeStyle: 'short' })} (429)</span>` : ''}
              <span class="pill ${crit ? 'bad' : warn ? 'warn' : 'ok'}">${crit ? `${crit} حرج` : warn ? `${warn} تنبيه` : 'كله تمام'}</span>
              <span class="pill ${o.approvals.length ? 'warn' : 'mut'}">${o.approvals.length} مستني قرارك</span>
            </div>
          </div>
          <div class="col" style="gap:8px;align-items:flex-end;min-width:200px">
            <div class="row"><span class="small">الفريق شغال</span><button type="button" role="switch" aria-checked="${(o.settings.enabled) ? 'true' : 'false'}" class="switch ${o.settings.enabled ? 'on' : ''}" id="oen" aria-label="تشغيل فريق التشغيل"></button></div>
            <div class="row"><span class="small">ينفّذ الآمن لوحده</span><button type="button" role="switch" aria-checked="${(o.settings.auto) ? 'true' : 'false'}" class="switch ${o.settings.auto ? 'on' : ''}" id="oauto" aria-label="تنفيذ تلقائي للإجراءات الآمنة"></button></div>
          </div>
        </div>
        <div class="vitals" style="position:relative">
          <div class="vital ${pct < 90 ? 'ok' : 'bad'}"><i></i><b>ميزانية DeepSeek النهارده</b><small>${used} / ${o.settings.budget} نداء</small></div>
          <div class="vital ${ds && (ds.errors || 0) < Math.max(3, (ds.today || 0) / 2) ? 'ok' : 'bad'}"><i></i><b>المفتاح كله النهارده</b><small>${ds ? `${ds.today} / ${ds.cap || '∞'} · ${ds.errors} خطأ${ds.lastStatus ? ` · آخر رد ${ds.lastStatus}` : ''}` : '—'}</small></div>
          <div class="vital ${(e.workersAiLeft ?? 0) > 25 ? 'ok' : 'bad'}"><i></i><b>الاحتياطي: Workers AI</b><small>${e.workersAiLeft ?? '—'} نداء باقي · استُخدم ${o.calls?.workersAi ?? 0}</small></div>
          <div class="vital ok"><i></i><b>دورات بالقواعد بس</b><small>${o.calls?.rules ?? 0} النهارده</small></div>
        </div>
        <div class="row" style="position:relative;gap:8px;flex-wrap:wrap;margin-top:10px">
          <label class="small">ميزانية DeepSeek اليومية للفريق <input id="obud" type="number" min="0" max="1000" value="${o.settings.budget}" style="width:80px"></label>
          <label class="small">جولات تفكير لكل تشغيل <select id="orounds">${[1, 2, 3].map((n) => `<option ${n === o.settings.rounds ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <button type="button" class="btn s" id="osave" data-sfx="tap">💾 حفظ</button>
          <span class="small muted">المفتاح نفسه عليه حد ${ds?.cap ?? '—'}/يوم ومشترك مع البوابة والموقع — غيّره من «الربط والمفاتيح».</span>
        </div>
      </div>

      <div class="grid2">${o.agents.map((a) => `
        <div class="card" data-ag="${a.id}">
          <div class="row" style="align-items:flex-start;gap:10px">
            <span style="font-size:26px">${a.emoji}</span>
            <div class="col" style="flex:1;min-width:0;gap:2px"><b>${esc(a.ar)}</b><small class="muted">${esc(a.role)}</small>
              <small class="muted">آخر تشغيل: ${a.last ? ago(a.last) : 'لسه'}${a.summary ? ` · ${via(a.summary.via)}` : ''}</small></div>
            <button type="button" role="switch" aria-checked="${(a.cfg.on) ? 'true' : 'false'}" class="switch ${a.cfg.on ? 'on' : ''}" data-on aria-label="تشغيل ${esc(a.ar)}"></button>
          </div>
          ${a.summary ? `<p style="margin:8px 0;line-height:1.8">${esc(a.summary.text)}</p>` : ''}
          <div class="row" style="gap:6px;flex-wrap:wrap">
            <select data-every aria-label="الجدول">${EVERY.map(([m, t]) => `<option value="${m}" ${m === a.cfg.every ? 'selected' : ''}>${t}</option>`).join('')}</select>
            <button type="button" class="btn s p" data-run data-sfx="whoosh">⚡ شغّله دلوقتي</button>
          </div>
          <div class="fixes" style="margin-top:6px">${a.actions.map((x) => `<span class="pill mut">${esc(x.ar)}</span>`).join('')}</div>
          <div style="margin-top:8px">${(o.findings[a.id] || []).slice(0, 6).map((f) => `<div class="finding"><span>${SEV[f.sev][2]}</span><div style="flex:1;min-width:0"><b>${esc(f.title)}</b>${f.detail ? `<small class="muted">${esc(f.detail)}</small>` : ''}<small class="muted">دليل: ${f.refs.map(esc).join('، ')} · ${via(f.via)}</small></div></div>`).join('') || '<p class="muted small">🟢 مفيش مشاكل في آخر تشغيل.</p>'}</div>
        </div>`).join('')}
      </div>

      <div class="card"><h3>🧑‍⚖️ محتاج قرارك <span class="small muted">(${o.approvals.length})</span></h3>
        ${o.approvals.length ? o.approvals.map((p) => `<div class="finding" data-p="${esc(p.id)}"><span>⏳</span><div style="flex:1;min-width:0"><b>${esc(o.actionAr[p.type] || p.type)} — ${esc(p.title || p.target)}</b><small class="muted">${esc(p.why)} · ${esc((o.agents.find((a) => a.id === p.agent) || {}).ar || p.agent)} · ${ago(p.at)}</small>${p.body ? `<details><summary class="small">التفاصيل</summary><pre style="white-space:pre-wrap;font-size:12px">${esc(p.body)}</pre></details>` : ''}</div><button type="button" class="btn s p" data-d="apply" data-sfx="ok">✅ وافق</button><button type="button" class="btn s" data-d="skip" data-sfx="no">ارفض</button></div>`).join('') : '<p class="muted small">مفيش حاجة مستنياك. رفع الحظر وقفل المزايا وفتح الـ issues عمرهم ما بيتعملوا من غيرك، والفلوس والمسح والنشر مش في صلاحيات الفريق أصلًا.</p>'}
      </div>

      <div class="card"><h3>🤖 اللي عمله لوحده</h3>
        ${o.actions.length ? o.actions.slice(0, 20).map((d) => `<div class="finding" data-u="${esc(d.id)}"><span>${d.by.startsWith('agent:') ? '🤖' : '👤'}</span><div style="flex:1;min-width:0"><b>${esc(o.actionAr[d.type] || d.type)} «${esc(d.target)}»</b><small class="muted">${esc(d.why)} → ${esc(d.note)} · ${ago(d.at)}</small></div><span class="pill ${d.status === 'done' ? 'ok' : d.status === 'failed' ? 'bad' : 'mut'}">${d.status === 'done' ? 'اتنفذ' : d.status === 'failed' ? 'فشل' : 'اترجع'}</span>${d.status === 'done' && ['product.demote', 'flag.off'].includes(d.type) ? '<button type="button" class="btn s" data-undo data-sfx="whoosh">↩️ رجّع</button>' : ''}</div>`).join('') : '<p class="muted small">لسه ما احتاجش يعمل حاجة.</p>'}
      </div>

      <div class="card"><h3>🐙 مسودات GitHub <span class="small muted">${e.github ? 'بتتفتح لما توافق' : 'من غير GITHUB_TOKEN: بتفتح صفحة issue جاهزة وانت اللي تبعت'}</span></h3>
        ${o.issues.length ? o.issues.map((i) => `<div class="finding"><span>${i.url ? '✅' : '📝'}</span><div style="flex:1;min-width:0"><b>${esc(i.title)}</b><small class="muted">${esc(i.body.split('\n')[0].slice(0, 160))} · ${ago(i.at)}</small></div><a class="btn s ${i.url ? '' : 'p'}" href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">${i.url ? 'افتح' : '🐙 مسودة'}</a></div>`).join('') : '<p class="muted small">مفيش مشاكل كود محتاجة issue.</p>'}
      </div>

      <div class="card"><h3>📜 آخر التشغيلات</h3>
        ${o.runs.length ? o.runs.slice(0, 12).map((r) => { const a = o.agents.find((x) => x.id === r.agent) || {}; return `<div class="finding"><span>${a.emoji || '•'}</span><div style="flex:1;min-width:0"><b>${esc(a.ar || r.agent)} ${via(r.via)}</b><small class="muted">${r.findings} ملاحظة · ${r.actions} إجراء · ${r.approvals} للموافقة${r.dropped ? ` · ${r.dropped} اتشال (من غير دليل)` : ''} · ${r.calls} نداء AI · ${(r.ms / 1000).toFixed(1)}ث · ${r.by === 'cron' ? 'تلقائي' : 'يدوي'} · ${ago(r.at)}</small>${r.note ? `<small class="muted">⚠️ ${esc(r.note)}</small>` : ''}</div></div>`; }).join('') : '<p class="muted small">لسه ماحصلش تشغيل — أول دورة تلقائية خلال ربع ساعة، أو اضغط «شغّله دلوقتي».</p>'}
      </div>`;

    const again = () => VIEWS.opsteam(v);
    const save = async (patch, msg) => { try { await post('/api/v2/hub/ops/settings', patch); if (msg) toast(msg); } catch (x) { toast(`⚠️ ${x.message}`); } again(); };
    v.querySelector('#oen').onclick = () => { play(o.settings.enabled ? 'no' : 'chime'); save({ enabled: !o.settings.enabled }); };
    v.querySelector('#oauto').onclick = () => save({ auto: !o.settings.auto });
    v.querySelector('#osave').onclick = () => save({ budget: Number(v.querySelector('#obud').value), rounds: Number(v.querySelector('#orounds').value) }, '💾 اتحفظ');
    v.querySelectorAll('[data-ag]').forEach((card) => {
      const id = card.dataset.ag; const a = o.agents.find((x) => x.id === id);
      card.querySelector('[data-on]').onclick = () => save({ agents: { [id]: { on: !a.cfg.on } } });
      card.querySelector('[data-every]').onchange = (ev) => save({ agents: { [id]: { every: Number(ev.target.value) } } }, '⏱️ الجدول اتغيّر');
      card.querySelector('[data-run]').onclick = async (ev) => { ev.target.disabled = true; ev.target.textContent = '🧠 بيفكّر…'; try { const out = await post('/api/v2/hub/ops/run', { agent: id }); play('chime'); toast(`${a.emoji} خلص — ${out.run.findings} ملاحظة عن طريق ${(VIA[out.run.via] || [out.run.via])[0]}`); } catch (x) { play('no'); toast(`⚠️ ${x.message}`); } again(); };
    });
    v.querySelectorAll('[data-p]').forEach((r) => r.querySelectorAll('[data-d]').forEach((btn) => { btn.onclick = async () => { try { const out = await post(`/api/v2/hub/ops/approvals/${r.dataset.p}`, { decision: btn.dataset.d }); toast(out.note || (out.skipped ? 'اترفض — مش هيتقترح تاني أسبوع' : '✅')); if (out.url) window.open(out.url, '_blank', 'noopener'); } catch (x) { toast(`⚠️ ${x.message}`); } again(); }; }));
    v.querySelectorAll('[data-u] [data-undo]').forEach((btn) => { btn.onclick = async () => { if (!confirm('ترجّع الإجراء ده؟')) return; try { await post(`/api/v2/hub/ops/undo/${btn.closest('[data-u]').dataset.u}`); toast('↩️ رجع'); } catch (x) { toast(`⚠️ ${x.message}`); } again(); }; });
  };
}
