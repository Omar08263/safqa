// Safqa Hub → «🔐 البوابة»: kill switch, AI provider, caps, persona, stats, invite codes.
import { play } from './asmr.js';

export function installGate({ PAGES, VIEWS, api, post, esc, toast }) {
  const at = PAGES.findIndex((p) => p[0] === 'connections');
  PAGES.splice(at < 0 ? PAGES.length : at + 1, 0, ['gate', '🔐', 'البوابة']);
  const num = (n) => `<bdi class="num">${Number(n ?? 0).toLocaleString('en-US')}</bdi>`;
  const when = (t) => { try { return new Date(t).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }); } catch { return ''; } };
  const PROVIDERS = [
    { id: 'auto', ar: 'تلقائي', hint: 'DeepSeek الأول، بعدين Workers AI المجاني، وبعدين القواعد المحلية' },
    { id: 'deepseek', ar: 'DeepSeek', hint: 'الربط اللي في «الربط والمفاتيح». لو وصل حده أو فشل، بنرجع تلقائي للاحتياطي' },
    { id: 'workers', ar: 'Workers AI (مجاني)', hint: 'ذكاء Cloudflare المدمج، من غير رصيد مدفوع' },
  ];

  VIEWS.gate = async (v) => {
    let S = await api('/api/v2/admin/gate');
    let fresh = [];
    const val = (name, def) => {
      const el = v.querySelector(`[name="${name}"]`);
      if (!el) return def;
      if (el.type === 'checkbox' || el.type === 'radio') return el.value;
      return el.value;
    };
    const cfgFromForm = () => ({
      enabled: S.cfg.enabled,
      provider: v.querySelector('input[name="provider"]:checked')?.value || S.cfg.provider,
      deepseekCap: Number(val('deepseekCap', S.cfg.deepseekCap)),
      dailyCap: Number(val('dailyCap', S.cfg.dailyCap)),
      passScore: Number(val('passScore', S.cfg.passScore)),
      needWins: Number(val('needWins', S.cfg.needWins)),
      codeTtlHours: Number(val('codeTtlHours', S.cfg.codeTtlHours)),
      persona: v.querySelector('#persona')?.value ?? S.cfg.persona,
    });
    const save = async (patch) => {
      try {
        const r = await post('/api/v2/admin/gate', { ...cfgFromForm(), ...patch });
        S.cfg = r.cfg; S.enabled = r.enabled;
        play('ok'); toast('✅ الإعدادات اتسجلت');
        S = await api('/api/v2/admin/gate');
        draw();
      } catch (e) { play('no'); toast(`⚠️ ${e.message}`); }
    };
    const draw = () => {
      const c = S.cfg, d = S.deepseek || {}, st = S.stats || { today: {}, days: [] };
      const today = st.today || { chats: 0, wins: 0, minted: 0, redeemed: 0, ai: {}, fallbacks: 0 };
      const days = st.days || [];
      const dsBar = c.deepseekCap ? Math.min(100, Math.round((d.used ?? 0) / c.deepseekCap * 100)) : 0;
      v.innerHTML = `
        <div class="card">
          <div class="row" style="gap:12px;align-items:center">
            <div class="col" style="gap:2px;flex:1;min-width:220px"><b>🔐 بوابة الدعوة ${c.enabled ? '<span class="pill ok">شغّالة</span>' : '<span class="pill bad">مقفولة (الموقع مفتوح للكل)</span>'}</b><span class="small muted">لما تتقفل، الموقع يفتح لأي حد فورًا. الحسابات المسجّلة والـ Hub مستثنيين دايمًا. التغيير بياخد لحد دقيقة.</span></div>
            <button class="switch ${c.enabled ? 'on' : ''}" id="gt" aria-label="تشغيل البوابة"></button>
          </div>
        </div>

        <div class="card">
          <h3 class="cn-h2">🧠 مصدر الذكاء</h3>
          <div class="col" style="gap:8px">${PROVIDERS.map((p) => `<label class="cn-chip" style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;text-align:right"><input type="radio" name="provider" value="${p.id}" ${c.provider === p.id ? 'checked' : ''}><span><b>${esc(p.ar)}</b><br><span class="small muted">${esc(p.hint)}</span></span></label>`).join('')}</div>
          <div class="card" style="margin:12px 0 0;background:rgba(0,0,0,.12)">
            ${d.linked ? `<div class="row" style="gap:8px;flex-wrap:wrap"><span class="pill ok">🐋 مربوط: ${esc(d.name)}</span><span class="pill mut" dir="ltr">${esc(d.host || '')}</span><span class="pill mut" dir="ltr">${esc(d.model || '')}</span></div>
              <p class="small muted" style="margin:8px 0 4px">استهلاك DeepSeek النهارده من حد البوابة (مش المفتاح نفسه): <b>${num(d.used)}</b> من <b>${num(c.deepseekCap)}</b>${d.connCap ? ` · وحد الربط نفسه <b>${num(d.connUsed)}</b> من <b>${num(d.connCap)}</b>` : ''}. لما الحد يوصل، بنحوّل تلقائي من غير ما نوقف البوابة.</p>
              <div style="height:8px;border-radius:99px;background:rgba(230,186,86,.15);overflow:hidden"><div style="height:100%;width:${dsBar}%;background:linear-gradient(90deg,#e6ba56,#f5d98a)"></div></div>`
              : `<p class="small muted">مفيش ربط DeepSeek متفعّل لسه. زود مفتاح في «الربط والمفاتيح» (النوع DeepSeek أو متوافق مع OpenAI باسم DeepSeek). الرابط الرسمي: <bdi dir="ltr">api.deepseek.com</bdi>.</p>`}
            <label class="small muted" style="display:block;margin-top:12px">الحد اليومي لطلبات DeepSeek من البوابة
              <input class="gt-in" type="number" name="deepseekCap" min="1" max="100000" value="${esc(String(c.deepseekCap))}" style="width:120px;margin-inline-start:8px">
            </label>
          </div>
        </div>

        <div class="card">
          <h3 class="cn-h2">⚙️ قواعد الاقتناع والكود</h3>
          <div class="row" style="gap:16px;flex-wrap:wrap">
            <label class="col small muted">رسايل لكل شبكة في اليوم<input class="gt-in" type="number" name="dailyCap" min="1" max="50" value="${esc(String(c.dailyCap))}"></label>
            <label class="col small muted">حد الحكم (5 أسهل — 9 أصعب)<input class="gt-in" type="number" name="passScore" min="5" max="9" value="${esc(String(c.passScore))}"></label>
            <label class="col small muted">مرات الاقتناع قبل الكود<input class="gt-in" type="number" name="needWins" min="1" max="5" value="${esc(String(c.needWins))}"></label>
            <label class="col small muted">صلاحية كود الزائر (بالساعات)<input class="gt-in" type="number" name="codeTtlHours" min="1" max="168" value="${esc(String(c.codeTtlHours))}"></label>
          </div>
        </div>

        <div class="card">
          <h3 class="cn-h2">🗣️ شخصية الحارس</h3>
          <p class="small muted">التعليمات دي بتتشاف فوق قواعد الأمان الثابتة (مفيش كود، ومفيش تحايل). امسح وارجع للافتراضي في أي وقت.</p>
          <textarea id="persona" rows="7" style="width:100%;min-height:140px;padding:10px;border-radius:12px;font:inherit;background:rgba(0,0,0,.35);color:inherit;border:1px solid rgba(230,186,86,.3)">${esc(c.persona || S.personaDefault || '')}</textarea>
          <div class="row" style="margin-top:8px"><button class="btn" id="resetp">↩️ رجّع الافتراضي</button><span class="sp"></span><button class="btn p" id="save">💾 احفظ الإعدادات</button></div>
        </div>

        <div class="card">
          <h3 class="cn-h2">📊 إحصائيات</h3>
          <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:10px">
            <span class="pill">محادثات النهارده ${num(today.chats)}</span>
            <span class="pill">اقتناع ${num(today.wins)}</span>
            <span class="pill">أكواد اتعملت ${num(today.minted)}</span>
            <span class="pill">أكواد استُخدمت ${num(today.redeemed)}</span>
            <span class="pill mut">DeepSeek ${num(today.ai?.deepseek)}</span>
            <span class="pill mut">Workers ${num(today.ai?.workers)}</span>
            <span class="pill mut">محلي ${num(today.ai?.local)}</span>
            <span class="pill mut">تحويل احتياطي ${num(today.fallbacks)}</span>
          </div>
          <div style="overflow:auto"><table class="table" style="width:100%;font-size:.9rem;border-collapse:collapse">
            <thead><tr>${['اليوم','محادثات','اقتناع','أكواد','استخدام','DeepSeek','Workers','محلي','احتياطي'].map((h) => `<th style="text-align:right;padding:6px 8px;border-bottom:1px solid rgba(230,186,86,.25)">${h}</th>`).join('')}</tr></thead>
            <tbody>${days.map((r) => `<tr><td style="padding:6px 8px">${esc(r.day)}</td>${[r.chats,r.wins,r.minted,r.redeemed,r.ai?.deepseek,r.ai?.workers,r.ai?.local,r.fallbacks].map((n) => `<td style="padding:6px 8px">${num(n)}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="9" class="muted">لسه مفيش بيانات</td></tr>'}</tbody>
          </table></div>
          <p class="small muted">الأرقام من منتصف الليل بتوقيت القاهرة. «احتياطي» = التحويل من DeepSeek أو Workers للقواعد المحلية أو للمزوّد التالي.</p>
        </div>

        <div class="card">
          <h3 class="cn-h2">🎟️ أكواد الدعوة</h3>
          <p class="small muted">كود المالك صالح 30 يوم، وكود الزائر حسب الإعداد فوق. والدخول بأي كود مؤقت حسب «مدة الدخول» في صفحة 🚪 الدخول والدعوات. الكود الكامل بيظهر مرة واحدة بس لما تعمله، وبعدها في القائمة يظهر مختصَر.</p>
          <div class="row"><button class="btn p" id="mk">➕ اعمل كود</button><button class="btn" id="mk5">5 أكواد</button></div>
          ${fresh.length ? `<pre dir="ltr" style="margin-top:10px;user-select:all;white-space:pre-wrap;padding:10px;border-radius:12px;background:rgba(230,186,86,.12)">${esc(fresh.join('\n'))}</pre>` : ''}
          <div style="margin-top:12px">${(S.codes || []).length ? S.codes.map((x) => `<div class="row" style="gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.06)"><code dir="ltr">${esc(x.prefix)}</code><span class="pill mut">${x.src === 'owner' ? 'منك' : 'من الحارس'}</span><span class="small muted">باقي ${num(x.hoursLeft)} ساعة</span><span class="sp"></span><button class="btn" data-revoke="${esc(x.id)}">إلغاء</button></div>`).join('') : '<p class="small muted">مفيش أكواد نشطة دلوقتي.</p>'}</div>
        </div>`;
      v.querySelector('#gt').onclick = () => save({ enabled: !c.enabled });
      v.querySelector('#save').onclick = () => save({});
      v.querySelector('#resetp').onclick = () => { v.querySelector('#persona').value = S.personaDefault || ''; play('ok'); };
      const mk = (n) => async () => { try { const r = await post('/api/v2/admin/gate/codes', { count: n }); fresh = r.codes; play('ok'); S = await api('/api/v2/admin/gate'); draw(); } catch (e) { toast(`⚠️ ${e.message}`); } };
      v.querySelector('#mk').onclick = mk(1); v.querySelector('#mk5').onclick = mk(5);
      v.querySelectorAll('[data-revoke]').forEach((btn) => {
        btn.onclick = async () => {
          if (!confirm('تلغي الكود ده؟ مش هينفع يتستخدم بعد كده.')) return;
          try { await post('/api/v2/admin/gate/codes/revoke', { id: btn.getAttribute('data-revoke') }); play('ok'); toast('اتلغى'); S = await api('/api/v2/admin/gate'); draw(); } catch (e) { toast(`⚠️ ${e.message}`); }
        };
      });
    };
    draw();
  };
}
