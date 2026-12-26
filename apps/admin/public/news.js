// Safqa Hub → «📰 النشرة»: write / edit / publish bulletin entries (the «جديد صفقة» feed on the site and in the app),
// plus the gold «جديد» tag on Hub nav items that auto-hides once that page was opened (localStorage + account flag).
// Until migration 0016 is applied the edge answers 409 migration_pending on writes — the page then explains it and the
// public feed keeps serving the built-in seed.
import { play } from './asmr.js';

// Hub pages that shipped recently → «جديد» tag until the page is opened. (`since` = ISO date; tag also expires after 21 days.)
const NEW_PAGES = { news: '2026-12-02', aiorg: '2026-12-01', connections: '2026-12-01', offai: '2026-12-01' };
const SEEN_KEY = 'hub.newseen.v1';
const seen = () => { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch { return new Set(); } };
export function hubNewTag(id) {
  const since = NEW_PAGES[id];
  if (!since || seen().has(id) || Date.now() - Date.parse(since) > 21 * 864e5) return '';
  return '<span class="nb nb--inline" aria-label="جديد"><span class="nb-lat">NEW</span>جديد</span>';
}
let flagSent = new Set();
export function hubMarkSeen(id, post) {
  if (!NEW_PAGES[id]) return;
  const s = seen(); if (s.has(id)) return;
  s.add(id); try { localStorage.setItem(SEEN_KEY, JSON.stringify([...s])); } catch {}
  if (!flagSent.has(id) && post) { flagSent.add(id); post('/api/v2/news/seen', { ids: [`f:hub-${id}`] }).catch(() => 0); } // account flag (best effort)
}

const IMAGES = ['hero', 'seal', 'occasions', 'chat', 'leaderboard', 'follow', 'ratings', 'lens', 'report', 'nearby', 'referral', 'themes', 'failover', 'offline', 'design', 'announce', 'council', 'connect'];
const KIND = { feature: '✨ ميزة', update: '🔧 تحديث', announcement: '📢 إعلان', deal: '🏷️ عرض', store: '🏪 متجر' };
const AUD = { all: 'الكل (موقع + Hub)', users: 'المستخدمين', hub: 'الـ Hub بس' };
const ST = { published: ['ok', 'منشور'], draft: ['mut', 'مسودة'], archived: ['mut', 'مؤرشف'] };
const WHERE = { web: 'الموقع', app: 'التطبيق', hub: 'الـ Hub' };

