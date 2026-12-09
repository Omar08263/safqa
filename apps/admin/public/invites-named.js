// Safqa Hub → «💌 دعوة بالاسم»: type a name only → unique code + luxury envelope link.
// Each invite: «مؤقت» (default, owner-set hours) or «دائم» — switchable any time, enforced at the edge.
import { play } from './asmr.js';

export function installNamedInvites({ PAGES, VIEWS, api, post, esc, toast }) {
  const at = PAGES.findIndex((p) => p[0] === 'gate3');
  PAGES.splice(at < 0 ? PAGES.length : at + 1, 0, ['named', '💌', 'دعوة بالاسم']);
  const HRS = { 1: 'ساعة', 6: '6 ساعات', 24: 'يوم', 72: '3 أيام', 168: 'أسبوع', 720: 'شهر' };
  const ST = { pending: '⏳ لسه ما فتحش', active: '🟢 دخل', expired: '⌛ انتهت', revoked: '⛔ ملغية' };
  const KEY = 'safqa.hub.namedDefault';
  const def = () => { try { return { mode: 'temp', hours: 24, style: 'classic', ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { mode: 'temp', hours: 24, style: 'classic' }; } };
  const when = (t) => { try { return new Date(t).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' }); } catch { return ''; } };
  const hourSel = (id, cur, attrs = '') => `<select ${attrs} id="${id}">${Object.entries(HRS).map(([h, a]) => `<option value="${h}" ${Number(h) === Number(cur) ? 'selected' : ''}>${a}</option>`).join('')}</select>`;
  const modeBtn = (mode, attrs) => `<button type="button" class="btn ${mode === 'perm' ? 'warn' : ''}" ${attrs} title="اضغط للتبديل">${mode === 'perm' ? '♾️ دائم' : '⏱️ مؤقت'}</button>`;

  const styleBtn = (st, attrs) => `<button type="button" class="btn" ${attrs} title="اضغط للتبديل">${st === 'silent' ? '🌌 3D بدون كلام' : '✉️ كلاسيك'}</button>`;
  VIEWS.named = async (v) => {
    let L = { invites: [] }; let last = null;
    const load = async () => { L = await api('/api/v2/admin/invites/named'); };
    const draw = () => {
      const d = def();
      v.innerHTML = `<div class="card"><h3 class="cn-h2">💌 دعوة فاخرة بالاسم</h3>
        <p class="muted">اكتب اسم الشخص بس — هيتعمل له كود فريد ورابط بيفتح ظرف ثلاثي الأبعاد باسمه. الافتراضي <b>مؤقت</b>.</p>
        <div class="row" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <input id="nname" maxlength="40" placeholder="اسم الشخص" style="flex:1;min-width:160px" />
          ${styleBtn(d.style, 'id="ndefstyle"')}
          ${modeBtn(d.mode, 'id="ndefmode"')}
          ${hourSel('ndefh', d.hours, d.mode === 'perm' ? 'disabled' : '')}
          <button type="button" class="btn gold" id="nmk">✨ اعمل الدعوة</button>
        </div>
        ${last ? `<div class="card" style="margin-top:10px"><b>${esc(last.name)}</b> — <code>${esc(last.code)}</code><br><a href="${esc(last.link)}" target="_blank" rel="noopener">${esc(last.link)}</a> <button class="btn" id="ncp">📋 انسخ الرابط</button></div>` : ''}
      </div>
      <div class="card"><h3 class="cn-h2">الدعوات (${L.invites.length})</h3>
        ${L.invites.length ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>الاسم</th><th>الكود</th><th>الحالة</th><th>الشكل</th><th>النوع</th><th>المدة</th><th>ينتهي</th><th></th></tr></thead><tbody>
        ${L.invites.map((i) => `<tr><td>${esc(i.name)}</td><td><code>${esc(i.prefix)}</code></td><td>${ST[i.status] || i.status}</td>
          <td>${styleBtn(i.style, `data-sty="${esc(i.id)}" data-st="${esc(i.style)}"`)}</td>
          <td>${i.status === 'revoked' ? '—' : modeBtn(i.mode, `data-tog="${esc(i.id)}" data-mode="${esc(i.mode)}" data-h="${i.hours}"`)}</td>
          <td>${i.mode === 'perm' || i.status === 'revoked' ? '—' : hourSel(`h-${esc(i.id)}`, i.hours, `data-hr="${esc(i.id)}"`)}</td>
          <td>${i.mode === 'perm' ? '♾️' : when(i.expiresAt)}</td>
          <td>${i.link ? `<button class="btn" data-cp="${esc(i.link)}">📋</button>` : ''} ${i.status !== 'revoked' ? `<button class="btn warn" data-rev="${esc(i.id)}">إلغاء</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted">لسه مفيش دعوات بالاسم.</p>'}</div>`;
      const setMode = async (id, mode, hours) => {
        try { await post('/api/v2/admin/invites/mode', { id, mode, hours }); play('ok'); toast(mode === 'perm' ? '♾️ بقت دائمة' : '⏱️ بقت مؤقتة — المدة بتبدأ من دلوقتي'); await load(); draw(); }
        catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      };
      v.querySelector('#ndefmode').addEventListener('click', () => { const x = def(); x.mode = x.mode === 'perm' ? 'temp' : 'perm'; localStorage.setItem(KEY, JSON.stringify(x)); draw(); });
      v.querySelector('#ndefstyle').addEventListener('click', () => { const x = def(); x.style = x.style === 'silent' ? 'classic' : 'silent'; localStorage.setItem(KEY, JSON.stringify(x)); draw(); });
      v.querySelectorAll('[data-sty]').forEach((b) => b.addEventListener('click', async () => {
        try { await post('/api/v2/admin/invites/style', { id: b.dataset.sty, style: b.dataset.st === 'silent' ? 'classic' : 'silent' }); play('ok'); toast('✅ الشكل اتغيّر'); await load(); draw(); } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      }));
      v.querySelector('#ndefh').addEventListener('change', (e) => { const x = def(); x.hours = Number(e.target.value); localStorage.setItem(KEY, JSON.stringify(x)); });
      v.querySelector('#nmk').addEventListener('click', async () => {
        const name = v.querySelector('#nname').value.trim();
        if (name.length < 2) { toast('✍️ اكتب الاسم'); return; }
        try { const x = def(); last = await post('/api/v2/admin/invites/named', { name, mode: x.mode, hours: x.hours, style: x.style }); play('ok'); toast('💌 الدعوة جاهزة'); await load(); draw(); }
        catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });
      v.querySelector('#ncp')?.addEventListener('click', () => navigator.clipboard.writeText(last.link).then(() => toast('📋 اتنسخ')));
      v.querySelectorAll('[data-cp]').forEach((b) => b.addEventListener('click', () => navigator.clipboard.writeText(b.dataset.cp).then(() => toast('📋 اتنسخ'))));
      v.querySelectorAll('[data-tog]').forEach((b) => b.addEventListener('click', () => {
        const to = b.dataset.mode === 'perm' ? 'temp' : 'perm';
        if (to === 'perm' && !confirm('الدعوة دي هتبقى دائمة (مش هتنتهي لوحدها). متأكد؟')) return;
        setMode(b.dataset.tog, to, Number(b.dataset.h) || 24);
      }));
      v.querySelectorAll('[data-hr]').forEach((s) => s.addEventListener('change', () => setMode(s.dataset.hr, 'temp', Number(s.value))));
      v.querySelectorAll('[data-rev]').forEach((b) => b.addEventListener('click', async () => {
        if (!confirm('تلغي الدعوة؟ صاحبها هيخرج في أول مراجعة.')) return;
        try { await post('/api/v2/admin/invites/revoke', { id: b.dataset.rev }); toast('✅ اتلغت'); await load(); draw(); } catch (e) { toast(`⚠️ ${e.message}`); }
      }));
    };
    v.innerHTML = '<div class="card">…</div>';
    try { await load(); } catch (e) { toast(`⚠️ ${e.message}`); }
    draw();
  };
}
