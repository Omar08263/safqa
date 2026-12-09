// Safqa Hub → «⚡ التحكم السريع»: security events, appeals, pending-ban queue (one tap), scan + Turnstile toggles, invites shortcut.
// Live: re-polls every 8 s while the page is open and visible (no KV writes on reads).
import { play } from './asmr.js';
export function installQuickControl({ PAGES, VIEWS, api, post, esc, toast }) {
  PAGES.splice(0, 0, ['quick', '⚡', 'التحكم السريع']);
  const when = (t) => { try { return new Date(t * 1000).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' }); } catch { return ''; } };
  const OUT = { innocent: '✅ بريء — اتفك', guilty: '⛔ مذنب — اتشدد', clear: '— مفيش تقييد' };
  VIEWS.quick = async (v) => {
    let S, G, N, timer;
    const load = async () => { [S, G, N] = await Promise.all([api('/api/v2/admin/shield'), api('/api/v2/admin/gate3').catch(() => null), api('/api/v2/admin/notes').catch(() => null)]); };
    const draw = () => {
      const pend = S.bans.filter((b) => b.status === 'pending');
      v.innerHTML = `
      <div class="card"><h3 class="cn-h2">⚡ التحكم السريع</h3>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="qscan" ${S.scan ? 'checked' : ''}/> 🛡️ كشف الاختراق على السيرفر (فحص المسارات والحقن والسكانرز)</label>
        ${G ? `<label style="display:flex;gap:8px;align-items:center;margin-top:8px">🔐 Turnstile: <select id="qts">${['auto', 'off', 'monitor', 'enforce'].map((m) => `<option ${G.cfg.tsMode === m ? 'selected' : ''} value="${m}">${{ auto: 'حسب السيرفر', off: 'مقفول', monitor: 'مراقبة', enforce: 'إجباري' }[m]}</option>`).join('')}</select></label>` : ''}
        <p style="margin-top:10px"><a href="#named">💌 الدعوات بالاسم</a> · <a href="#gate3">🚪 الدخول والدعوات</a></p>
      </div>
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
    }, 8000);
  };
}