export function installNews({ PAGES, VIEWS, api, post, esc, toast }) {
  const at = PAGES.findIndex((p) => p[0] === 'events');
  PAGES.splice(at < 0 ? PAGES.length : at + 1, 0, ['news', '📰', 'النشرة']);
  if (!document.querySelector('link[data-nw-css]')) { for (const h of ['/new-badge.css?v=1', '/news.css?v=1']) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; l.dataset.nwCss = '1'; document.head.append(l); } }
  const run = async (fn) => { try { return await fn(); } catch (e) { play('no'); toast(`⚠️ ${e.code === 'migration_pending' ? e.message || 'الحفظ مستني تحديث قاعدة البيانات' : e.message}`); return null; } };
  const dt = (iso) => `<bdi>${new Date(iso).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' })}</bdi>`;
  const local = (iso) => { const d = new Date(iso || Date.now()); const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

  let D = null;
  VIEWS.news = async (v) => {
    D = await api('/api/v2/hub/news');
    const rows = new Map(D.items.map((r) => [r.id, r]));
    const all = [...D.items.map((r) => ({ ...r, src: D.seed.some((s) => s.id === r.id) ? 'edited' : 'hub' })), ...D.seed.filter((s) => !rows.has(s.id)).map((s) => ({ ...s, src: 'seed' }))]
      .sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
    const live = all.filter((e) => e.status === 'published').length;
    v.innerHTML = `<div class="card nw-top"><div class="nw-row"><h2 class="nw-h2">📰 النشرة <span class="nb nb--lg"><span class="nb-lat">NEW</span>جديد</span></h2><button type="button" class="btn p" data-new>➕ خبر جديد</button></div>
      <p class="small muted">كل خبر هنا بيظهر في «نشرة صفقة» على الموقع والتطبيق (والـ Hub لو الجمهور «الـ Hub»). الأخبار الجاهزة من النظام بتتعدّل من هنا: التعديل بيتحفظ كنسخة تغلب الأصلية، والأرشفة بتخفيها.</p>
      <div class="nw-stats"><span class="pill ok">منشور <bdi>${live}</bdi></span><span class="pill mut">كله <bdi>${all.length}</bdi></span>${D.migrated ? '' : '<span class="pill warn">الحفظ مستني تحديث القاعدة</span>'}</div>
      ${D.migrated ? '' : `<div class="nw-warn" role="status"><b>⏳ الكتابة لسه مقفولة</b><br>${esc(D.message || 'جدول النشرة هيتجهز مع تحديث القاعدة الجاي.')} لحد ما يحصل، الموقع والتطبيق بيعرضوا الأخبار الجاهزة وبيشتغلوا عادي، وتقدر تجهّز الخبر وتعاينه هنا.</div>`}</div>
      <div id="nwForm"></div>
      <div class="nw-list">${all.map(card).join('')}</div>`;
    v.querySelector('[data-new]').onclick = () => form(v, null);
    v.querySelectorAll('.nw-item').forEach((el) => {
      const e = all.find((x) => x.id === el.dataset.id);
      el.querySelector('[data-edit]').onclick = () => { form(v, e); document.getElementById('nwForm').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      el.querySelectorAll('[data-to]').forEach((b) => (b.onclick = () => run(async () => { await post(`/api/v2/hub/news/${e.id}/state`, { to: b.dataset.to }); play('ok'); toast('✅ اتغيّرت الحالة'); VIEWS.news(v); })));
      el.querySelector('[data-del]')?.addEventListener('click', () => run(async () => {
        if (!confirm(e.src === 'edited' ? 'ترجّع الخبر لنسخته الأصلية؟' : 'تمسح الخبر ده؟')) return;
        const r = await api(`/api/v2/hub/news/${e.id}`, { method: 'DELETE' }); play('ok'); toast(r.note ? `🗑️ ${r.note}` : '🗑️ اتمسح'); VIEWS.news(v);
      }));
    });
  };

  function card(e) {
    const [cls, lab] = ST[e.status] || ['mut', e.status];
    const src = { seed: 'جاهز من النظام', edited: 'معدّل من الـ Hub', hub: 'مكتوب من الـ Hub' }[e.src];
    return `<article class="card nw-item nb-ribbon-host" data-id="${esc(e.id)}" style="--acc:${esc(e.accent || '#E8B04A')}">
      ${e.status === 'published' ? `<span class="nb-ribbon"><span class="nb-ribbon__body"><span class="nb-lat">NEW</span>${esc(e.badge)}</span></span>` : ''}
      ${e.image ? `<img class="nw-img" src="${esc(e.image.startsWith('/') ? `${D.site || ''}${e.image}` : e.image)}" alt="" loading="lazy" decoding="async">` : '<div class="nw-img nw-img--none">📰</div>'}
      <div class="nw-body"><div class="nw-row"><b class="nw-t">${esc(e.title)}</b><span class="pill ${cls}">${lab}</span></div>
      <p class="small muted nw-sum">${esc(e.summary || '')}</p>
      <div class="nw-meta small"><span class="pill mut">${KIND[e.kind] || esc(e.kind)}</span><span class="pill mut">👥 ${AUD[e.aud] || esc(e.aud)}</span><span class="pill mut">${(e.where || []).map((w) => WHERE[w] || w).join(' + ')}</span>${e.story ? '<span class="pill mut">🎞️ في الجولة</span>' : ''}${e.pinned ? '<span class="pill mut">📌 مثبّت</span>' : ''}<span class="pill mut">${esc(src)}</span><span class="pill mut">🕒 ${dt(e.at)}</span></div>
      <div class="nw-row nw-actions"><button type="button" class="btn s" data-edit>✏️ تعديل</button>
      ${e.status === 'published' ? '<button type="button" class="btn s" data-to="archived">🗄️ أرشفة</button>' : '<button type="button" class="btn s p" data-to="published">🚀 انشر</button>'}
      ${e.src !== 'seed' ? `<button type="button" class="btn s" data-del>${e.src === 'edited' ? '↩️ رجّع الأصل' : '🗑️'}</button>` : ''}</div></div></article>`;
  }

  function form(v, e) {
    const x = e || { id: '', kind: 'feature', aud: 'users', badge: 'جديد', status: 'draft', title: '', summary: '', bullets: [], image: '/news/announce.webp', accent: '#E8B04A', where: ['web', 'app'], story: true, at: new Date().toISOString(), cta: { label: '', to: '' } };
    const opts = (m, cur) => Object.entries(m).map(([k, t]) => `<option value="${k}"${cur === k ? ' selected' : ''}>${t}</option>`).join('');
    const imgs = IMAGES.map((n) => `/news/${n}.webp`); if (x.image && !imgs.includes(x.image)) imgs.unshift(x.image);
    const box = v.querySelector('#nwForm');
    box.innerHTML = `<form class="card nw-form" id="nwf"><h3 class="nw-h2">${e ? '✏️ تعديل الخبر' : '➕ خبر جديد'}</h3>
      <div class="nw-grid">
        <label>المعرّف (إنجليزي)<input name="id" value="${esc(x.id)}" ${e ? 'readonly' : ''} pattern="[a-z0-9][a-z0-9-]{1,47}" placeholder="مثال: ramadan-deals" required></label>
        <label>النوع<select name="kind">${opts(KIND, x.kind)}</select></label>
        <label>الجمهور<select name="aud">${opts(AUD, x.aud)}</select></label>
        <label>الشارة<select name="badge">${['جديد', 'حصري', 'تحديث'].map((b) => `<option${x.badge === b ? ' selected' : ''}>${b}</option>`).join('')}</select></label>
        <label class="nw-wide">العنوان<input name="title" value="${esc(x.title)}" maxlength="90" required></label>
        <label class="nw-wide">الشرح المختصر<textarea name="summary" rows="2" maxlength="220">${esc(x.summary || '')}</textarea></label>
        <label class="nw-wide">نقاط الشرح (سطر لكل نقطة، لحد 5)<textarea name="bullets" rows="4" maxlength="600">${esc((x.bullets || []).join('\n'))}</textarea></label>
        <label>الصورة<select name="image">${imgs.map((i) => `<option value="${esc(i)}"${x.image === i ? ' selected' : ''}>${esc(i.replace('/news/', '').replace('.webp', ''))}</option>`).join('')}</select></label>
        <label>اللون<input type="color" name="accent" value="${esc(x.accent || '#E8B04A')}"></label>
        <label>نص الزرار<input name="ctaLabel" value="${esc(x.cta?.label || '')}" maxlength="40" placeholder="شوف الميزة"></label>
        <label>الوجهة (/مسار أو #/صفحة)<input name="ctaTo" value="${esc(x.cta?.to || '')}" maxlength="160" dir="ltr" placeholder="/stores"></label>
        <label>مفتاح الميزة (يشيل الشارة لما يفتحها)<input name="feature" value="${esc(x.feature || '')}" maxlength="40" dir="ltr"></label>
        <label>المتجر (للنوع «متجر»)<input name="store" value="${esc(x.store || '')}" maxlength="40" dir="ltr"></label>
        <label>التاريخ<input type="datetime-local" name="at" value="${local(x.at)}"></label>
        <label>الحالة<select name="status">${opts({ draft: 'مسودة', published: 'منشور', archived: 'مؤرشف' }, x.status)}</select></label>
        <fieldset class="nw-wide nw-checks"><legend>بيظهر فين</legend>${Object.entries(WHERE).map(([k, t]) => `<label><input type="checkbox" name="where" value="${k}"${(x.where || []).includes(k) ? ' checked' : ''}> ${t}</label>`).join('')}
        <label><input type="checkbox" name="story"${x.story ? ' checked' : ''}> يدخل جولة «اعرف الجديد»</label><label><input type="checkbox" name="pinned"${x.pinned ? ' checked' : ''}> تثبيت فوق</label></fieldset>
      </div>
      <div class="nw-prev" id="nwPrev" aria-live="polite"></div>
      <div class="nw-row"><button class="btn p" type="submit">💾 احفظ</button><button class="btn" type="button" data-cancel>إلغاء</button></div></form>`;
    const f = box.querySelector('#nwf');
    const read = () => {
      const d = new FormData(f);
      return { id: d.get('id'), kind: d.get('kind'), aud: d.get('aud'), badge: d.get('badge'), title: d.get('title'), summary: d.get('summary'), accent: d.get('accent'), image: d.get('image'), status: d.get('status'), feature: d.get('feature'), store: d.get('store'),
        bullets: String(d.get('bullets') || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 5), where: d.getAll('where'), story: d.has('story'), pinned: d.has('pinned'), at: new Date(String(d.get('at'))).toISOString(),
        cta: { label: d.get('ctaLabel'), to: d.get('ctaTo') } };
    };
    const prev = () => { const b = read(); box.querySelector('#nwPrev').innerHTML = `<div class="nw-pcard nb-ribbon-host" style="--acc:${esc(b.accent)}"><span class="nb-ribbon"><span class="nb-ribbon__body"><span class="nb-lat">NEW</span>${esc(b.badge)}</span></span><img src="${esc((D.site || '') + b.image)}" alt="" decoding="async"><div><b>${esc(b.title || 'العنوان هنا')}</b><p class="small">${esc(b.summary || '')}</p><ul>${b.bullets.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>${b.cta.label ? `<span class="btn s p">${esc(b.cta.label)}</span>` : ''}</div></div>`; };
    f.addEventListener('input', prev); prev();
    box.querySelector('[data-cancel]').onclick = () => (box.innerHTML = '');
    f.onsubmit = (ev) => { ev.preventDefault(); run(async () => {
      const b = read(); const r = await api(e ? `/api/v2/hub/news/${encodeURIComponent(e.id)}` : '/api/v2/hub/news', { method: e ? 'PUT' : 'POST', body: JSON.stringify(b) });
      play('ok'); toast(b.status === 'published' ? '🚀 اتنشر — هيظهر على الموقع والتطبيق خلال دقيقتين' : '💾 اتحفظ'); VIEWS.news(v); return r;
    }); };
  }
}
