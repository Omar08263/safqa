// Safqa Hub → «🔐 البوابة»: kill switch for the invite gate (KV gate_enabled, default ON) + owner invite codes.
import { play } from './asmr.js';

export function installGate({ PAGES, VIEWS, api, post, esc, toast }) {
  const at = PAGES.findIndex((p) => p[0] === 'connections');
  PAGES.splice(at < 0 ? PAGES.length : at + 1, 0, ['gate', '🔐', 'البوابة']);
  VIEWS.gate = async (v) => {
    let S = await api('/api/v2/admin/gate');
    let codes = [];
    const draw = () => {
      v.innerHTML = `
        <div class="card">
          <div class="row" style="gap:12px;align-items:center">
            <div class="col" style="gap:2px;flex:1;min-width:220px"><b>🔐 بوابة الدعوة ${S.enabled ? '<span class="pill ok">شغّالة</span>' : '<span class="pill bad">مقفولة (الموقع مفتوح للكل)</span>'}</b><span class="small muted">لما تتقفل، الموقع يفتح لأي حد فورًا. الحسابات المسجّلة والـ Hub مستثنيين دايمًا.</span></div>
            <button class="switch ${S.enabled ? 'on' : ''}" id="gt" aria-label="تشغيل البوابة"></button>
          </div>
        </div>
        <div class="card"><b>🎟️ كود دعوة منك</b>
          <p class="small muted">كود واحد الاستخدام، صالح 30 يوم. بيظهر هنا مرة واحدة بس، انسخه.</p>
          <div class="row"><button class="btn p" id="mk">➕ اعمل كود</button><button class="btn" id="mk5">5 أكواد</button></div>
          <pre id="out" dir="ltr" style="margin-top:10px;user-select:all;white-space:pre-wrap">${esc(codes.join('\n'))}</pre>
        </div>
        <p class="small muted">الحد اليومي ${S.cap} رسايل لكل شبكة، والحارس لازم يقتنع ${S.wins} مرات قبل ما يطلّع كود.</p>`;
      v.querySelector('#gt').onclick = async () => {
        try { S = await post('/api/v2/admin/gate', { enabled: !S.enabled }); play(S.enabled ? 'ok' : 'no'); toast(S.enabled ? '🔐 البوابة اتشغّلت' : '🔓 البوابة اتقفلت والموقع مفتوح'); S = await api('/api/v2/admin/gate'); draw(); } catch (e) { toast(`⚠️ ${e.message}`); }
      };
      const mk = (n) => async () => { try { const r = await post('/api/v2/admin/gate/codes', { count: n }); codes = r.codes; play('ok'); draw(); } catch (e) { toast(`⚠️ ${e.message}`); } };
      v.querySelector('#mk').onclick = mk(1); v.querySelector('#mk5').onclick = mk(5);
    };
    draw();
  };
}
