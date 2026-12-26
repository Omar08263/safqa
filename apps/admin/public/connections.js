// Safqa Hub → «🔌 الربط والمفاتيح»: API keys (alone or with a real URL), per-connection controls,
// kill switch, usage counters and the «تحكم شامل» quick panel (flags + systems in one place).
// Listings only ever show "••••last4"; the owner can reveal a key on demand («إظهار المفتاح» →
// POST /api/v2/hub/connections/:id/reveal, no-store, audited) — it auto-hides after 15 s.
import { play } from './asmr.js';

export function installConnections({ PAGES, VIEWS, api, post, esc, ago, toast }) {
  const at = PAGES.findIndex((p) => p[0] === 'systems');
  PAGES.splice(at < 0 ? PAGES.length : at + 1, 0, ['connections', '🔌', 'الربط والمفاتيح']);
  if (!document.querySelector('link[data-conn-css]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/connections.css?v=1'; l.dataset.connCss = '1'; document.head.append(l); }

  const num = (n) => `<bdi class="num">${Number(n ?? 0).toLocaleString('en-US')}</bdi>`;
  const AUTH = { bearer: 'Bearer (Authorization)', header: 'هيدر مخصص', query: 'بارامتر في الرابط', path: 'جزء من المسار (تيليجرام)', none: 'من غير مصادقة' };
  const ms = (x) => (x == null ? '—' : `${num(x)} مللي ثانية`);
  const when = (t) => (t ? ago(new Date(t).toISOString()) : 'لسه ما اتستخدمش');
  let S = null; // last server view
  const put = (path, body, method = 'PUT') => api(path, { method, body: JSON.stringify(body ?? {}) });
  const run = async (fn) => { try { return await fn(); } catch (e) { play('no'); toast(`⚠️ ${e.message}`); return null; } };

  const chips = (name, items, sel) => `<div class="cn-chips" data-chips="${name}">${items.map((i) => `<label class="cn-chip"><input type="checkbox" value="${esc(i.id)}" ${sel.includes(i.id) ? 'checked' : ''}><span>${esc(i.ar)}</span></label>`).join('')}</div>`;

  function status(c) {
    const u = c.usage || {};
    if (!c.hasKey && c.provider !== 'ntfy' && c.provider !== 'rest' && c.provider !== 'feed' && c.provider !== 'webhook') return '<span class="pill bad">مفيش مفتاح</span>';
    if (S.kill) return '<span class="pill bad">متوقف بالإيقاف الشامل</span>';
    if (!c.enabled) return '<span class="pill mut">متوقف</span>';
    if (c.dailyCap && u.calls >= c.dailyCap) return '<span class="pill warn">وصل الحد اليومي</span>';
    if (u.calls && u.errors / u.calls > 0.5) return '<span class="pill warn">أخطاء كتير</span>';
    return '<span class="pill ok">شغّال</span>';
  }

  function card(c) {
    const p = S.providers.find((x) => x.id === c.provider) || {};
    const u = c.usage || {};
    const host = (() => { try { return new URL(c.baseUrl).host; } catch { return c.baseUrl; } })();
    const use = c.uses.map((x) => S.uses.find((y) => y.id === x)?.ar || x).join(' · ') || 'الكل';
    const pur = c.purposes.map((x) => S.purposes.find((y) => y.id === x)?.ar || x).join(' · ');
    return `<div class="card cn" data-id="${esc(c.id)}">
      <div class="cn-head">
        <span class="cn-ico" aria-hidden="true">${p.emoji || '🔌'}</span>
        <div class="cn-title"><b>${esc(c.name)}</b><span class="small muted">${esc(p.nameAr || c.provider)} · <bdi class="mono">${esc(host)}</bdi></span></div>
        ${status(c)}
        <button type="button" role="switch" aria-checked="${(c.enabled) ? 'true' : 'false'}" class="switch ${c.enabled ? 'on' : ''}" data-en aria-label="تشغيل/إيقاف ${esc(c.name)}"></button>
      </div>
      <div class="cn-meta small">
        <span class="pill mut">🔑 <bdi class="mono">${c.hasKey ? esc(c.keyMask) : 'من غير مفتاح'}</bdi></span>
        <span class="pill mut">${c.mode === 'key' ? 'مفتاح فقط' : 'مفتاح + رابط'}</span>
        ${c.model ? `<span class="pill mut">🧠 <bdi class="mono">${esc(c.model)}</bdi></span>` : ''}
        <span class="pill mut">أولوية ${num(c.priority)}</span>
      </div>
      ${c.hasKey ? `<div class="cn-reveal"><button type="button" class="btn s" data-reveal>👁️ إظهار المفتاح</button><bdi class="mono cn-secret" data-secret hidden></bdi><button type="button" class="btn s" data-copy hidden>📋 نسخ</button><button type="button" class="btn s" data-hide hidden>🙈 إخفاء</button></div>` : ''}
      <div class="cn-meta small muted"><span>📍 ${esc(use)}</span><span>🎯 ${esc(pur)}</span></div>
      <div class="cn-usage">
        <div><span class="muted small">النهارده</span><b>${num(u.calls)}${c.dailyCap ? ` <span class="muted small">من ${num(c.dailyCap)}</span>` : ''}</b></div>
        <div><span class="muted small">أخطاء</span><b>${num(u.errors)}</b></div>
        <div><span class="muted small">حد الدقيقة</span><b>${c.rpm ? num(c.rpm) : 'بلا حد'}</b></div>
        <div><span class="muted small">المهلة</span><b>${ms(c.timeoutMs)}</b></div>
        <div><span class="muted small">آخر استخدام</span><b class="cn-when">${when(u.lastAt)}</b></div>
        <div><span class="muted small">آخر رد</span><b>${u.lastStatus ? `${num(u.lastStatus)} · ${ms(u.lastMs)}` : '—'}</b></div>
      </div>
      ${u.lastErr ? `<p class="small cn-err">آخر خطأ: ${esc(u.lastErr)}</p>` : ''}
      <div class="row cn-actions"><button type="button" class="btn s p" data-test>⚡ جرّب الاتصال</button><button type="button" class="btn s" data-edit>✏️ تعديل</button><button type="button" class="btn s" data-del>🗑️ حذف</button><span class="small cn-result" data-res aria-live="polite"></span></div>
      <div class="cn-form-slot"></div>
    </div>`;
  }

  // ---------------------------------------------------------------- add / edit form
  function form(c) {
    const edit = Boolean(c);
    const pid = c?.provider || 'groq';
    const p = S.providers.find((x) => x.id === pid);
    const hdr = (c?.headerNames || []).map((n) => `<div class="cn-hrow"><input class="input mono" data-hn value="${esc(n)}" placeholder="X-Header"><input class="input mono" data-hv value="••••" placeholder="القيمة"><button type="button" class="btn s" data-hdel aria-label="شيل">✕</button></div>`).join('');
    return `<form class="cn-form" autocomplete="off" novalidate>
      ${edit ? '' : `<label class="cn-l">النوع</label><div class="cn-prov">${S.providers.map((x) => `<button type="button" class="cn-pbtn ${x.id === pid ? 'on' : ''}" data-prov="${esc(x.id)}"><span>${x.emoji}</span>${esc(x.nameAr)}</button>`).join('')}</div>`}
      <p class="small muted" data-hint>${esc(p.hint)}</p>
      <div class="cn-seg" role="radiogroup" aria-label="طريقة الربط">
        <label><input type="radio" name="mode" value="key" ${(c?.mode ?? (p.keyOnly ? 'key' : 'key_url')) === 'key' ? 'checked' : ''}><span>🔑 مفتاح API فقط</span></label>
        <label><input type="radio" name="mode" value="key_url" ${(c?.mode ?? (p.keyOnly ? 'key' : 'key_url')) === 'key_url' ? 'checked' : ''}><span>🔗 مفتاح + رابط حقيقي</span></label>
      </div>
      <div class="cn-grid">
        <div><label class="cn-l">الاسم</label><input class="input" name="name" maxlength="60" value="${esc(c?.name || '')}" placeholder="مثلًا: Groq الأساسي"></div>
        <div><label class="cn-l">المفتاح (API key)</label><input class="input mono" name="apiKey" type="password" autocomplete="new-password" spellcheck="false" placeholder="${c?.hasKey ? `سيبه فاضي عشان يفضل ${esc(c.keyMask)}` : 'الصق المفتاح هنا'}"><span class="small muted">بيتشفّر على السيرفر — وتقدر تظهره لنفسك من زر «إظهار المفتاح» في الكارت.</span></div>
        <div data-f="url"><label class="cn-l">الرابط الحقيقي (https)</label><input class="input mono" name="baseUrl" inputmode="url" spellcheck="false" value="${esc(c?.mode === 'key_url' ? c.baseUrl : '')}" placeholder="${esc(p.base || 'https://api.example.com/v1')}"><span class="small muted">https بس، من غير IP أو عناوين داخلية.</span></div>
        <div data-f="model"><label class="cn-l">اسم الموديل</label><input class="input mono" name="model" value="${esc(c?.model ?? p.model ?? '')}" placeholder="${esc(p.model || 'model-name')}"></div>
        <div data-f="target"><label class="cn-l" data-tl>${esc(p.targetLabel || 'المستلم / الهدف')}</label><input class="input mono" name="target" value="${esc(c?.target || '')}"></div>
        <div data-f="from"><label class="cn-l">${esc(p.fromLabel || 'المُرسل')}</label><input class="input mono" name="from" value="${esc(c?.from || '')}"></div>
        <div><label class="cn-l">طريقة المصادقة</label><select class="input" name="authStyle">${Object.entries(AUTH).filter(([k]) => k !== 'path' || pid === 'telegram').map(([k, v]) => `<option value="${k}" ${(c?.authStyle || p.auth) === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div data-f="authName"><label class="cn-l">اسم الهيدر / البارامتر</label><input class="input mono" name="authName" value="${esc(c?.authName || p.authName || '')}" placeholder="x-api-key"></div>
      </div>
      <label class="cn-l">هيدرز مخصصة (اختياري — القيم بتتشفّر)</label>
      <div class="cn-headers">${hdr}</div><button type="button" class="btn s" data-hadd>➕ هيدر</button>
      <label class="cn-l">بيتستخدم فين</label>${chips('uses', S.uses, c?.uses || ['site', 'app', 'agents', 'brain'])}
      <label class="cn-l">الغرض</label>${chips('purposes', S.purposes.filter((x) => p.purposes.includes(x.id)), c?.purposes || [p.purposes[0]])}
      <div class="cn-grid cn-nums">
        <div><label class="cn-l">الأولوية (1 = الأول)</label><input class="input" name="priority" type="number" min="1" max="99" inputmode="numeric" value="${c?.priority ?? 50}"></div>
        <div><label class="cn-l">حد يومي (0 = بلا حد)</label><input class="input" name="dailyCap" type="number" min="0" inputmode="numeric" value="${c?.dailyCap ?? 200}"></div>
        <div><label class="cn-l">حد في الدقيقة (0 = بلا حد)</label><input class="input" name="rpm" type="number" min="0" max="600" inputmode="numeric" value="${c?.rpm ?? 20}"></div>
        <div><label class="cn-l">المهلة (مللي ثانية)</label><input class="input" name="timeoutMs" type="number" min="1000" max="60000" step="500" inputmode="numeric" value="${c?.timeoutMs ?? 15000}"></div>
      </div>
      <label class="cn-l">المسارات المسموحة (سطر لكل مسار — فاضي = الكل)</label>
      <textarea class="input mono" name="allowedPaths" rows="2" placeholder="/chat/completions">${esc((c?.allowedPaths || []).join('\n'))}</textarea>
      <label class="cn-l">ملاحظة</label><input class="input" name="note" maxlength="300" value="${esc(c?.note || '')}">
      <div class="row cn-save"><label class="cn-chip"><input type="checkbox" name="enabled" ${c?.enabled ? 'checked' : ''}><span>مفعّل</span></label><span class="sp"></span><button type="button" class="btn" data-cancel>إلغاء</button><button type="submit" class="btn p">${edit ? 'حفظ التعديلات' : 'حفظ الربط'}</button></div>
    </form>`;
  }

  function wireForm(root, c, done) {
    const f = root.querySelector('form');
    let pid = c?.provider || 'groq';
    const sync = () => {
      const p = S.providers.find((x) => x.id === pid);
      const mode = f.mode.value;
      f.querySelector('[data-hint]').textContent = p.hint;
      f.querySelector('[data-f=url]').hidden = mode === 'key' && p.keyOnly;
      f.querySelector('[data-f=model]').hidden = !p.ai;
      f.querySelector('[data-f=target]').hidden = !p.targetLabel;
      f.querySelector('[data-f=from]').hidden = !p.fromLabel;
      f.querySelector('[data-f=authName]').hidden = !['header', 'query'].includes(f.authStyle.value);
      f.querySelector('[data-tl]').textContent = p.targetLabel || 'المستلم / الهدف';
      f.querySelector('input[value=key]').disabled = !p.keyOnly;
      if (!p.keyOnly && mode === 'key') f.querySelector('input[value=key_url]').checked = true;
    };
    f.querySelectorAll('[data-prov]').forEach((b) => (b.onclick = () => {
      pid = b.dataset.prov; const p = S.providers.find((x) => x.id === pid);
      f.querySelectorAll('[data-prov]').forEach((x) => x.classList.toggle('on', x === b));
      f.mode.value = p.keyOnly ? 'key' : 'key_url';
      f.model.value = p.model || ''; f.model.placeholder = p.model || 'model-name'; f.baseUrl.placeholder = p.base || 'https://api.example.com/v1';
      f.authStyle.innerHTML = Object.entries(AUTH).filter(([k]) => k !== 'path' || pid === 'telegram').map(([k, v]) => `<option value="${k}" ${p.auth === k ? 'selected' : ''}>${v}</option>`).join('');
      f.authName.value = p.authName || '';
      f.querySelector('[data-chips=purposes]').innerHTML = S.purposes.filter((x) => p.purposes.includes(x.id)).map((x, i) => `<label class="cn-chip"><input type="checkbox" value="${x.id}" ${i === 0 ? 'checked' : ''}><span>${esc(x.ar)}</span></label>`).join('');
      sync();
    }));
    f.querySelectorAll('input[name=mode],select[name=authStyle]').forEach((x) => x.addEventListener('change', sync));
    f.querySelector('[data-hadd]').onclick = () => f.querySelector('.cn-headers').insertAdjacentHTML('beforeend', '<div class="cn-hrow"><input class="input mono" data-hn placeholder="X-Header"><input class="input mono" data-hv placeholder="القيمة"><button type="button" class="btn s" data-hdel aria-label="شيل">✕</button></div>');
    f.addEventListener('click', (e) => { if (e.target.closest('[data-hdel]')) e.target.closest('.cn-hrow').remove(); });
    f.querySelector('[data-cancel]').onclick = () => done(false);
    sync();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const checked = (n) => [...f.querySelectorAll(`[data-chips=${n}] input:checked`)].map((x) => x.value);
      const headers = {}; f.querySelectorAll('.cn-hrow').forEach((r) => { const n = r.querySelector('[data-hn]').value.trim(); if (n) headers[n] = r.querySelector('[data-hv]').value; });
      const p = S.providers.find((x) => x.id === pid);
      const body = { provider: pid, mode: f.mode.value, name: f.name.value, baseUrl: f.baseUrl.value, model: f.model.value, target: f.target.value, from: f.from.value, authStyle: f.authStyle.value, authName: f.authName.value,
        uses: checked('uses'), purposes: checked('purposes'), priority: +f.priority.value, dailyCap: +f.dailyCap.value, rpm: +f.rpm.value, timeoutMs: +f.timeoutMs.value,
        allowedPaths: f.allowedPaths.value.split('\n').map((x) => x.trim()).filter(Boolean), note: f.note.value, enabled: f.enabled.checked, headers };
      if (f.mode.value === 'key' && p.keyOnly) delete body.baseUrl;
      if (f.apiKey.value.trim()) body.apiKey = f.apiKey.value.trim();
      const btn = f.querySelector('[type=submit]'); btn.disabled = true;
      const r = await run(() => (c ? put(`/api/v2/hub/connections/${c.id}`, body) : post('/api/v2/hub/connections', body)));
      btn.disabled = false;
      if (r) { f.apiKey.value = ''; play('chime'); toast('✅ اتحفظ — بيتطبّق خلال 30 ثانية'); S = r; done(true); }
    };
  }

  // ---------------------------------------------------------------- «تحكم شامل»
  async function control(box) {
    box.innerHTML = '<div class="empty"><span class="spin"></span></div>';
    const [fl, sy] = await Promise.all([api('/api/v2/hub/flags').catch(() => ({ items: [] })), api('/api/v6/hub/systems').catch(() => ({ items: [] }))]);
    const plat = (f) => { let a = []; try { a = JSON.parse(f.platforms || '[]'); } catch {} return a.map((x) => (x === 'web' ? 'الموقع' : x === 'app' ? 'التطبيق' : x)).join(' + ') || 'الكل'; };
    box.innerHTML = `
      <p class="muted small">مفاتيح التشغيل الموجودة فعلًا للموقع والتطبيق في مكان واحد. أي تغيير بيوصل للكل خلال دقايق. التفاصيل الكاملة (نسبة المستخدمين وحارس الأخطاء) في صفحة «المزايا والتحكم عن بعد».</p>
      ${sy.items.length ? `<h4 class="cn-h">🧩 الأنظمة</h4><div class="cn-sw">${sy.items.map((s) => `<div class="cn-swi"><span>${s.emoji} ${esc(s.nameAr)}</span><button type="button" role="switch" aria-checked="${(s.state?.on) ? 'true' : 'false'}" class="switch ${s.state?.on ? 'on' : ''}" data-sys="${esc(s.id)}" aria-label="${esc(s.nameAr)}"></button></div>`).join('')}</div>` : ''}
      <h4 class="cn-h">🎛️ مزايا الموقع والتطبيق</h4>
      ${fl.items.length ? `<div class="cn-sw">${fl.items.map((f) => `<div class="cn-swi"><span class="col" style="gap:0"><b class="mono small" style="text-align:start">${esc(f.key)}</b><span class="small muted">${esc(f.description || '')} · ${esc(plat(f))}</span></span><button type="button" role="switch" aria-checked="${(f.enabled) ? 'true' : 'false'}" class="switch ${f.enabled ? 'on' : ''}" data-flag="${esc(f.key)}" aria-label="${esc(f.key)}"></button></div>`).join('')}</div>` : '<p class="muted small">مفيش مزايا متسجلة لسه.</p>'}`;
    box.querySelectorAll('[data-flag]').forEach((b) => (b.onclick = async () => { const on = !b.classList.contains('on'); b.classList.toggle('on', on); const r = await run(() => post(`/api/v2/hub/flags/${b.dataset.flag}`, { enabled: on })); if (!r) b.classList.toggle('on', !on); else toast('✅ اتحفظ'); }));
    box.querySelectorAll('[data-sys]').forEach((b) => (b.onclick = async () => { const on = !b.classList.contains('on'); b.classList.toggle('on', on); const r = await run(() => post(`/api/v6/hub/systems/${b.dataset.sys}`, { enabled: on })); if (!r) b.classList.toggle('on', !on); else toast('✅ اتحفظ'); }));
  }


  // ---------------------------------------------------------------- 🌍 طبقات الطوارئ للداتابيز (docs/db-failover.md)
  const NAMES = { turso: 'Turso', neon: 'Neon', supabase: 'Supabase', upstash: 'Upstash Redis' };
  const SECRETS = { turso: 'TURSO_URL + TURSO_TOKEN', neon: 'NEON_DATABASE_URL', supabase: 'SUPABASE_URL + SUPABASE_SERVICE_KEY', upstash: 'UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN' };
  async function dbTiers(box) {
    box.innerHTML = '<div class="empty"><span class="spin"></span></div>';
    const f = await api('/api/v6/failover');
    const row = (t) => {
      const h = t.health, br = t.breaker;
      const pill = !t.configured ? '<span class="pill mut">مش متوصّل — محتاج تسجيل</span>' : br?.open ? '<span class="pill bad">الدايرة مفتوحة</span>' : h?.ok ? '<span class="pill ok">شغّال</span>' : h ? '<span class="pill bad">فشل</span>' : '<span class="pill warn">مستني أول مزامنة</span>';
      return `<div class="cn-swi" style="align-items:flex-start"><span class="col" style="gap:2px;flex:1;min-width:0"><b>${esc(NAMES[t.id] || t.label)} ${t.order ? `<span class="pill mut">ترتيب ${num(t.order)}</span>` : ''}</b><span class="small muted">${esc(t.free)}</span>${t.configured ? `<span class="small muted">${h?.at ? `آخر فحص: ${ago(new Date(h.at).toISOString())} · ${num(h.ms)} مللي · ${num(h.blobs)} نسخة محفوظة` : ''}${h?.error ? ` · <span class="cn-err">${esc(h.error)}</span>` : ''}</span>` : `<span class="small muted">الأسرار المطلوبة (Worker secrets): <bdi class="mono">${esc(SECRETS[t.id] || '')}</bdi></span>`}</span>${pill}</div>`;
    };
    const sim = f.breaker?.sim;
    box.innerHTML = `
      <p class="muted small">لو قاعدة البيانات الأساسية (D1) وقفت أو خلصت حصتها، الموقع بيقرا أوتوماتيك من أول طبقة شغالة: ${esc((f.tiers || []).join(' ← '))}. الأسرار بتتحط كـ Worker secrets مش هنا (عشان تفضل شغالة حتى لو D1 وقعت).</p>
      <div class="row small"><span class="pill ${f.serving === 'd1' || f.serving === 'turso' ? 'ok' : 'warn'}">بيرد دلوقتي من: <bdi class="mono">${esc(f.serving)}</bdi></span>${f.turso?.products ? `<span class="pill mut">Turso: ${num(f.turso.products)} منتج</span>` : ''}${f.replica?.products ? `<span class="pill mut">النسخة الاحتياطية: ${num(f.replica.products)} منتج</span>` : ''}${(f.mirrors || []).map((m) => `<span class="pill mut">🪞 ${esc(m)}</span>`).join('')}</div>
      <div class="cn-sw">${(f.ext || []).map(row).join('')}</div>
      <div class="row cn-actions"><button type="button" class="btn s p" data-sim>${sim ? '⏹️ وقّف التجربة' : '🧪 جرّب سقوط D1 (10 دقايق)'}</button><button type="button" class="btn s" data-sync>🔄 زامن الطبقات الخارجية دلوقتي</button><span class="small cn-result" data-fres aria-live="polite"></span></div>`;
    const res = box.querySelector('[data-fres]');
    box.querySelector('[data-sim]').onclick = async () => { if (!sim && !confirm('هتحاكي سقوط D1 لمدة 10 دقايق؟ الموقع هيقرا من الطبقات الاحتياطية.')) return; const r = await run(() => post('/api/v2/owner/failover/simulate', { minutes: sim ? 0 : 10 })); if (r) { play('ok'); toast(sim ? '✅ التجربة اتقفلت' : '🧪 التجربة شغالة 10 دقايق'); dbTiers(box).catch(() => {}); } };
    box.querySelector('[data-sync]').onclick = async (e) => { const b = e.currentTarget; b.disabled = true; res.className = 'small cn-result'; res.innerHTML = '<span class="spin"></span>'; const r = await run(() => post('/api/v2/owner/failover/sync', { ext: true })); b.disabled = false; res.innerHTML = r ? esc((r.notes || []).join(' · ')) : ''; };
  }

  // ---------------------------------------------------------------- page
  VIEWS.connections = async (v) => {
    S = await api('/api/v2/hub/connections');
    const draw = () => {
      v.innerHTML = `
        <div class="card cn-top ${S.kill ? 'kill' : ''}">
          <div class="cn-top-row">
            <div class="col" style="gap:2px;flex:1;min-width:220px"><b>⛔ إيقاف شامل لكل الربط</b><span class="small muted">بيقفل كل المفاتيح فورًا (الذكاء الاصطناعي بيرجع للمدمج). تقدر ترجّعه في أي وقت.</span></div>
            <button type="button" role="switch" aria-checked="${(S.kill) ? 'true' : 'false'}" class="switch ${S.kill ? 'on' : ''}" id="kill" aria-label="إيقاف شامل"></button>
          </div>
          <div class="cn-top-row">
            <div class="col" style="gap:2px;flex:1;min-width:220px"><b>🛟 الرجوع لـ <bdi>Workers AI</bdi></b><span class="small muted">لو كل ربط الذكاء الاصطناعي فشل أو وصل حده، يكمّل الذكاء المدمج المجاني.</span></div>
            <button type="button" role="switch" aria-checked="${(S.workersAiFallback) ? 'true' : 'false'}" class="switch ${S.workersAiFallback ? 'on' : ''}" id="wai" aria-label="الرجوع لـ Workers AI"></button>
          </div>
          <div class="row small"><span class="pill ${S.encryption ? 'ok' : 'bad'}">${S.encryption ? '🔒 التشفير شغّال (AES-256-GCM)' : '⚠️ التشفير مش متفعّل — مش هيتحفظ أي مفتاح'}</span><span class="pill mut">${num(S.items.length)} من ${num(S.max)} ربط</span><span class="small muted">الربط بنفس الأولوية الأقل رقمًا الأول، والباقي احتياطي بالترتيب.</span></div>
        </div>
        <div class="row cn-bar"><h3 class="cn-h2">الربط</h3><span class="sp"></span><button type="button" class="btn p" id="add">➕ ربط جديد</button></div>
        <div id="newslot"></div>
        <div class="cn-list">${S.items.length ? S.items.map(card).join('') : '<div class="card empty cn-empty"><b>مفيش ربط لسه</b><p class="muted small">اضغط «ربط جديد» وحط مفتاح API لوحده، أو مفتاح مع رابط حقيقي.</p></div>'}</div>
        <div class="card cn-ctrl"><h3 class="cn-h2">🎛️ تحكم شامل</h3><div id="ctrl"></div></div>
        <div class="card cn-ctrl"><h3 class="cn-h2">🌍 طبقات الطوارئ للداتابيز</h3><div id="dbtiers"></div></div>
        <p class="small muted cn-foot">كل تغيير بيتسجل في «سجل كل حاجة». المفاتيح مش بترجع للمتصفح إلا لما تدوس «إظهار المفتاح» بنفسك، وكل إظهار بيتسجل. الحدود (يومي/دقيقة) بتتحسب على السيرفر بتاع الموقع، وفي حالات نادرة ممكن تتعدّى بنسبة بسيطة لو الطلبات جت من أكتر من سيرفر في نفس اللحظة.</p>`;
      v.querySelector('#kill').onclick = async () => { const on = !S.kill; if (on && !confirm('تقفل كل الربط دلوقتي؟')) return; const r = await run(() => post('/api/v2/hub/connections/kill', { kill: on })); if (r) { S = r; play(on ? 'no' : 'ok'); toast(on ? '⛔ كل الربط اتقفل' : '✅ الربط رجع'); draw(); } };
      v.querySelector('#wai').onclick = async () => { const r = await run(() => post('/api/v2/hub/connections/kill', { workersAiFallback: !S.workersAiFallback })); if (r) { S = r; draw(); } };
      v.querySelector('#add').onclick = () => {
        const slot = v.querySelector('#newslot');
        if (slot.firstChild) { slot.innerHTML = ''; return; }
        slot.innerHTML = `<div class="card cn-new"><h3 class="cn-h2">➕ ربط جديد</h3>${form(null)}</div>`;
        wireForm(slot, null, (saved) => { if (saved) draw(); else slot.innerHTML = ''; });
        slot.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
      v.querySelectorAll('.cn').forEach((el) => {
        const c = S.items.find((x) => x.id === el.dataset.id);
        el.querySelector('[data-en]').onclick = async () => { const on = !c.enabled; const r = await run(() => put(`/api/v2/hub/connections/${c.id}`, { enabled: on })); if (r) { S = r; play(on ? 'ok' : 'no'); draw(); } };
        el.querySelector('[data-test]').onclick = async (e) => {
          const b = e.currentTarget, out = el.querySelector('[data-res]'); b.disabled = true; out.className = 'small cn-result'; out.innerHTML = '<span class="spin"></span>';
          const r = await run(() => post(`/api/v2/hub/connections/${c.id}/test`));
          b.disabled = false;
          if (!r) { out.textContent = ''; return; }
          out.className = `small cn-result ${r.ok ? 'ok' : 'bad'}`;
          out.innerHTML = `${r.ok ? '✅' : '❌'} ${esc(r.message)} · ${r.status ? `HTTP ${num(r.status)} · ` : ''}${ms(r.ms)}`;
          play(r.ok ? 'chime' : 'no');
        };
        const rv = el.querySelector('[data-reveal]');
        if (rv) {
          const sec = el.querySelector('[data-secret]'), cp = el.querySelector('[data-copy]'), hd = el.querySelector('[data-hide]');
          let timer = 0;
          const hide = () => { clearTimeout(timer); sec.textContent = ''; sec.hidden = true; cp.hidden = true; hd.hidden = true; rv.hidden = false; };
          rv.onclick = async () => {
            rv.disabled = true;
            const r = await run(() => post(`/api/v2/hub/connections/${c.id}/reveal`));
            rv.disabled = false;
            if (!r?.key) return;
            sec.textContent = r.key; sec.hidden = false; cp.hidden = false; hd.hidden = false; rv.hidden = true;
            clearTimeout(timer); timer = setTimeout(hide, 15_000);
          };
          cp.onclick = async () => { try { await navigator.clipboard.writeText(sec.textContent); toast('✅ اتنسخ'); } catch { toast('⚠️ النسخ مش متاح هنا — حدّد النص وانسخه يدويًا'); } };
          hd.onclick = hide;
        }
        el.querySelector('[data-edit]').onclick = () => {
          const slot = el.querySelector('.cn-form-slot');
          if (slot.firstChild) { slot.innerHTML = ''; return; }
          slot.innerHTML = form(c); wireForm(slot, c, (saved) => { if (saved) draw(); else slot.innerHTML = ''; });
        };
        el.querySelector('[data-del]').onclick = async () => { if (!confirm(`تمسح الربط «${c.name}» نهائيًا؟ المفتاح المتخزّن هيتمسح.`)) return; const r = await run(() => api(`/api/v2/hub/connections/${c.id}`, { method: 'DELETE' })); if (r) { S = r; toast('🗑️ اتمسح'); draw(); } };
      });
      dbTiers(v.querySelector('#dbtiers')).catch(() => { v.querySelector('#dbtiers').innerHTML = '<p class="muted small">مقدرتش أحمّل حالة طبقات الطوارئ.</p>'; });
      control(v.querySelector('#ctrl')).catch(() => { v.querySelector('#ctrl').innerHTML = '<p class="muted small">مقدرتش أحمّل التحكم الشامل.</p>'; });
    };
    draw();
  };
}
