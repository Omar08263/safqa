// Safqa Hub → «💠 التوثيق والرفع»: held uploads (AI pipeline log + media), appeals, strikes, badge grants/revokes,
// and agent-proposed permanent bans (owner approval only, typed confirmation). Everything goes through 2FA admin routes.
const API = 'https://safqa-api.safqaeg.workers.dev';
const SEAL = { user: ['#38bdf8', '#1d4ed8', 'عضو موثّق'], store: ['#fcd34d', '#b45309', 'متجر موثّق'], official: ['#cbd5e1', '#475569', 'فريق صفقة'] };
export const seal = (t, s = 18) => { const k = SEAL[t] ? t : 'user'; const [a, b, l] = SEAL[k]; return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" role="img" aria-label="${l}" style="vertical-align:-.2em"><path d="M10.2 1.5h11.6l8.7 8.7v11.6l-8.7 8.7H10.2l-8.7-8.7V10.2z" fill="${b}" stroke="${a}" stroke-opacity=".85" stroke-width="1.5"/><path d="M9.3 15.2V10.6c0-.7.6-1.3 1.3-1.3h4.6c.35 0 .68.14.93.39l6.9 6.9c.5.5.5 1.33 0 1.84l-4.6 4.6c-.5.5-1.33.5-1.84 0l-6.9-6.9a1.3 1.3 0 0 1-.39-.93z" fill="#fff"/><circle cx="12.9" cy="12.9" r="1.45" fill="${b}"/></svg>`; };

export function installTrust({ PAGES, VIEWS, api, post, esc, ago, toast }) {
  const at = PAGES.findIndex((p) => p[0] === 'moderation');
  PAGES.splice(at < 0 ? PAGES.length : at + 1, 0, ['trust', '💠', 'التوثيق والرفع']);
  const ST = { pass: '✅', warn: '⏳', fail: '⛔', skip: '◌' };
  const num = (n) => `<bdi class="num">${Number(n ?? 0).toLocaleString('en-US')}</bdi>`;
  const steps = (s) => `<ol class="tr-steps">${(s || []).map((x) => `<li class="tr-${esc(x.status)}"><b>${ST[x.status] || ''} ${esc(x.name)}</b>${(x.detail || []).slice(0, 5).map((d) => `<div class="small muted">${esc(d)}</div>`).join('')}</li>`).join('')}</ol>`;
  async function blobUrl(id) {
    try {
      let pass = null, tok = null;
      try { pass = localStorage.getItem('adm.2fa'); tok = localStorage.getItem('adm.access'); } catch {}
      const r = await fetch(`${API}/api/v2/admin/trust/media/${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${tok}`, ...(pass ? { 'x-safqa-2fa': pass } : {}) }, signal: AbortSignal.timeout?.(12_000) });
      return r.ok ? URL.createObjectURL(await r.blob()) : null;
    } catch { return null; }
  }
  const uploadCard = (u, appeal) => `<div class="card tr-up" data-up="${esc(u.id)}">
    <div class="row"><b>${esc(u.title || '(من غير عنوان)')}</b>${u.priority ? ' <span class="pill info">موثّق · أولوية</span>' : ''}<span class="pill mut">${esc(u.kind)}</span><span class="sp"></span><span class="small muted">${esc(u.user_name || u.user_id)} · ${ago(u.created_at)}</span></div>
    ${u.price ? `<div class="small">💰 ${num(u.price)}\u00a0ج.م${u.store ? ` · 🏬 ${esc(u.store)}` : ''}</div>` : ''}
    ${u.url ? `<div class="small mono">${esc(u.url)}</div>` : ''}
    ${u.text ? `<p class="small" style="white-space:pre-wrap">${esc(u.text)}</p>` : ''}
    <div class="tr-media">${(u.media || []).filter((m) => m.id).map((m) => `<span class="tr-thumb" data-mid="${esc(m.id)}" data-type="${esc(m.type)}">${m.poster ? 'غلاف' : m.type.startsWith('video') ? '🎬' : '🖼️'}</span>`).join('')}${(u.media || []).some((m) => m.stored === false) ? '<span class="small muted">الملفات المرفوضة متخزنتش (خصوصية)</span>' : ''}</div>
    <details><summary class="small">سجل الفحص بالذكاء الاصطناعي</summary>${steps(u.steps)}</details>
    <p class="small"><b>${appeal ? 'سبب الرفض' : 'سبب التعليق'}:</b> ${esc(u.reason || '')}</p>
    ${appeal ? `<p class="small"><b>التظلم:</b> ${esc(u.appeal_text || '')}</p>` : ''}
    <div class="row"><button type="button" class="btn p s" data-act="approve">${appeal ? 'قبول التظلم' : '✅ نشر'}</button><button type="button" class="btn d s" data-act="reject">${appeal ? 'رفض التظلم' : '⛔ رفض'}</button></div>
  </div>`;

  VIEWS.trust = async (v) => {
    const r = await api('/api/v2/admin/trust');
    const c = r.counts || {};
    v.innerHTML = `<div class="trv"><div class="grid g4">
      <div class="card kpi"><span class="e">⏳</span><div class="v">${num(c.held)}</div><div class="l">مستني مراجعة</div></div>
      <div class="card kpi"><span class="e">💠</span><div class="v">${num(c.verified)}</div><div class="l">موثّقين</div></div>
      <div class="card kpi"><span class="e">📤</span><div class="v">${num(c.uploads24)}</div><div class="l">رفع آخر 24 ساعة</div></div>
      <div class="card kpi"><span class="e">⛔</span><div class="v">${num(c.rejected24)}</div><div class="l">اترفض آخر 24 ساعة</div></div>
    </div>
    ${r.banProposals.length ? `<div class="card"><b>⚖️ ${num(r.banProposals.length)} اقتراح حظر نهائي بسبب مخالفات رفع</b><p class="small muted">الوكلاء مبيحظروش لوحدهم. القرار منك في صفحة الإشراف (نفس طابور اقتراحات وكلاء المجتمع).</p>${r.banProposals.map((b) => `<div class="small">• ${esc(b.user_name || b.user_id)} — ${esc(b.reason)}</div>`).join('')}<p><a class="btn s" href="#/chats">افتح «💬 الدردشات والإشراف» ← «⚖️ مستني موافقتك»</a></p></div>` : ''}
    <h3>⏳ مستني مراجعة (${num(r.held.length)})</h3>${r.held.length ? r.held.map((u) => uploadCard(u, false)).join('') : '<div class="card empty">مفيش حاجة مستنية 🎉</div>'}
    ${r.uploadAppeals.length ? `<h3>📨 تظلمات على رفع مرفوض</h3>${r.uploadAppeals.map((u) => uploadCard(u, true)).join('')}` : ''}
    ${r.strikeAppeals.length ? `<h3>📨 تظلمات على إنذارات</h3><div class="card tw"><table><thead><tr><th>العضو</th><th>الإنذار</th><th>السبب</th><th>التظلم</th><th></th></tr></thead><tbody>${r.strikeAppeals.map((s) => `<tr data-strike="${esc(s.id)}"><td>${esc(s.user_name || s.user_id)}</td><td>${num(s.level)} · ${esc(s.action)}</td><td class="small">${esc(s.reason)}</td><td class="small">${esc(s.appeal_text)}</td><td><button type="button" class="btn p s" data-st="1">قبول</button> <button type="button" class="btn s" data-st="0">رفض</button></td></tr>`).join('')}</tbody></table></div>` : ''}
    ${r.badgeAppeals.length ? `<h3>📨 تظلمات على سحب الشارة</h3><div class="card tw"><table><tbody>${r.badgeAppeals.map((b) => `<tr data-user="${esc(b.user_id)}"><td>${seal(b.tier)} ${esc(b.user_name || b.user_id)}</td><td class="small">${esc(b.revoke_reason)}</td><td class="small">${esc(b.appeal_text)}</td><td><button type="button" class="btn p s" data-badge="appeal-accept">رجّع الشارة</button> <button type="button" class="btn s" data-badge="appeal-reject">رفض</button></td></tr>`).join('')}</tbody></table></div>` : ''}
    <h3>💠 الشارات</h3>
    <div class="card"><div class="row"><input id="trUid" placeholder="ID العضو (u_…)" class="mono" style="flex:1;min-width:160px"><select id="trTier"><option value="user">🔵 عضو موثّق</option><option value="store">🟡 متجر موثّق</option><option value="official">⚪ فريق صفقة</option></select><button type="button" class="btn p s" id="trGrant">منح</button></div><p class="small muted">الأزرق بيتمنح تلقائيًا لما الشروط تكمل (بيتحسب عند الأحداث، مش بمسح دوري). الدهبي بإثبات الدومين. الرمادي منك بس.</p></div>
    <div class="card tw"><table><thead><tr><th>العضو</th><th>الحالة</th><th>المصدر</th><th>النقاط</th><th>الدومين</th><th></th></tr></thead><tbody>${r.verified.map((b) => `<tr data-user="${esc(b.user_id)}"><td>${seal(b.tier)} ${esc(b.user_name || b.user_id)}</td><td>${b.status === 'active' ? '<span class="pill ok">فعّالة</span>' : `<span class="pill bad" title="${esc(b.revoke_reason || '')}">مسحوبة</span>`}</td><td class="small">${esc(b.source)}</td><td>${num(b.score)}</td><td class="mono small">${esc(b.domain || '')}</td><td>${b.status === 'active' ? '<button type="button" class="btn s" data-badge="revoke">سحب</button>' : `<button type="button" class="btn s" data-badge="grant" data-tier="${esc(b.tier)}">رجّع</button>`}</td></tr>`).join('') || '<tr><td class="empty" colspan="6">لسه مفيش موثّقين</td></tr>'}</tbody></table></div>
    <h3>🧾 آخر القرارات</h3><div class="card tw"><table><tbody>${r.recent.map((u) => `<tr><td class="small">${ago(u.created_at)}</td><td>${esc(u.user_name || '')}</td><td>${esc(u.title || '')}</td><td>${u.status === 'published' ? '<span class="pill ok">اتنشر</span>' : u.status === 'held' ? '<span class="pill warn">معلّق</span>' : '<span class="pill bad">اترفض</span>'}</td><td class="small muted">${esc((u.reason || '').slice(0, 120))}</td><td class="small">${esc(u.decided_by || '')}</td></tr>`).join('') || '<tr><td class="empty">لسه مفيش</td></tr>'}</tbody></table></div></div>`;

    v.querySelectorAll('.tr-thumb').forEach(async (el) => {
      const u = await blobUrl(el.dataset.mid);
      if (!u || !/^(blob:|https?:)/.test(String(u))) return;
      const isVid = String(el.dataset.type || '').startsWith('video');
      const m = document.createElement(isVid ? 'video' : 'img');
      m.src = u;
      if (isVid) { m.controls = true; m.muted = true; m.playsInline = true; }
      else { m.alt = ''; }
      el.replaceChildren(m);
    });
    const refresh = () => VIEWS.trust(v);
    const busy = (b, fn) => async () => { b.disabled = true; try { await fn(); refresh(); } catch (e) { toast(`⚠️ ${e.message}`); b.disabled = false; } };
    v.querySelectorAll('[data-up] [data-act]').forEach((b) => { b.onclick = busy(b, async () => { const id = b.closest('[data-up]').dataset.up; const approve = b.dataset.act === 'approve'; const note = approve ? '' : prompt('سبب الرفض (هيظهر للعضو):') || ''; const r = await post(`/api/v2/admin/trust/uploads/${id}`, { approve, note }); toast(r.reupload ? 'التظلم اتقبل — العضو هيرفعه تاني' : approve ? 'اتنشر ✅' : 'اترفض'); }); });
    v.querySelectorAll('[data-strike] [data-st]').forEach((b) => { b.onclick = busy(b, async () => { await post(`/api/v2/admin/trust/strikes/${b.closest('[data-strike]').dataset.strike}`, { accept: b.dataset.st === '1', note: '' }); toast('تم'); }); });
    v.querySelectorAll('[data-user] [data-badge]').forEach((b) => { b.onclick = busy(b, async () => { const action = b.dataset.badge; const reason = action === 'revoke' ? prompt('سبب السحب:') : ''; if (action === 'revoke' && !reason) throw new Error('لازم سبب'); await post(`/api/v2/admin/trust/badges/${b.closest('[data-user]').dataset.user}`, { action, tier: b.dataset.tier, reason }); toast('تم'); }); });
    const g = v.querySelector('#trGrant');
    if (g) g.onclick = busy(g, async () => { const id = v.querySelector('#trUid').value.trim(); if (!id) throw new Error('اكتب ID العضو'); await post(`/api/v2/admin/trust/badges/${encodeURIComponent(id)}`, { action: 'grant', tier: v.querySelector('#trTier').value }); toast('اتمنحت ✅'); });
  };
  if (!document.querySelector('link[data-trust-css]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/trust.css'; l.dataset.trustCss = '1'; document.head.appendChild(l); }
}
