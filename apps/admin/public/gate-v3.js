// Safqa Hub → «🚪 الدخول والدعوات» (Gate v3): temporary-only sessions, fast pass, difficulty, invite links,
// waitlist, Turnstile mode, pause gate. Every control has a plain Arabic label; nothing here bans or deletes users.
import { play } from './asmr.js';

export function installGateV3({ PAGES, VIEWS, api, post, esc, toast }) {
  const at = PAGES.findIndex((p) => p[0] === 'gate');
  PAGES.splice(at < 0 ? PAGES.length : at + 1, 0, ['gate3', '🚪', 'الدخول والدعوات']);
  const num = (n) => `<bdi class="num">${Number(n ?? 0).toLocaleString('en-US')}</bdi>`;
  const when = (t) => { try { return new Date(t).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' }); } catch { return ''; } };
  const HOURS_AR = { 1: 'ساعة', 6: '6 ساعات', 24: '24 ساعة (يوم)', 72: '3 أيام', 168: '7 أيام (الحد الأقصى)' };
  const LEVELS = [
    { id: 'relaxed', ar: 'سهل', hint: 'أغلب الزوار يدخلوا على طول، والتحدي بس للبوتات الواضحة' },
    { id: 'normal', ar: 'عادي (مُقترح)', hint: 'توازن: الزائر العادي يدخل بسرعة، والمشكوك فيه يشوف الألعاب/الحارس' },
    { id: 'strict', ar: 'صعب', hint: 'لازم Turnstile ينجح كمان — اللي التحقق مااشتغلش عنده هيشوف التحدي' },
  ];
  const TS = [
    { id: 'auto', ar: 'حسب إعداد السيرفر' }, { id: 'off', ar: 'مقفول' },
    { id: 'monitor', ar: 'مراقبة بس (مابيمنعش حد)' }, { id: 'enforce', ar: 'إجباري (يمنع اللي يفشل)' },
  ];
  const card = (title, body) => `<div class="card"><h3 class="cn-h2">${title}</h3>${body}</div>`;

  VIEWS.gate3 = async (v) => {
    let S, G, I, W, fresh = [];
    const load = async () => {
      [S, G, I, W] = await Promise.all([api('/api/v2/admin/gate3'), api('/api/v2/admin/gate'), api('/api/v2/admin/invites'), api('/api/v2/admin/waitlist')]);
    };
    const save = async (patch, msg = '✅ اتسجّل') => {
      try { const r = await post('/api/v2/admin/gate3', { ...S.cfg, ...patch }); S.cfg = r.cfg; play('ok'); toast(msg); await load(); draw(); }
      catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
    };
    const draw = () => {
      const c = S.cfg, today = S.days[S.days.length - 1] || {};
      const wc = Object.fromEntries((W.counts || []).map((r) => [r.status, r]));
      const effTs = c.tsMode === 'auto' ? S.envTsMode : c.tsMode;
      v.innerHTML = `
        <div class="card">
          <div class="row" style="gap:12px;align-items:center;flex-wrap:wrap">
            <div class="col" style="gap:2px;flex:1;min-width:220px"><b>🚪 البوابة ${G.cfg.enabled ? '<span class="pill ok">شغّالة</span>' : '<span class="pill bad">متوقفة — الموقع مفتوح للكل</span>'}</b>
            <span class="small muted">إيقاف البوابة بيفتح الموقع للكل فورًا. التشغيل بيرجّعها في خلال ثواني.</span></div>
            <button class="btn ${G.cfg.enabled ? '' : 'p'}" id="pause">${G.cfg.enabled ? '⏸️ وقّف البوابة' : '▶️ شغّل البوابة'}</button>
          </div>
        </div>
        ${card('⏳ مدة الدخول (مؤقت للجميع)', `
          <p class="small muted">أي دخول — سريع أو بكود أو برابط دعوة أو من الألعاب أو من قائمة الانتظار — بينتهي بعد المدة دي، وبعدها الزائر يعدّي البوابة تاني. السيرفر هو اللي بيتأكد (التوكن موقّع وفيه وقت انتهاء). دخولك انت كأدمن مش متأثر.</p>
          <div class="row" style="gap:8px;flex-wrap:wrap">${S.sessionChoices.map((h) => `<label class="cn-chip" style="padding:8px 12px"><input type="radio" name="sessionHours" value="${h}" ${c.sessionHours === h ? 'checked' : ''}> ${HOURS_AR[h] || h + ' ساعة'}</label>`).join('')}</div>
          <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap"><button class="btn" id="endall">🔒 اقفل كل الجلسات دلوقتي</button>
          <span class="small muted">${c.sessEpoch ? `آخر قفل شامل: ${when(c.sessEpoch * 1000)}` : 'كل الزوار الحاليين هيعدّوا البوابة تاني من أول زيارة جاية.'}</span></div>`)}
        ${card('⚡ الدخول السريع ومستوى الصعوبة', `
          <label class="row" style="gap:10px;align-items:center"><input type="checkbox" id="fast" ${c.fastPass ? 'checked' : ''}> <b>دخول سريع للزوار الموثوقين</b></label>
          <p class="small muted">الزائر اللي تحقق Turnstile نجح عنده ومتصفحه طبيعي ومالوش سجل إساءة بيدخل على طول. غير كده بيشوف الكود/الحارس/الألعاب. مفيش حد بيتقيّد بسبب الدرجة دي لوحدها.</p>
          <div class="col" style="gap:6px;margin-top:8px">${LEVELS.map((l) => `<label class="cn-chip" style="display:flex;gap:10px;padding:8px 12px;text-align:right"><input type="radio" name="level" value="${l.id}" ${c.level === l.id ? 'checked' : ''}><span><b>مستوى الصعوبة: ${l.ar}</b><br><span class="small muted">${l.hint}</span></span></label>`).join('')}</div>`)}
        ${card('🛡️ تحقق Cloudflare Turnstile', `
          <div class="row" style="gap:8px;flex-wrap:wrap">${TS.map((t) => `<label class="cn-chip" style="padding:8px 12px"><input type="radio" name="tsMode" value="${t.id}" ${c.tsMode === t.id ? 'checked' : ''}> ${t.ar}</label>`).join('')}</div>
          <p class="small" style="margin:10px 0 4px">الوضع الفعلي دلوقتي: <b>${esc(effTs)}</b>${c.tsMode === 'auto' ? ' (من إعداد السيرفر)' : ''}</p>
          <p class="small ${S.tsAdvice.safe ? '' : 'muted'}">${S.tsAdvice.safe ? '🟢' : '🟡'} ${esc(S.tsAdvice.note)}</p>`)}
        ${card('💌 روابط الدعوة', `
          <div class="row" style="gap:12px;flex-wrap:wrap">
            <label class="col small muted">عدد مرات استخدام الرابط<input class="gt-in" type="number" id="iuses" min="1" max="500" value="${c.inviteUses}"></label>
            <label class="col small muted">صلاحية الرابط (أيام)<input class="gt-in" type="number" id="idays" min="1" max="60" value="${c.inviteDays}"></label>
            <label class="col small muted">دعوات كل عضو في الأسبوع<input class="gt-in" type="number" id="quota" min="0" max="20" value="${c.memberQuota}"></label>
            <label class="col small muted">اسم الرابط (لك انت بس)<input class="gt-in" id="ilabel" maxlength="60" placeholder="مثلاً: جروب الجامعة"></label>
          </div>
          <div class="row" style="margin-top:8px;gap:8px"><button class="btn p" id="mkinv">➕ اعمل رابط دعوة</button><button class="btn" id="saveinv">💾 احفظ الإعدادات</button></div>
          ${fresh.length ? `<pre dir="ltr" style="margin-top:10px;user-select:all;white-space:pre-wrap;padding:10px;border-radius:12px;background:rgba(230,186,86,.12)">${esc(fresh.join('\n'))}</pre><p class="small muted">الرابط الكامل بيظهر مرة واحدة بس — انسخه دلوقتي.</p>` : ''}
          <div style="overflow:auto;margin-top:10px"><table class="table" style="width:100%;font-size:.88rem">
            <thead><tr>${['الرابط', 'من', 'دخل بيه', 'ينتهي', 'الحالة', ''].map((h) => `<th style="text-align:right;padding:6px">${h}</th>`).join('')}</tr></thead>
            <tbody>${(I.invites || []).slice(0, 40).map((r) => {
              const dead = r.revoked || r.expires_at * 1000 < Date.now() || (r.max_uses != null && r.uses >= r.max_uses);
              const who = r.src === 'invite' ? 'انت' : r.src === 'invite:waitlist' ? 'قائمة الانتظار' : 'عضو';
              return `<tr><td style="padding:6px" dir="ltr">${esc(r.prefix)}… <span class="small muted">${esc(r.label || '')}</span></td><td style="padding:6px">${who}</td><td style="padding:6px">${num(r.uses)} / ${r.max_uses == null ? '∞' : num(r.max_uses)}</td><td style="padding:6px">${when(r.expires_at * 1000)}</td><td style="padding:6px">${r.revoked ? '<span class="pill bad">ملغي</span>' : dead ? '<span class="pill mut">خلص</span>' : '<span class="pill ok">شغّال</span>'}</td><td style="padding:6px">${dead ? '' : `<button class="btn" data-rev="${esc(r.id)}">إلغاء</button>`}</td></tr>`;
            }).join('') || '<tr><td colspan="6" class="small muted" style="padding:8px">لسه مفيش روابط دعوة.</td></tr>'}</tbody></table></div>
          <h4 style="margin:14px 0 6px">🏅 أكتر الأعضاء دعوةً (رصيد الدعوات)</h4>
          ${(I.topInviters || []).length ? `<ul class="small">${I.topInviters.map((t) => `<li>${esc(t.who)} — ${num(t.joined)} دخلوا من ${num(t.invites)} رابط</li>`).join('')}</ul>` : '<p class="small muted">لسه مفيش أعضاء عملوا دعوات.</p>'}`)}
        ${card('📝 قائمة الانتظار', `
          <label class="row" style="gap:10px;align-items:center"><input type="checkbox" id="wlon" ${c.waitlist ? 'checked' : ''}> <b>قائمة الانتظار مفتوحة للتسجيل</b></label>
          <div class="row" style="gap:8px;flex-wrap:wrap;margin:8px 0">
            <span class="pill">مستنيين ${num(wc.waiting?.n)}</span><span class="pill">اتبعتلهم دعوة ${num(wc.invited?.n)}</span><span class="pill mut">طلبوا إيميل ${num((wc.waiting?.opt || 0) + (wc.invited?.opt || 0))}</span><span class="pill mut">خرجوا ${num(wc.left?.n)}</span>
          </div>
          <p class="small muted">${W.emailReady ? '📧 الإيميل جاهز: اللي طلب يتبلّغ هيوصله إيميل واحد بالدعوة.' : '📧 مفيش ربط إيميل (Resend) في «الربط والمفاتيح» — الدعوات بتتعمل والزائر يشوفها لما يرجع للبوابة من نفس الجهاز، وتقدر تنسخ الروابط من هنا.'}</p>
          <div class="row" style="gap:8px;align-items:center"><label class="small muted">ادعي أول<input class="gt-in" type="number" id="wln" min="1" max="20" value="5" style="width:70px;margin:0 6px"></label><button class="btn p" id="wlinv">✉️ ادعي أول الطابور</button></div>
          <div style="overflow:auto;margin-top:10px"><table class="table" style="width:100%;font-size:.88rem"><thead><tr>${['#', 'الإيميل', 'سجّل', 'الحالة'].map((h) => `<th style="text-align:right;padding:6px">${h}</th>`).join('')}</tr></thead>
          <tbody>${(W.list || []).map((r) => `<tr><td style="padding:6px">${r.position ?? '—'}</td><td style="padding:6px" dir="ltr">${esc(r.who)}</td><td style="padding:6px">${when(r.joinedAt)}</td><td style="padding:6px">${r.status === 'waiting' ? '<span class="pill">مستني</span>' : `<span class="pill ok">اتدعى${r.emailed ? ' · اتبعت إيميل' : ''}</span>`}</td></tr>`).join('') || '<tr><td colspan="4" class="small muted" style="padding:8px">القائمة فاضية.</td></tr>'}</tbody></table></div>
          <p class="small muted">الإيميلات بتظهر مختصرة، ومحفوظة مشفّرة بس للي طلب يتبلّغ. مفيش حذف أو حظر من هنا.</p>`)}
        ${card('📊 آخر 7 أيام', `<div style="overflow:auto"><table class="table" style="width:100%;font-size:.88rem"><thead><tr>${['اليوم', 'دخول سريع', 'اتحوّل للتحدي', 'دخول بكود/دعوة', 'سجّلوا في الانتظار', 'دعوات أعضاء'].map((h) => `<th style="text-align:right;padding:6px">${h}</th>`).join('')}</tr></thead>
          <tbody>${S.days.map((r) => `<tr><td style="padding:6px">${esc(r.day)}</td>${['fast_ok', 'fast_challenge', 'redeemed', 'wl_join', 'invite_member'].map((k) => `<td style="padding:6px">${num(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
          <p class="small muted">النهارده: ${num(today.fast_ok)} دخلوا على طول، ${num(today.fast_challenge)} شافوا التحدي. الأرقام بتوقيت القاهرة.</p>`)}
      `;
      const radio = (n) => v.querySelector(`input[name="${n}"]:checked`)?.value;
      v.querySelectorAll('input[name="sessionHours"]').forEach((el) => el.addEventListener('change', () => save({ sessionHours: Number(radio('sessionHours')) }, `✅ مدة الدخول بقت ${HOURS_AR[radio('sessionHours')] || ''}`)));
      v.querySelectorAll('input[name="level"]').forEach((el) => el.addEventListener('change', () => save({ level: radio('level') })));
      v.querySelectorAll('input[name="tsMode"]').forEach((el) => el.addEventListener('change', () => {
        if (radio('tsMode') === 'enforce' && !S.tsAdvice.safe && !confirm('التوصية الحالية إن الإجبار مش آمن لسه وممكن يقفل على ناس حقيقية. تفعّله برضه؟')) { draw(); return; }
        save({ tsMode: radio('tsMode') });
      }));
      v.querySelector('#fast').addEventListener('change', (e) => save({ fastPass: e.target.checked }));
      v.querySelector('#wlon').addEventListener('change', (e) => save({ waitlist: e.target.checked }));
      v.querySelector('#endall').addEventListener('click', () => { if (confirm('كل الزوار اللي جوه دلوقتي هيعدّوا البوابة تاني. متأكد؟')) save({ endAllSessions: true }, '🔒 اتقفلت كل الجلسات'); });
      const invCfg = () => ({ inviteUses: Number(v.querySelector('#iuses').value), inviteDays: Number(v.querySelector('#idays').value), memberQuota: Number(v.querySelector('#quota').value) });
      v.querySelector('#saveinv').addEventListener('click', () => save(invCfg()));
      v.querySelector('#mkinv').addEventListener('click', async () => {
        try {
          const ic = invCfg();
          const r = await post('/api/v2/admin/invites', { label: v.querySelector('#ilabel').value, maxUses: ic.inviteUses, days: ic.inviteDays });
          fresh = [r.link, ...fresh].slice(0, 10); play('ok'); toast('✅ الرابط جاهز — انسخه'); await load(); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });
      v.querySelectorAll('[data-rev]').forEach((b) => b.addEventListener('click', async () => {
        if (!confirm('تلغي الرابط ده؟ اللي داخلين بيه هيخرجوا في أول مراجعة.')) return;
        try { await post('/api/v2/admin/invites/revoke', { id: b.dataset.rev }); toast('✅ اتلغى'); await load(); draw(); } catch (e) { toast(`⚠️ ${e.message}`); }
      }));
      v.querySelector('#wlinv').addEventListener('click', async () => {
        const n = Math.max(1, Math.min(20, Number(v.querySelector('#wln').value) || 1));
        if (!confirm(`هتتعمل ${n} دعوة (كل واحدة لشخص واحد ومرة واحدة)${W.emailReady ? '، واللي طلب يتبلّغ هيوصله إيميل' : ''}. نكمّل؟`)) return;
        try {
          const r = await post('/api/v2/admin/waitlist/invite', { count: n });
          fresh = [...r.results.map((x) => x.link), ...fresh].slice(0, 25);
          play('ok'); toast(`✅ اتدعى ${r.invited}${r.emailed ? ` · اتبعت ${r.emailed} إيميل` : ''}`); await load(); draw();
        } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
      });
      v.querySelector('#pause').addEventListener('click', async () => {
        const next = !G.cfg.enabled;
        if (!next && !confirm('إيقاف البوابة هيفتح الموقع لأي حد. متأكد؟')) return;
        try { await post('/api/v2/admin/gate', { ...G.cfg, enabled: next }); play('ok'); toast(next ? '▶️ البوابة اشتغلت' : '⏸️ البوابة وقفت'); await load(); draw(); } catch (e) { toast(`⚠️ ${e.message}`); }
      });
    };
    try { await load(); draw(); } catch (e) { v.innerHTML = `<div class="card">⚠️ ${esc(e.message)}</div>`; }
  };
}
