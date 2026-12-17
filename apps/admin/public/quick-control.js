// Safqa Hub → «⚡ التحكم السريع»: security events, appeals, pending-ban queue (one tap), scan + Turnstile toggles, invites shortcut.
// Live: re-polls every 30 s while the page is open and visible (no KV writes on reads; 30 s since the strict D1 budget, 2026-12-17).
// 🧮 Strict D1 budget card: today's reads/writes vs the caps, this hour, level, throttled tiers + owner controls.
import { play } from './asmr.js';
export function installQuickControl({ PAGES, VIEWS, api, post, esc, toast }) {
  PAGES.splice(0, 0, ['quick', '⚡', 'التحكم السريع']);
  const when = (t) => { try { return new Date(t * 1000).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' }); } catch { return ''; } };
  const OUT = { innocent: '✅ بريء — اتفك', guilty: '⛔ مذنب — اتشدد', clear: '— مفيش تقييد' };
  VIEWS.quick = async (v) => {
    let S, G, N, B, timer;
    const load = async () => { [S, G, N, B] = await Promise.all([api('/api/v2/admin/shield'), api('/api/v2/admin/gate3').catch(() => null), api('/api/v2/admin/notes').catch(() => null), api('/api/v2/admin/budget').catch(() => null)]); };
    const draw = () => {
      const pend = S.bans.filter((b) => b.status === 'pending');
      v.innerHTML = `
      <div class="card"><h3 class="cn-h2">⚡ التحكم السريع</h3>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="qscan" ${S.scan ? 'checked' : ''}/> 🛡️ كشف الاختراق على السيرفر (فحص المسارات والحقن والسكانرز)</label>
        ${G ? `<label style="display:flex;gap:8px;align-items:center;margin-top:8px">🔐 Turnstile: <select id="qts">${['auto', 'off', 'monitor', 'enforce'].map((m) => `<option ${G.cfg.tsMode === m ? 'selected' : ''} value="${m}">${{ auto: 'حسب السيرفر', off: 'مقفول', monitor: 'مراقبة', enforce: 'إجباري' }[m]}</option>`).join('')}</select></label>` : ''}
        <p style="margin-top:10px"><a href="#named">💌 الدعوات بالاسم</a> · <a href="#gate3">🚪 الدخول والدعوات</a></p>
      </div>
      ${B && B.state ? (() => { const st = B.state, c = st.caps, u = st.used, f = (n) => Number(n || 0).toLocaleString('en'), bar = (p) => `<div style="height:8px;border-radius:6px;background:#8883;overflow:hidden"><div style="height:100%;width:${Math.min(100, p)}%;background:${p >= 100 ? '#e5484d' : p >= st.cfg.bgPct ? '#f5a524' : '#1fa67a'}"></div></div>`, LV = { ok: '🟢 كله شغال', background_stopped: '🟠 المهام الخلفية واقفة (توفير)', normal_limited: '🔴 الكتالوج والبحث من النسخة المحفوظة', essential_only: '⛔ الأساسي بس (حد D1 خلص)' }, TR = { background: 'الخلفية (الصيادين والإحصائيات)', normal: 'العادي (الكتالوج والبحث)' }; return `<div class="card" data-qa="budget"><h3 class="cn-h2">🧮 ميزانية قاعدة البيانات (D1 — صارمة)</h3>
        <p><b>${LV[st.level] || st.level}</b>${st.throttled.length ? ` · واقف دلوقتي: ${st.throttled.map((t) => TR[t] || t).join('، ')}` : ''}</p>
        <div style="display:grid;gap:8px;margin-top:8px">
          <div>📖 قراءة النهارده: <b>${f(u.readsDay)}</b> / ${f(c.readDay)} (${st.pct.readsDay}%)${bar(st.pct.readsDay)}</div>
          <div>✍️ كتابة النهارده: <b>${f(u.writesDay)}</b> / ${f(c.writeDay)} (${st.pct.writesDay}%)${bar(st.pct.writesDay)}</div>
          <div class="muted">⏱️ الساعة دي: قراءة ${f(u.readsHour)} / ${f(c.readHour)} · كتابة ${f(u.writesHour)} / ${f(c.writeHour)}</div>
          <div class="muted">الحد المجاني الحقيقي: ${f(B.limits.reads)} قراءة و ${f(B.limits.writes)} كتابة في اليوم — بيتجدد 2:00 بالليل بتوقيت القاهرة</div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px;align-items:center">
          <label>سقف القراءة % <input id="brp" type="number" min="10" max="90" value="${st.cfg.readPct}" style="width:64px"/></label>
          <label>سقف الكتابة % <input id="bwp" type="number" min="10" max="90" value="${st.cfg.writePct}" style="width:64px"/></label>
          <label>الخلفية تقف عند % <input id="bbg" type="number" min="10" max="95" value="${st.cfg.bgPct}" style="width:64px"/></label>
          <label>سماحية الساعة × <input id="bhm" type="number" min="1" max="6" value="${st.cfg.hourMult}" style="width:52px"/></label>
          <label>كاش (ثانية) <input id="bct" type="number" min="60" max="3600" value="${st.cfg.cacheTtl}" style="width:72px"/></label>
          <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="ben" ${st.cfg.enforce ? 'checked' : ''}/> تطبيق صارم</label>
          <button class="btn" id="bsave">حفظ</button><button class="btn" id="breset">رجوع للافتراضي</button></div>
        ${B.topReads && B.topReads.length ? `<p class="muted" style="margin-top:8px">أكتر استهلاك قراءة النهارده: ${B.topReads.slice(0, 5).map((j) => `${esc(j.job)} ${f(j.rows)}`).join(' · ')}</p>` : ''}
      </div>`; })() : ''}
      ${N && N.cfg ? `<div class="card"><h3 class="cn-h2">🔔 إشعارات العروض اللايف</h3>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="non" ${N.cfg.on ? 'checked' : ''}/> تشغيل الرسائل التلقائية (قوالب عربي — عروض حقيقية بس)</label>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px">
          <label>أقل خصم % <input id="nmin" type="number" min="5" max="90" value="${N.cfg.minPct}" style="width:70px"/></label>
          <label>أقصى رسائل/ساعة <input id="nph" type="number" min="1" max="60" value="${N.cfg.perHour}" style="width:70px"/></label>
          <button class="btn" id="nsave">حفظ</button><button class="btn gold" id="ntest">🧪 تجربة ليا أنا بس</button></div>
        <p class="muted" style="margin-top:8px">آخر 10 رسائل:</p>
        ${N.notes.length ? N.notes.map((n) => `<div style="padding:4px 0;border-bottom:1px solid #8882">${esc(n.txt)} <small class="muted">${when(n.at / 1000)}${n.test ? ' · تجربة' : ''}</small></div>`).join('') : '<p class="muted">لسه مفيش رسائل (بتتبعت لما يجي عرض حقيقي يعدّي الحد).</p>'}
      </div>` : ''}
      <div class="card"><h3 class="cn-h2">⏳ حظر دائم مستني موافقتك (${pend.length})</h3>
        ${pend.length ? pend.map((b) => `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid #8883"><span style="flex:1">${esc(b.reason)} <small class="muted">${esc(b.evidence)} · ${when(b.created_at)}</small></span><button class="btn warn" data-ban="${esc(b.id)}">✔ احظر نهائي</button><button class="btn" data-rej="${esc(b.id)}">✖ ارفض</button></div>`).join('') : '<p class="muted">مفيش حاجة مستنياك.</p>'}
      </div>
      <div class="card"><h3 class="cn-h2">💬 التظلمات</h3>
        ${S.appeals.length ? S.appeals.map((a) => `<div style="padding:6px 0;border-bottom:1px solid #8883">${OUT[a.outcome] || esc(a.outcome)} · ${esc(a.reason)} ${a.reward ? `· 🎁 ${esc(a.reward)}` : ''}<br><small class="muted">${when(a.created_at)} ${a.message ? '· «' + esc(a.message) + '»' : ''}</small></div>`).join('') : '<p class="muted">لسه مفيش تظلمات.</p>'}
      </div>
      <div class="card"><h3 class="cn-h2">🛡️ آخر أحداث الحماية</h3>
        ${S.events.length ? S.events.map((e) => `<div style="padding:4px 0;border-bottom:1px solid #8882"><b>${esc(e.kind)}</b> <small class="muted">${when(e.created_at)}</small><br><small>${esc(String(e.detail || '').slice(0, 160))}</small></div>`).join('') : '<p class="muted">مفيش أحداث.</p>'}
      </div>`;
      v.querySelector('#qscan').addEventListener('change', async (e) => { try { await post('/api/v2/admin/shield/cfg', { scan: e.target.checked }); play('ok'); toast('✅ اتسجّل'); } catch (er) { toast(`⚠️ ${er.message}`); } });
      v.querySelector('#qts')?.addEventListener('change', async (e) => { try { const r = await post('/api/v2/admin/gate3', { ...G.cfg, tsMode: e.target.value }); G.cfg = r.cfg; play('ok'); toast('✅ Turnstile اتغيّر'); } catch (er) { toast(`⚠️ ${er.message}`); } });
      v.querySelector('#non')?.addEventListener('change', async (e) => { try { await post('/api/v2/admin/notes', { on: e.target.checked }); play('ok'); toast('✅ اتسجّل'); } catch (er) { toast(`⚠️ ${er.message}`); } });
      v.querySelector('#nsave')?.addEventListener('click', async () => { try { await post('/api/v2/admin/notes', { minPct: Number(v.querySelector('#nmin').value), perHour: Number(v.querySelector('#nph').value) }); play('ok'); toast('✅ اتحفظ'); await load(); draw(); } catch (er) { toast(`⚠️ ${er.message}`); } });
      v.querySelector('#ntest')?.addEventListener('click', async () => { try { const r = await post('/api/v2/admin/notes', { test: true }); play('ok'); toast(r.test.txt); await load(); draw(); } catch (er) { toast(`⚠️ ${er.message}`); } });
      const bsave = async (body) => { try { const r = await post('/api/v2/admin/budget', body); play('ok'); toast('✅ الميزانية اتحدثت'); B = { ...B, state: r.state }; draw(); } catch (er) { toast(`⚠️ ${er.message}`); } };
      v.querySelector('#bsave')?.addEventListener('click', () => bsave({ readPct: Number(v.querySelector('#brp').value), writePct: Number(v.querySelector('#bwp').value), bgPct: Number(v.querySelector('#bbg').value), hourMult: Number(v.querySelector('#bhm').value), cacheTtl: Number(v.querySelector('#bct').value), enforce: v.querySelector('#ben').checked }));
      v.querySelector('#breset')?.addEventListener('click', () => { if (confirm('ترجع للأرقام الافتراضية (70% / 70% / 60%)؟')) bsave({ reset: true }); });
      const decide = async (id, approve) => { try { await post('/api/v2/admin/shield/ban', { id, approve }); play(approve ? 'no' : 'ok'); toast(approve ? '⛔ اتحظر نهائي' : '✅ اترفض'); await load(); draw(); } catch (er) { toast(`⚠️ ${er.message}`); } };
      v.querySelectorAll('[data-ban]').forEach((b) => b.addEventListener('click', () => { if (confirm('حظر نهائي؟')) decide(b.dataset.ban, true); }));
      v.querySelectorAll('[data-rej]').forEach((b) => b.addEventListener('click', () => decide(b.dataset.rej, false)));
    };
    v.innerHTML = '<div class="card">…</div>';
    try { await load(); draw(); } catch (e) { v.innerHTML = `<div class="card">⚠️ ${esc(e.message)}</div>`; return; }
    clearInterval(window.__qcTimer);
    window.__qcTimer = timer = setInterval(async () => {
      if (!document.body.contains(v)) { clearInterval(timer); return; }
      if (document.hidden || v.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
      try { const old = JSON.stringify(S); await load(); if (JSON.stringify(S) !== old) draw(); } catch { /* keep last */ }
    }, 30000);
  };
}
