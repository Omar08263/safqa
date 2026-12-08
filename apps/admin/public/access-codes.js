// Safqa Hub → «🎟️ أكواد الدخول»: temporary access codes (Turso, hash-only).
// Creation form + live countdown list + revoke. The full code shows once, at creation only.
import { play } from './asmr.js';

export function installAccessCodes({ PAGES, VIEWS, api, post, esc, toast }) {
  const at = PAGES.findIndex((p) => p[0] === 'gate');
  PAGES.splice(at < 0 ? PAGES.length : at + 1, 0, ['access-codes', '🎟️', 'أكواد الدخول']);
  const num = (n) => `<bdi class="num">${Number(n ?? 0).toLocaleString('en-US')}</bdi>`;
  const PRESETS = [
    ['2m', 'دقيقتان'], ['15m', '15 دقيقة'], ['1h', 'ساعة'], ['4h', '4 ساعات'],
    ['12h', '12 ساعة'], ['1d', 'يوم'], ['1w', 'أسبوع'], ['1mo', 'شهر'],
  ];
  const PRESET_MIN = { '2m': 2, '15m': 15, '1h': 60, '4h': 240, '12h': 720, '1d': 1440, '1w': 10080, '1mo': 43200 };
  // Summary forms after «بعد»: 1 → واحدة/واحد، 2 → dual، 3–10 → جمع، 11+ → مفرد.
  const DUR_WORDS = {
    minutes: ['دقيقة', 'دقيقتين', 'دقائق', 'دقيقة واحدة'],
    hours: ['ساعة', 'ساعتين', 'ساعات', 'ساعة واحدة'],
    days: ['يوم', 'يومين', 'أيام', 'يوم واحد'],
    weeks: ['أسبوع', 'أسبوعين', 'أسابيع', 'أسبوع واحد'],
    months: ['شهر', 'شهرين', 'أشهر', 'شهر واحد'],
  };
  const UNIT_MIN = { minutes: 1, hours: 60, days: 1440, weeks: 10080, months: 43200 };
  const durWord = (n, unit) => {
    const [one, two, few, oneFull] = DUR_WORDS[unit];
    if (n === 1) return oneFull;
    if (n === 2) return two;
    if (n >= 3 && n <= 10) return `${n} ${few}`;
    return `${n} ${one}`;
  };
  const clampMin = (m) => Math.min(129600, Math.max(2, Math.round(m)));
  // «بعد» forms for the fixed presets (labels above are nominative).
  const PRESET_AFTER = { '2m': 'دقيقتين', '15m': '15 دقيقة', '1h': 'ساعة', '4h': '4 ساعات', '12h': '12 ساعة', '1d': 'يوم', '1w': 'أسبوع', '1mo': 'شهر' };
  const fmtLeft = (ms) => {
    if (ms <= 0) return 'انتهى';
    const s = Math.floor(ms / 1000);
    if (s < 3600) return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    const h = Math.floor(s / 3600);
    if (h < 24) return `${h} ${h === 1 ? 'ساعة' : h === 2 ? 'ساعتان' : 'ساعات'} ${Math.floor((s % 3600) / 60)} دقيقة`;
    const d = Math.floor(h / 24);
    return `${d} ${d === 1 ? 'يوم' : d === 2 ? 'يومان' : 'أيام'}`;
  };
  const absTime = (epochSec) => { try { return new Date(epochSec * 1000).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
  const when = (epochSec) => { try { return new Date(epochSec * 1000).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' }); } catch { return ''; } };
  const statusOf = (x, now) => (x.revoked ? 'revoked' : now >= x.expires_at ? 'expired' : (x.max_uses != null && x.uses >= x.max_uses) ? 'exhausted' : 'active');
  const STATUS_AR = { active: ['نشط', 'ok'], expired: ['منتهي', 'mut'], exhausted: ['مستنفد', 'warn'], revoked: ['ملغى', 'bad'] };

  VIEWS['access-codes'] = async (v) => {
    // The cn-chip selected state lives in connections.css, which loads lazily
    // with the connections module — make sure it is present on this page too,
    // or the presets render as plain text with no visible selection.
    if (!document.querySelector('link[data-conn-css]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/connections.css?v=1'; l.dataset.connCss = '1'; document.head.append(l); }
    let S = await api('/api/v2/admin/access-codes');
    let A = null;
    try { A = await api('/api/v2/admin/abuse'); } catch { A = null; }
    let fresh = null;
    let preset = '1h';
    let tick = null;
    const startTick = () => {
      if (tick) clearInterval(tick);
      tick = setInterval(() => {
        if (!document.contains(v)) { clearInterval(tick); tick = null; return; }
        v.querySelectorAll('[data-exp]').forEach((el) => {
          const ms = Number(el.dataset.exp) - Date.now();
          el.textContent = ms <= 0 ? 'انتهى' : fmtLeft(ms);
        });
      }, 1000);
    };
    const draw = () => {
      const codes = S.codes || [];
      v.innerHTML = `
        <div class="card">
          <h3 class="cn-h2">🎟️ اعمل كود دخول مؤقت</h3>
          <p class="small muted">الكود الكامل بيظهر مرة واحدة بس لما تعمله — انسخه فورًا. في القائمة بعدها يظهر مختصَر بس، والكود نفسه متخزَّن hash مش نص صريح.</p>
          <div class="col" style="gap:12px">
            <div>
              <div class="small muted" style="margin-bottom:6px">المدة</div>
              <div class="row" style="gap:8px;flex-wrap:wrap" role="radiogroup" aria-label="المدة">
                ${PRESETS.map(([id, ar]) => `<label class="cn-chip"><input type="radio" name="dur" value="${id}" ${preset === id ? 'checked' : ''}><span>${ar}</span></label>`).join('')}
                <label class="cn-chip"><input type="radio" name="dur" value="custom" ${preset === 'custom' ? 'checked' : ''}><span>مخصص</span></label>
              </div>
              <div id="customDur" class="row" style="display:${preset === 'custom' ? 'flex' : 'none'};gap:8px;margin-top:8px;align-items:center">
                <input id="cv" class="input" type="number" min="1" value="30" style="width:90px;padding:8px;border-radius:10px;font:inherit;background:var(--input-bg);color:var(--text)" aria-label="قيمة المدة">
                <select id="cu" style="padding:8px;border-radius:10px;font:inherit" aria-label="وحدة المدة">
                  <option value="minutes">دقائق</option><option value="hours">ساعات</option><option value="days">أيام</option><option value="weeks">أسابيع</option><option value="months">شهور</option>
                </select>
              </div>
              <div id="durSum" class="small" style="margin-top:8px;color:var(--accent-text,#e8c15a)">⏳ هينتهي بعد ساعة · ينتهي ${when(Date.now() / 1000 + 3600)}</div>
            </div>
            <label class="col small muted">عدد مرات الاستخدام الكلي (اختياري — سيبه فاضي = بلا حد)
              <input id="mu" class="input" type="number" min="1" max="10000" placeholder="بلا حد" style="padding:8px;border-radius:10px;font:inherit;background:var(--input-bg);color:var(--text)">
            </label>
            <label class="col small muted">التسمية (اختياري — مثال: كود لصاحبي أحمد)
              <input id="lb" class="input" type="text" maxlength="80" placeholder="كود لصاحبي أحمد" style="padding:8px;border-radius:10px;font:inherit;background:var(--input-bg);color:var(--text)">
            </label>
            <div class="row"><button class="btn p" id="mk" style="min-height:48px">➕ اعمل الكود</button><span class="small muted" style="align-self:center">الأكواد الأطول من يوم بتاخد حد افتراضي 10 استخدامات لو ماحددتش.</span></div>
          </div>
        </div>

        ${fresh ? `<div class="card" style="background:rgba(230,186,86,.12);border:1px solid rgba(230,186,86,.45)">
          <p style="margin:0 0 8px"><b>⚠️ انسخه دلوقتي — مش هيظهر تاني ولو قفلت الصفحة هيضيع</b></p>
          <pre dir="ltr" style="margin:0;user-select:all;white-space:pre-wrap;padding:12px;border-radius:12px;background:rgba(0,0,0,.35);font-size:1.15rem">${esc(fresh.code)}</pre>
          <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap;align-items:center">
            <button class="btn p" id="cp" style="min-height:48px">📋 نسخ الكود</button>
            <span class="small muted">ينتهي ${absTime(fresh.expiresAt)} · ${fresh.maxUses == null ? 'بلا حد للاستخدام' : `حد ${num(fresh.maxUses)} مرة`}${fresh.label ? ` · «${esc(fresh.label)}»` : ''}</span>
          </div>
        </div>` : ''}

        <div class="card">
          <h3 class="cn-h2">📋 الأكواد (${num(codes.length)})</h3>
          ${codes.length ? codes.map((x) => {
            const st = statusOf(x, S.now);
            return `<div class="row" style="gap:8px;align-items:center;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.06);flex-wrap:wrap">
              <div class="col" style="gap:2px;min-width:170px;flex:1">
                <b>${esc(x.label || 'كود بدون تسمية')}</b>
                <code dir="ltr" class="small muted">${esc(x.prefix)}</code>
                <span class="small muted">اتعمل ${when(x.created_at)}${x.created_by ? ` · ${esc(x.created_by)}` : ''}</span>
              </div>
              <span class="pill ${STATUS_AR[st][1]}">${STATUS_AR[st][0]}</span>
              <span class="small">⏳ ينتهي بعد <b data-exp="${x.expires_at * 1000}">${fmtLeft(x.expires_at * 1000 - Date.now())}</b> · ${absTime(x.expires_at)}</span>
              <span class="small">استُخدم ${num(x.uses)}${x.max_uses == null ? ' · بلا حد' : ` من ${num(x.max_uses)}`}</span>
              ${st === 'active' ? `<button class="btn" data-revoke="${esc(x.id)}" data-label="${esc(x.label || x.prefix)}">إلغاء</button>` : ''}
            </div>`;
          }).join('') : '<p class="small muted">مفيش أكواد لسه — اعمل أول كود من فوق.</p>'}
        </div>

        ${A ? `<div class="card">
          <h3 class="cn-h2">🛡️ دفتر الحارس — المستغلين</h3>
          <p class="small muted">أمسكنا بـ <b>${num(A.stats?.caughtThisWeek ?? 0)}</b> مستغل هذا الأسبوع · الشيطان ظهر <b>${num(A.stats?.demonsThisWeek ?? 0)}</b> مرة. الرقم ده اللي بيظهر للزوار في العداد العام — بلا أسماء.</p>
          ${(A.flags || []).length ? (A.flags || []).map((f) => `
            <div class="row" style="gap:8px;align-items:center;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.06);flex-wrap:wrap">
              <div class="col" style="gap:2px;min-width:200px;flex:1">
                <b>المستغل رقم ${num(f.seq_no)}</b>
                <span class="small muted">مستوى ${num(f.level)} — ${['تبريد 24 ساعة', 'عجلة معطلة أسبوع', 'حظر 30 يوم', 'حظر دائم'][f.level - 1] || ''} · ${num(f.violations)} مخالفة · آخر سبب: ${esc(f.reason || '—')}</span>
                <span class="small muted">أول مرة ${when(f.first_seen)} · آخر مرة ${when(f.last_seen)}${f.appeal_status && f.appeal_status !== 'none' ? ` · التظلم: ${f.appeal_status === 'pending' ? 'بانتظار المراجعة' : f.appeal_status === 'accepted' ? 'مقبول' : 'مرفوض'}` : ''}${f.fake_win ? ' · 🎭 جائزة وهمية' : ''}</span>
              </div>
              <span class="pill ${f.level >= 3 ? 'bad' : f.level === 2 ? 'warn' : 'mut'}">${['تبريد', 'معطلة', 'محظور', 'محظور دائمًا'][f.level - 1] || ''}</span>
              <button class="btn" data-abuse-review="clear" data-fp="${esc(f.fp_hash)}">مسح المخالفات</button>
              ${f.level < 3 ? `<button class="btn" data-abuse-review="ban" data-fp="${esc(f.fp_hash)}">حظر 30 يوم</button>` : `<button class="btn" data-abuse-review="unban" data-fp="${esc(f.fp_hash)}">إلغاء الحظر</button>`}
              ${f.appeal_status === 'pending' ? `<button class="btn p" data-abuse-review="appeal-ok" data-fp="${esc(f.fp_hash)}">قبول التظلم</button><button class="btn" data-abuse-review="appeal-no" data-fp="${esc(f.fp_hash)}">رفض التظلم</button>` : ''}
            </div>`).join('') : '<p class="small muted">مفيش مستغلين مسجلين — الحارس مرتاح 😌</p>'}
          ${(A.identities || []).length ? `<h4 class="cn-h2" style="margin-top:14px">🆔 الهويات — المسار والنقاط والحظر (Guard v2)</h4>${(A.identities || []).slice(0, 30).map((id) => {
            const nowSec = Math.floor(Date.now() / 1000);
            const banned = (id.banned_until || 0) > nowSec;
            const isFp = String(id.id || '').startsWith('fp:');
            const hash = String(id.id || '').slice(3);
            const pathAr = { code: 'كود', guard: 'إقناع', games: 'ألعاب' }[id.path] || 'لم يختر بعد';
            return `<div class="row" style="gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.06);flex-wrap:wrap">
              <div class="col" style="gap:2px;flex:1;min-width:200px">
                <b dir="ltr" class="small">${esc(id.id || '—')}</b>
                <span class="small muted">المسار: ${pathAr} · النقاط: ${num(id.points || 0)}/20 · رسايل اليوم: ${num(id.msgs_count || 0)}/8${banned ? ' · 🚫 محظور' : ''}</span>
                <span class="small muted">آخر نشاط ${when(id.updated_at)}</span>
              </div>
              <span class="pill ${banned ? 'bad' : (id.points || 0) >= 20 ? 'ok' : 'mut'}">${banned ? 'محظور' : `${num(id.points || 0)}/20`}</span>
              ${id.path ? `<button class="btn" data-abuse-review="path-clear" data-fp="${isFp ? esc(hash) : ''}" data-ip="${isFp ? '' : esc(hash)}">مسح القفل</button>` : ''}
              ${banned ? `<button class="btn" data-abuse-review="unban" data-fp="${isFp ? esc(hash) : ''}" data-ip="${isFp ? '' : esc(hash)}">إلغاء الحظر</button>` : `<button class="btn" data-abuse-review="ban" data-fp="${isFp ? esc(hash) : ''}" data-ip="${isFp ? '' : esc(hash)}">حظر</button>`}
            </div>`;
          }).join('')}` : ''}
          ${(A.ledger || []).length ? `<h4 class="cn-h2" style="margin-top:14px">📒 دفتر النقاط — آخر الأحداث</h4>${(A.ledger || []).slice(0, 20).map((l) => `
            <div class="small" style="padding:4px 0;border-bottom:1px solid rgba(255,255,255,.04)">${l.delta > 0 ? '➕' : l.delta < 0 ? '➖' : '•'} <b dir="ltr">${esc(l.fp_hash || l.ip_hash || l.identity_id || '—')}</b> — ${esc(l.reason)} ${l.delta > 0 ? `+${num(l.delta)}` : l.delta < 0 ? `${num(l.delta)}` : ''} → ${num(l.balance_after)}/20 <span class="muted">${when(l.created_at)}</span></div>`).join('')}` : ''}
          ${(A.appeals || []).length ? `<h4 class="cn-h2" style="margin-top:14px">📨 التظلمات</h4>${(A.appeals || []).map((a) => `
            <div class="row" style="gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.06);flex-wrap:wrap">
              <div class="col" style="gap:2px;flex:1;min-width:200px"><span class="small">«${esc(a.message || '—')}»</span><span class="small muted">${when(a.created_at)} · ${a.status === 'pending' ? 'بانتظار المراجعة' : a.status}</span></div>
              ${a.status === 'pending' ? `<button class="btn p" data-abuse-review="appeal-ok" data-fp="${esc(a.fp_hash)}">قبول</button><button class="btn" data-abuse-review="appeal-no" data-fp="${esc(a.fp_hash)}">رفض</button>` : ''}
            </div>`).join('')}` : ''}
          ${(A.events || []).length ? `<h4 class="cn-h2" style="margin-top:14px">📜 آخر الأحداث</h4>${(A.events || []).slice(0, 20).map((e) => `
            <div class="small" style="padding:4px 0;border-bottom:1px solid rgba(255,255,255,.04)">${e.kind === 'demon' ? '😈' : '⚠️'} <b>${esc(e.kind)}</b> — ${esc(e.detail || '')} <span class="muted">${when(e.created_at)}</span></div>`).join('')}` : ''}
        </div>` : '<div class="card"><p class="small muted">تعذر تحميل دفتر الحارس.</p></div>'}`;
      v.querySelectorAll('input[name="dur"]').forEach((r) => {
        r.onchange = () => { preset = r.value; v.querySelector('#customDur').style.display = preset === 'custom' ? 'flex' : 'none'; updateDurSum(); };
      });
      const updateDurSum = () => {
        const sum = v.querySelector('#durSum');
        if (!sum) return;
        const sel = v.querySelector('input[name="dur"]:checked')?.value || '1h';
        let rawMin;
        let rel;
        if (sel === 'custom') {
          const val = Number(v.querySelector('#cv')?.value);
          const unit = v.querySelector('#cu')?.value || 'minutes';
          if (!(val > 0)) { sum.textContent = '⏳ اكتب قيمة للمدة (رقم أكبر من صفر)'; return; }
          rawMin = val * (UNIT_MIN[unit] ?? 1);
          rel = durWord(Math.round(val), unit);
        } else {
          rawMin = PRESET_MIN[sel] ?? 60;
          rel = PRESET_AFTER[sel] ?? '';
        }
        const min = clampMin(rawMin);
        const capped = min !== Math.round(rawMin);
        sum.textContent = `⏳ هينتهي بعد ${rel} · ينتهي ${when(Date.now() / 1000 + min * 60)}${capped ? ' · الحد الأقصى 90 يوم' : ''}`;
      };
      v.querySelector('#cv').addEventListener('input', updateDurSum);
      v.querySelector('#cu').addEventListener('change', updateDurSum);
      updateDurSum();
      v.querySelector('#mk').onclick = async () => {
        const sel = v.querySelector('input[name="dur"]:checked')?.value || '1h';
        const body = {};
        if (sel === 'custom') { body.customValue = Number(v.querySelector('#cv').value); body.customUnit = v.querySelector('#cu').value; }
        else body.preset = sel;
        const mu = v.querySelector('#mu').value.trim();
        if (mu) body.maxUses = Number(mu);
        const lb = v.querySelector('#lb').value.trim();
        if (lb) body.label = lb;
        try {
          const r = await post('/api/v2/admin/access-codes', body);
          fresh = r; play('ok');
          S = await api('/api/v2/admin/access-codes'); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      };
      const cp = v.querySelector('#cp');
      if (cp) cp.onclick = async () => {
        try { await navigator.clipboard.writeText(fresh.code); cp.textContent = '✅ اتنسخ'; setTimeout(() => { cp.textContent = '📋 نسخ الكود'; }, 2500); }
        catch { toast('حدّد الكود وانسخه يدويًا'); }
      };
      v.querySelectorAll('[data-revoke]').forEach((btn) => {
        btn.onclick = async () => {
          const label = btn.getAttribute('data-label') || '';
          if (!confirm(`تلغي الكود «${label}»؟ مش هينفع يتستخدم بعد كده، والجلسات اللي اتفتحت بيه هتتقفل لما يعيدوا التشغيل.`)) return;
          try {
            await post('/api/v2/admin/access-codes/revoke', { id: btn.getAttribute('data-revoke') });
            play('ok'); toast('اتلغى');
            S = await api('/api/v2/admin/access-codes'); draw();
          } catch (e) { toast(`⚠️ ${e.message}`); }
        };
      });
      v.querySelectorAll('[data-abuse-review]').forEach((btn) => {
        btn.onclick = async () => {
          const action = btn.getAttribute('data-abuse-review');
          const fp = btn.getAttribute('data-fp');
          const ip = btn.getAttribute('data-ip');
          if (!confirm(`تنفذ «${action}» على البصمة دي؟`)) return;
          try {
            await post('/api/v2/admin/abuse/review', { fp, ip: ip || undefined, action });
            play('ok'); toast('تم');
            try { A = await api('/api/v2/admin/abuse'); } catch { /* keep the old list */ }
            draw();
          } catch (e) { toast(`⚠️ ${e.message}`); }
        };
      });
      startTick();
    };
    draw();
  };
}
