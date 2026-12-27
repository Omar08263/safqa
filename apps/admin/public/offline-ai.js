// Safqa Hub — «🧠 المساعد أوفلاين»: a small open Qwen model that runs INSIDE this browser (lazy-loaded Web Worker, cached weights).
// Works with no internet for: summaries, Q&A over the last Hub snapshot, and drafting commands. Commands drafted offline are
// queued here and executed through the SAME server-side gates (owner session, tool tiers, per-day caps, kill switch,
// approval proposals) once the Hub is online again. It never reads the database itself: it only sees snapshots the Hub
// already fetched (zero extra D1 reads), and it never gets credentials.
import { play } from './asmr.js';

const MODELS = [
  { id: 'onnx-community/Qwen3-0.6B-ONNX', ar: 'Qwen3 0.6B (الافتراضي)', gpuMb: 570, cpuMb: 920, minMem: 2 },
  { id: 'onnx-community/Qwen2.5-0.5B-Instruct', ar: 'Qwen2.5 0.5B (أخف)', gpuMb: 483, cpuMb: 786, minMem: 2 },
  { id: 'onnx-community/Qwen3-1.7B-ONNX', ar: 'Qwen3 1.7B (أقوى — كارت شاشة بس)', gpuMb: 1426, cpuMb: 2147, minMem: 8, gpuOnly: true },
];
const K = { on: 'offai.on', model: 'offai.model', auto: 'offai.autoall', q: 'offai.q.v1', snap: 'offai.snap.v1' };
const IDLE_MS = 5 * 60_000; const HIDDEN_MS = 2 * 60_000; const GEN_TIMEOUT_GPU = 120_000; const GEN_TIMEOUT_CPU = 300_000; const MAX_Q = 30; const TTL = 24 * 3600_000;
const ls = { get: (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } } };
const uid = () => `oq_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// ---------------------------------------------------------------- snapshot of Hub data (what the model may "know")
export function remember(o) {
  if (!o || !o.agents) return;
  const snap = { at: Date.now(), cfg: { kill: o.cfg?.kill, goal: o.cfg?.goal }, plan: o.rt?.plan?.summary || '', paused: o.rt?.pauseWhy || '',
    agents: o.agents.map((a) => ({ id: a.id, ar: a.ar, title: a.title, st: o.rt?.agents?.[a.id]?.status, note: String(o.rt?.agents?.[a.id]?.note || '').slice(0, 140) })),
    proposals: (o.proposals || []).slice(0, 10).map((p) => ({ id: p.id, title: p.title, why: String(p.why || '').slice(0, 120), agent: p.agent })),
    actions: (o.actions || []).slice(0, 12).map((x) => ({ agent: x.agent, tool: x.tool, ok: x.ok, r: String(x.result || '').slice(0, 90), at: x.at })),
    board: (o.board || []).slice(0, 8).map((t) => ({ title: t.title, agent: t.agent, st: t.status })),
    use: { neurons: Math.round(o.use?.neurons || 0), budget: o.neuronBudget, reads: o.use?.reads || 0, readBudget: o.readBudget, queuedNoQuota: o.use?.queuedNoQuota || 0 },
    providers: (o.providers || []).map((p) => ({ label: p.label, req: p.use?.req || 0, cap: p.dailyCap, on: p.enabled })),
    tools: (o.tools || []).map((t) => ({ id: t.id, ar: t.ar, tier: t.tier, desc: String(t.desc || '').slice(0, 110), args: t.args })),
  };
  let s = JSON.stringify(snap);
  if (s.length > 380_000) { snap.actions = []; snap.board = []; s = JSON.stringify(snap); }
  try { localStorage.setItem(K.snap, s); } catch { /* quota: keep the previous snapshot */ }
}
const snapshot = () => ls.get(K.snap);
const AGO = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'دلوقتي' : m < 60 ? `من ${m} دقيقة` : m < 1440 ? `من ${Math.round(m / 60)} ساعة` : `من ${Math.round(m / 1440)} يوم`; };
export function digest(s, max = 2200) {
  if (!s) return '';
  const L = [];
  L.push(`آخر تحديث للبيانات: ${AGO(s.at)}. ${s.cfg?.kill ? 'الفريق متوقف بالكامل (زر الإيقاف).' : 'الفريق شغال.'}${s.paused ? ` ${s.paused}` : ''}`);
  if (s.cfg?.goal) L.push(`هدف الفريق: ${s.cfg.goal}`);
  if (s.plan) L.push(`خطة المدير: ${s.plan}`);
  L.push(`استهلاك النهارده: ${s.use.neurons}/${s.use.budget} نيورون، ${s.use.reads} قراءة من ${s.use.readBudget}. مهام مؤجلة: ${s.use.queuedNoQuota}.`);
  L.push('الوكلاء: ' + s.agents.map((a) => `${a.ar}=${a.st || '?'}${a.note ? ` (${a.note.slice(0, 60)})` : ''}`).join('؛ '));
  L.push(s.proposals.length ? 'مستني موافقة المالك: ' + s.proposals.map((p) => `«${p.title}» — ${p.why}`).join('؛ ') : 'مفيش اقتراحات مستنية.');
  if (s.actions.length) L.push('آخر أفعال: ' + s.actions.slice(0, 8).map((x) => `${x.agent}/${x.tool}${x.ok ? '' : ' (فشل)'}: ${x.r}`).join('؛ '));
  if (s.providers.length) L.push('المزوّدين: ' + s.providers.map((p) => `${p.label} ${p.req}/${p.cap || '∞'}${p.on ? '' : ' (متوقف)'}`).join('؛ '));
  return L.join('\n').slice(0, max);
}
/** Works with NO model (or when it crashed): keyword answers straight from the snapshot. */
export function basicAnswer(q, s) {
  if (!s) return 'مفيش بيانات محفوظة لسه — افتح صفحة «فريق الذكاء الاصطناعي» وانت أونلاين مرة عشان أحفظ نسخة.';
  const t = String(q).toLowerCase();
  if (/اقتراح|موافق|مستني|proposal|pending/.test(t)) return s.proposals.length ? `في ${s.proposals.length} اقتراح مستني موافقتك:\n` + s.proposals.map((p) => `• ${p.title} — ${p.why}`).join('\n') : 'مفيش اقتراحات مستنية.';
  if (/وكيل|وكلاء|حالة|agent|status/.test(t)) return s.agents.map((a) => `• ${a.ar}: ${a.st || '—'}`).join('\n');
  if (/استهلاك|حصة|نيورون|قراء|usage|quota/.test(t)) return `النيورونات ${s.use.neurons}/${s.use.budget} · قراءات القاعدة ${s.use.reads}/${s.use.readBudget} · مهام مؤجلة ${s.use.queuedNoQuota}`;
  if (/آخر|فعل|عمل|action|log/.test(t)) return s.actions.length ? s.actions.slice(0, 8).map((x) => `• ${x.agent} · ${x.tool}${x.ok ? '' : ' ❌'}: ${x.r}`).join('\n') : 'مفيش أفعال محفوظة.';
  return digest(s, 900);
}
// ---------------------------------------------------------------- drafting commands
export function parseCommand(text, tools) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) return { error: 'الموديل ماطلعش أمر مفهوم' };
  let j; try { j = JSON.parse(m[0]); } catch { return { error: 'الأمر طالع غلط الصياغة — جرّب تعيد الصياغة' }; }
  if (!j || !j.tool) return { error: 'مفيش أداة مناسبة للطلب ده' };
  const t = tools.find((x) => x.id === j.tool);
  if (!t) return { error: `الأداة «${String(j.tool).slice(0, 30)}» مش موجودة` };
  const args = j.args && typeof j.args === 'object' && !Array.isArray(j.args) ? j.args : {};
  const clean = {};
  for (const [k, v] of Object.entries(args).slice(0, 8)) {
    if (/^[\w.-]{1,30}$/.test(k) && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || (Array.isArray(v) && v.length <= 12 && v.every((x) => ['string', 'number'].includes(typeof x))))) clean[k] = typeof v === 'string' ? v.slice(0, 500) : v;
  }
  return { tool: t.id, tier: t.tier, ar: t.ar, args: clean };
}
// ---------------------------------------------------------------- queue (executed through the server's gates when online)
export const queue = { get: () => (ls.get(K.q, []) || []).filter((x) => Date.now() - x.at < TTL || x.st === 'done' || x.st === 'failed').slice(-MAX_Q), set: (v) => ls.set(K.q, v.slice(-MAX_Q)) };

export function installOffline({ PAGES, VIEWS, post, esc, toast }) {
  PAGES.splice(3, 0, ['offai', '🧠', 'المساعد أوفلاين']);
  const n = (x) => `<bdi>${Number(x || 0).toLocaleString('en-US')}</bdi>`;
  let worker = null; let wstate = 'off'; let winfo = null; let prog = null; let lastUse = 0; let hiddenAt = 0; let chat = []; let draft = null; let gen = null; let flushing = false;
  let view = null; const ui = () => { if (view?.isConnected) render(view); };

  const unload = (why) => { if (worker) { try { worker.terminate(); } catch { /* gone */ } } worker = null; if (wstate !== 'off') { wstate = 'off'; winfo = null; prog = null; if (why) toast(why); ui(); } };
  setInterval(() => { if (worker && wstate === 'ready' && !gen && Date.now() - lastUse > IDLE_MS) unload('🧠 المساعد اتفرّغ من الذاكرة (مش مستخدم). الملفات لسه محفوظة.'); }, 30_000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); else if (worker && hiddenAt && Date.now() - hiddenAt > HIDDEN_MS && !gen) unload('🧠 اتفرّغ من الذاكرة وانت بعيد'); });

  async function precheck(m) {
    if (!('Worker' in window) || !('WebAssembly' in window)) return 'المتصفح مش بيدعم تشغيل الموديل';
    const mem = navigator.deviceMemory || 4;
    if (mem < m.minMem) return `الجهاز ذاكرته (~${mem}GB) قليلة على الموديل ده — اختار موديل أخف`;
    try { const h = await fetch('/ai/vendor/ort-wasm-simd-threaded.wasm', { method: 'HEAD', signal: AbortSignal.timeout?.(5_000) }); if (!h.ok || !/wasm/.test(h.headers.get('content-type') || '')) return 'ملفات المشغّل مش مرفوعة على الـ Hub (شغّل scripts/vendor-offline-ai.sh قبل النشر)'; } catch { if (!(await cachedRuntime())) return 'ملفات المشغّل مش متاحة أوفلاين لسه — حمّلها وانت أونلاين'; }
    return null;
  }
  const cachedRuntime = async () => { try { return Boolean(await caches.match('/ai/vendor/ort-wasm-simd-threaded.wasm')); } catch { return false; } };
  async function storageRoom(mb) { try { const e = await navigator.storage.estimate(); return (e.quota - e.usage) / 1048576 > mb * 1.4; } catch { return true; } }
  async function modelCached(id) { try { const c = await caches.open('transformers-cache'); const ks = await c.keys(); return ks.some((r) => r.url.includes(id.split('/')[1])); } catch { return false; } }

  async function start() {
    const m = MODELS.find((x) => x.id === ls.get(K.model, MODELS[0].id)) || MODELS[0];
    const bad = await precheck(m);
    if (bad) { wstate = 'error'; prog = { msg: bad }; return ui(); }
    if (!(await modelCached(m.id)) && !navigator.onLine) { wstate = 'error'; prog = { msg: 'الموديل لسه ما اتحمّلش — اتصل بالنت مرة واحدة وحمّله' }; return ui(); }
    if (!(await modelCached(m.id)) && !(await storageRoom(m.cpuMb))) { wstate = 'error'; prog = { msg: `مفيش مساحة تخزين كفاية في المتصفح (محتاج ~${m.cpuMb}MB)` }; return ui(); }
    try { worker = new Worker('/ai/worker.js', { type: 'module' }); } catch { wstate = 'error'; prog = { msg: 'مقدرتش أشغّل الموديل في المتصفح ده' }; return ui(); }
    wstate = 'loading'; prog = { loaded: 0, total: 0 }; ui();
    worker.onerror = (e) => { unload(); wstate = 'error'; prog = { msg: `الموديل وقع: ${String(e.message || '').slice(0, 100)} — اشتغل بالوضع البسيط` }; ui(); };
    worker.onmessage = (e) => {
      const d = e.data;
      if (d.type === 'boot') worker.postMessage({ type: 'load', model: m.id, forceCpu: m.cpuForce });
      else if (d.type === 'progress') { prog = d.done ? null : { loaded: d.loaded, total: d.total }; ui(); }
      else if (d.type === 'ready') { wstate = 'ready'; winfo = d; prog = null; lastUse = Date.now(); play('chime'); ui(); }
      else if (d.type === 'token' && gen) { gen.live = d.text; ui(); }
      else if (d.type === 'done' && gen) { const g = gen; gen = null; clearTimeout(g.t); g.res(d.text); }
      else if (d.type === 'error') { if (gen) { const g = gen; gen = null; clearTimeout(g.t); g.rej(new Error(d.message)); } else { unload(); wstate = 'error'; prog = { msg: d.message }; ui(); } }
    };
  }
  const ask = (messages, maxNew) => new Promise((res, rej) => {
    if (!worker || wstate !== 'ready') return rej(new Error('الموديل مش شغال'));
    if (gen) return rej(new Error('استنى الرد اللي شغال'));
    lastUse = Date.now();
    const t = setTimeout(() => { gen = null; unload('⌛ الموديل اتأخر أوي — اتفرّغ. جرّب تاني أو استخدم الوضع البسيط.'); rej(new Error('timeout')); }, winfo?.device === 'webgpu' ? GEN_TIMEOUT_GPU : GEN_TIMEOUT_CPU);
    gen = { res, rej, t, live: '' };
    worker.postMessage({ type: 'generate', id: uid(), messages, maxNew: winfo?.device === 'webgpu' ? maxNew : Math.min(maxNew, 120) });
  });

  async function answer(q) {
    const s = snapshot();
    chat.push({ r: 'u', t: q });
    if (wstate !== 'ready') { chat.push({ r: 'a', t: basicAnswer(q, s), basic: true }); return ui(); }
    chat.push({ r: 'a', t: '…', pending: true }); ui();
    try {
      const sys = `إنت مساعد لوحة تحكم «صفقة» (موقع عروض مصري). رد بالعامية المصرية في جمل قصيرة. استخدم البيانات دي بس ولو المعلومة مش موجودة قول إنك مش عارف. متخترعش أرقام.\nالبيانات:\n${digest(s)}`;
      const t = await ask([{ role: 'system', content: sys }, { role: 'user', content: `${q} /no_think` }], 220);
      chat[chat.length - 1] = { r: 'a', t: t || basicAnswer(q, s), basic: !t };
    } catch (e) { chat[chat.length - 1] = { r: 'a', t: `${basicAnswer(q, s)}\n\n(الموديل مردّش: ${e.message})`, basic: true }; }
    ui();
  }
  async function makeDraft(q) {
    const s = snapshot();
    if (!s?.tools?.length) { draft = { error: 'مفيش قايمة أدوات محفوظة — افتح «فريق الذكاء الاصطناعي» وانت أونلاين مرة' }; return ui(); }
    if (wstate !== 'ready') { draft = { error: 'صياغة الأوامر محتاجة الموديل شغال — دوس «شغّل المساعد»' }; return ui(); }
    draft = { pending: true }; ui();
    const list = s.tools.map((t) => `- ${t.id} [${t.tier}] ${t.desc} args=${t.args}`).join('\n');
    try {
      const out = await ask([{ role: 'system', content: `Convert the owner's request into ONE JSON command for Safqa. Output ONLY JSON like {"tool":"<id>","args":{...}} using a tool id from this list (args as in the example). If nothing fits output {"tool":null}.\nTools:\n${list}` }, { role: 'user', content: `${q} /no_think` }], 200);
      const p = parseCommand(out, s.tools);
      draft = p.error ? { error: p.error, raw: out } : { ...p, q };
    } catch (e) { draft = { error: `الموديل مردّش: ${e.message}` }; }
    ui();
  }

  // ---- queue execution (same gates, server side)
  async function flush(manual) {
    if (flushing || !navigator.onLine) return;
    const all = queue.get(); const auto = ls.get(K.auto, false);
    const todo = all.filter((x) => x.st === 'queued' && (manual || x.tier === 'read' || auto));
    if (!todo.length) return;
    flushing = true;
    try {
      for (const it of todo) {
        it.st = 'running'; queue.set(all); ui();
        try { const r = await post('/api/v2/hub/org/offline-run', { id: it.id, tool: it.tool, args: it.args, queuedAt: it.at }); it.st = r.ok === false ? 'failed' : 'done'; it.note = String(r.note || '').slice(0, 160); }
        catch (e) { const net = !navigator.onLine || /failed to fetch|network/i.test(String(e.message)); it.st = net ? 'queued' : 'failed'; it.note = String(e.message || '').slice(0, 160); if (net) { queue.set(all); break; } }
        queue.set(all); ui();
      }
      toast('🧠 اتنفّذت الأوامر اللي كانت مستنية');
    } finally { flushing = false; ui(); }
  }
  window.addEventListener('online', () => { setTimeout(() => flush(false), 1500); ui(); });
  window.addEventListener('offline', ui);
  window.__offaiRemember = remember;
  setTimeout(() => flush(false), 4000);

  // ---------------------------------------------------------------- UI
  const pill = (t, c) => `<span class="pill ${c}">${t}</span>`;
  const mb = (b) => `${Math.round((b || 0) / 1048576)}MB`;
  async function storageInfo() { try { const e = await navigator.storage.estimate(); return `${mb(e.usage)} / ${mb(e.quota)}`; } catch { return '—'; } }
  function render(v) {
    const m = MODELS.find((x) => x.id === ls.get(K.model, MODELS[0].id)) || MODELS[0];
    const s = snapshot(); const q = queue.get(); const online = navigator.onLine;
    const pct = prog?.total ? Math.min(100, Math.round((prog.loaded / prog.total) * 100)) : 0;
    const st = { off: pill('مقفول', 'mut'), loading: pill('بيتحمّل…', 'warn'), ready: pill(`شغال (${winfo?.device === 'webgpu' ? 'كارت الشاشة' : 'المعالج'})`, 'ok'), error: pill('مشكلة', 'bad') }[wstate];
    const keep = v.querySelector('#oq')?.value || '';
    v.innerHTML = `
      <div class="card hero" style="padding:18px"><div class="aurora"></div><div style="position:relative">
        <b style="font-size:21px">🧠 المساعد أوفلاين</b>
        <p class="small muted" style="margin:6px 0">موديل Qwen صغير بيشتغل جوه متصفحك — من غير نت ومن غير حصص. بيلخّص ويجاوب من آخر نسخة محفوظة من بيانات الـ Hub ويجهّز أوامر. الأوامر بتستنى في طابور وتتنفّذ لما النت يرجع، وبنفس قيود الموافقات والحدود اليومية.</p>
        <div class="row" style="gap:6px;flex-wrap:wrap">${online ? pill('🌐 أونلاين', 'ok') : pill('✈️ أوفلاين', 'warn')}${st}${wstate === 'ready' && winfo?.device !== 'webgpu' ? pill('🐢 على المعالج: بطيء (~كلمة/ثانية) — كارت الشاشة أسرع بكتير', 'warn') : ''}${s ? pill(`📦 بيانات ${AGO(s.at)}`, 'info') : pill('لسه مفيش بيانات محفوظة', 'warn')}<span class="pill info" id="oqs">💾 …</span></div></div></div>
      <div class="card"><b style="font-size:17px">⚙️ التحكم</b>
        <div class="row" style="gap:10px;flex-wrap:wrap;margin-top:8px;align-items:center">
          <label class="small row" style="gap:6px"><input type="checkbox" id="oon" ${ls.get(K.on, false) ? 'checked' : ''}/> فعّل المساعد</label>
          <select class="input" id="omodel" aria-label="الموديل" style="flex:1 1 220px;min-width:0;max-width:100%">${MODELS.map((x) => `<option value="${esc(x.id)}" ${x.id === m.id ? 'selected' : ''}>${esc(x.ar)} — ${x.gpuMb} ميجا (كارت الشاشة) أو ${x.cpuMb} (معالج)</option>`).join('')}</select>
          ${wstate === 'ready' || wstate === 'loading' ? '<button type="button" class="btn s" id="ounload">⏏️ فرّغ من الذاكرة</button>' : `<button type="button" class="btn s p" id="ostart" ${ls.get(K.on, false) ? '' : 'disabled'}>▶️ شغّل المساعد ${online ? '(هيحمّل أول مرة)' : ''}</button>`}
          <button type="button" class="btn s" id="owipe">🗑️ امسح الموديل المحفوظ</button>
        </div>
        ${wstate === 'loading' ? `<div class="org-meter" style="margin-top:10px" role="progressbar" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div><small class="muted">${prog?.total ? `${mb(prog.loaded)} / ${mb(prog.total)} (${pct}%)` : 'بيجهّز…'} — الملفات بتتحفظ في المتصفح وبعدها بتشتغل أوفلاين.</small>` : ''}
        ${wstate === 'error' ? `<p class="org-note" role="alert">⚠️ ${esc(prog?.msg || 'حصلت مشكلة')} — لسه تقدر تستخدم الوضع البسيط (إجابات من البيانات المحفوظة من غير موديل).</p>` : ''}
        <p class="small muted" style="margin-top:8px">حدود الأمان: بيتفرّغ لوحده بعد 5 دقايق من غير استخدام أو لو بعدت عن الصفحة دقيقتين، الرد أقصاه ~220 توكن (120 على المعالج) وبيتقفل بعد دقيقتين (5 على المعالج)، وبيرفض التحميل لو الذاكرة أو التخزين مش كفاية. مفيش وصول لمفاتيح أو قاعدة البيانات.</p>
      </div>
      <div class="card"><b style="font-size:17px">💬 اسأل</b>
        <div class="offai-chat" aria-live="polite">${chat.map((c) => `<div class="offai-msg ${c.r}"><p>${esc(c.pending && gen?.live ? gen.live : c.t).replace(/\n/g, '<br>')}</p>${c.basic ? '<small class="muted">وضع بسيط (من غير موديل)</small>' : ''}</div>`).join('') || '<p class="small muted">اسأل عن الوكلاء، الاقتراحات المستنية، الاستهلاك… أو دوس «لخّص الوضع».</p>'}</div>
        <form id="oform" class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><input class="input" id="oq" maxlength="300" placeholder="اكتب سؤال أو طلب…" style="flex:1;min-width:200px" value="${esc(keep)}"/><button type="submit" class="btn s p" data-m="ask">اسأل</button><button type="button" class="btn s" data-m="sum">📝 لخّص الوضع</button><button type="button" class="btn s" data-m="cmd">⚡ جهّز أمر</button></form>
        ${draft ? (draft.pending ? '<p class="small muted">⏳ بجهّز الأمر…</p>' : draft.error ? `<p class="org-note" role="alert">⚠️ ${esc(draft.error)}</p>` : `<div class="finding" style="margin-top:8px"><span>⚡</span><div style="flex:1;min-width:0"><b>${esc(draft.ar)} <span dir="ltr" class="mono">${esc(draft.tool)}</span></b> ${pill({ read: 'قراءة', auto: 'ينفّذ', approval: 'بموافقتك' }[draft.tier], draft.tier === 'approval' ? 'warn' : draft.tier === 'auto' ? 'ok' : 'info')}<pre class="org-pre" dir="ltr">${esc(JSON.stringify(draft.args, null, 1))}</pre><small class="muted">راجع الأمر كويس — هو اللي هيتنفّذ بالظبط. ${draft.tier === 'approval' ? 'ده هيعمل اقتراح مستني موافقتك.' : ''}</small></div><div class="col" style="gap:6px"><button type="button" class="btn s p" id="dq">➕ حطه في الطابور</button><button type="button" class="btn s" id="dx">❌ إلغاء</button></div></div>`) : ''}
      </div>
      <div class="card"><div class="row" style="justify-content:space-between;flex-wrap:wrap"><b style="font-size:17px">📥 طابور الأوامر (${n(q.filter((x) => x.st === 'queued').length)} مستني)</b>
        <span class="row" style="gap:10px"><label class="small row" style="gap:6px" title="الأوامر اللي بتغيّر حاجة مش بتتنفّذ لوحدها إلا لو فعّلت ده"><input type="checkbox" id="oauto" ${ls.get(K.auto, false) ? 'checked' : ''}/> نفّذ كل الأوامر تلقائي لما النت يرجع</label><button type="button" class="btn s" id="orun" ${online && q.some((x) => x.st === 'queued') ? '' : 'disabled'}>▶️ نفّذ دلوقتي</button></span></div>
        <p class="small muted">أوامر القراءة بتتنفّذ تلقائي لما النت يرجع. الباقي بيستنى دوسة منك (أو الخيار اللي فوق). كل أمر بيتنفّذ مرة واحدة بس، وبيتلغي بعد 24 ساعة.</p>
        ${q.length ? q.slice().reverse().map((x) => `<div class="finding" data-q="${esc(x.id)}"><span>${{ queued: '🕓', running: '⏳', done: '✅', failed: '❌' }[x.st] || '•'}</span><div style="flex:1;min-width:0"><b dir="ltr" class="mono">${esc(x.tool)}</b> <small class="muted">${esc(x.ar || '')} · ${AGO(x.at)}</small><pre class="org-pre" dir="ltr">${esc(JSON.stringify(x.args))}</pre>${x.note ? `<small class="muted org-res">${esc(x.note)}</small>` : ''}</div>${x.st === 'queued' || x.st === 'failed' ? '<button type="button" class="btn s" data-rm>🗑️</button>' : ''}</div>`).join('') : '<p class="small muted">الطابور فاضي.</p>'}
        ${q.some((x) => x.st === 'done' || x.st === 'failed') ? '<button type="button" class="btn s" id="oclear" style="margin-top:8px">امسح اللي خلص</button>' : ''}
      </div>`;
    storageInfo().then((t) => { const e = v.querySelector('#oqs'); if (e) e.textContent = `💾 تخزين المتصفح ${t}`; });
    bind(v);
  }
  function bind(v) {
    const $ = (s) => v.querySelector(s);
    $('#oon').onchange = (e) => { ls.set(K.on, e.target.checked); if (!e.target.checked) unload(); ui(); };
    $('#omodel').onchange = (e) => { ls.set(K.model, e.target.value); unload(); ui(); };
    const st = $('#ostart'); if (st) st.onclick = () => { play('tap'); start(); };
    const un = $('#ounload'); if (un) un.onclick = () => unload('🧠 اتفرّغ');
    $('#owipe').onclick = async () => { if (!confirm('تمسح ملفات الموديل المحفوظة؟ هتحتاج نت عشان تحمّله تاني.')) return; unload(); await caches.delete('transformers-cache').catch(() => 0); toast('🗑️ اتمسح'); ui(); };
    const ask_ = (mode) => { const t = $('#oq').value.trim(); if (mode === 'sum') return answer('لخّص الوضع الحالي للفريق في 4 نقط قصيرة.'); if (t.length < 2) return toast('اكتب حاجة'); $('#oq').value = ''; mode === 'cmd' ? makeDraft(t) : answer(t); };
    $('#oform').onsubmit = (e) => { e.preventDefault(); ask_('ask'); };
    v.querySelectorAll('[data-m]').forEach((b) => { if (b.type === 'button') b.onclick = () => ask_(b.dataset.m); });
    const dq = $('#dq'); if (dq) dq.onclick = () => { const all = queue.get(); if (all.filter((x) => x.st === 'queued').length >= MAX_Q) return toast('الطابور مليان'); all.push({ id: uid(), at: Date.now(), tool: draft.tool, tier: draft.tier, ar: draft.ar, args: draft.args, st: 'queued' }); queue.set(all); draft = null; play('chime'); toast(navigator.onLine ? '➕ اتضاف' : '➕ اتضاف — هيتنفّذ لما النت يرجع'); ui(); if (navigator.onLine) flush(false); };
    const dx = $('#dx'); if (dx) dx.onclick = () => { draft = null; ui(); };
    $('#oauto').onchange = (e) => { if (e.target.checked && !confirm('الأوامر اللي بتنفّذ حاجة (نشر عروض، إشعارات…) هتتنفّذ لوحدها أول ما النت يرجع. الحساس برضه هيستنى موافقتك. تمام؟')) { e.target.checked = false; return; } ls.set(K.auto, e.target.checked); };
    $('#orun').onclick = () => flush(true);
    v.querySelectorAll('[data-q] [data-rm]').forEach((b) => { b.onclick = () => { const id = b.closest('[data-q]').dataset.q; queue.set(queue.get().filter((x) => x.id !== id)); ui(); }; });
    const cl = $('#oclear'); if (cl) cl.onclick = () => { queue.set(queue.get().filter((x) => x.st === 'queued' || x.st === 'running')); ui(); };
  }
  VIEWS.offai = async (v) => { view = v; render(v); if (ls.get(K.on, false) && wstate === 'off' && navigator.onLine === false) { /* user starts it by hand */ } };
}
