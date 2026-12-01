// Safqa Hub — command layer. Wraps the Hub's api() so that EVERY button gets:
//  • instant feedback (pressed + spinner on the clicked button and a toast, synchronously in the click),
//  • double-submit protection (identical in-flight command is joined, not repeated),
//  • long commands run as background jobs (server answers 202 + job id at once; we poll and show progress),
//  • timeouts + retry-with-backoff for reads, a clear banner when the free D1 quota is spent,
//  • a «الأوامر الشغالة» tray in the header (running / done / failed, with retry).
// It also records real timings in window.__hubPerf for before/after proof.
const LONG = [
  [/^\/api\/v2\/hub\/agents\/all\/run$/, 'تشغيل كل الوكلاء'],
  [/^\/api\/v2\/hub\/agents\/[^/]+\/run$/, 'تشغيل وكيل'],
  [/^\/api\/v2\/hub\/brain\/run$/, 'دورة العقل الرئيسي'],
  [/^\/api\/v2\/hub\/brain\/pending\/[^/]+$/, 'قرار على اقتراح العقل'],
  [/^\/api\/v2\/hub\/brain\/undo\/[^/]+$/, 'تراجع عن إصلاح'],
  [/^\/api\/v2\/hub\/changes\/[^/]+\/apply$/, 'تطبيق تغيير'],
  [/^\/api\/v2\/hub\/changes\/[^/]+\/rollback$/, 'تراجع عن تغيير'],
  [/^\/api\/v2\/hub\/command$/, 'أمر للمساعد'],
  [/^\/api\/v2\/hub\/campaign$/, 'مسودة حملة'],
  [/^\/api\/v2\/hub\/brief$/, 'موجز جديد'],
  [/^\/api\/v2\/hub\/deals-hunt\/feature$/, 'تمييز صيد اليوم'],
  [/^\/api\/v2\/admin\/security\/agents\/run$/, 'وكيل أمان'],
];
const SHORT = [
  [/\/hub\/flags\//, 'حفظ إعداد'], [/\/hub\/agents\/[^/]+$/, 'تعديل وكيل'], [/\/hub\/escalations\//, 'قرار'], [/\/hub\/owner\/autopilot/, 'الطيار الآلي'],
  [/\/hub\/brain\/settings/, 'إعدادات العقل'], [/\/hub\/notify/, 'إرسال إشعار'], [/\/admin\/payments\//, 'مدفوعات'], [/\/admin\/members\//, 'عضو'], [/\/admin\/codes/, 'كود خصم'],
  [/\/v6\/hub\/systems\//, 'نظام'], [/\/admin\/ops/, 'وكيل العمليات'], [/\/hub\/pair/, 'ربط جهاز'], [/\/connections|\/hub\/conn/, 'الربط والمفاتيح'],
];
const labelOf = (path) => (LONG.find(([re]) => re.test(path.split('?')[0])) || SHORT.find(([re]) => re.test(path)) || [0, 'أمر'])[1];
const isLong = (path) => LONG.some(([re]) => re.test(path.split('?')[0]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GET_TIMEOUT = 15_000, POST_TIMEOUT = 30_000, JOB_MAX = 120_000;

const perf = (window.__hubPerf = window.__hubPerf || { calls: [] });
const rec = (o) => { perf.calls.push(o); if (perf.calls.length > 200) perf.calls.shift(); };

let lastBtn = null, lastBtnAt = 0;
document.addEventListener('click', (e) => { const b = e.target.closest?.('button,.btn'); if (b) { lastBtn = b; lastBtnAt = performance.now(); } }, true);

const entries = []; // tray: newest first
let panelOpen = false, onChange = () => {};
const save = () => { try { sessionStorage.setItem('hub.cmd.v1', JSON.stringify(entries.filter((x) => x.status === 'running' && x.jobId).map(({ id, label, path, body, jobId, t0 }) => ({ id, label, path, body, jobId, t0 })))); } catch {} };

function busy(btn, on) {
  if (!btn || !btn.isConnected) return;
  if (on) { btn.dataset.wasDisabled = btn.disabled ? '1' : ''; btn.classList.add('is-busy'); btn.setAttribute('aria-busy', 'true'); btn.disabled = true; }
  else { btn.classList.remove('is-busy'); btn.removeAttribute('aria-busy'); if (!btn.dataset.wasDisabled) btn.disabled = false; delete btn.dataset.wasDisabled; }
}

export function makeApi(raw, { toast, esc }) {
  const inflight = new Map();
  const quota = { shown: false };

  function noteQuota(e) {
    if (e?.code !== 'd1_quota' || quota.shown) return;
    quota.shown = true;
    const now = new Date(), reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
    const mins = Math.max(1, Math.round((reset - now) / 60000));
    const el = document.createElement('div');
    el.id = 'quotaBanner';
    el.innerHTML = `<b>⚠️ حصة قاعدة البيانات المجانية اليومية خلصت.</b> الأوامر والصفحات مش هتشتغل لحد الساعة 2:00 بعد منتصف الليل بتوقيت القاهرة (كمان ${mins >= 60 ? `${Math.floor(mins / 60)} ساعة و${mins % 60} دقيقة` : `${mins} دقيقة`}). مفيش حاجة باظت — هيرجع لوحده.<button class="btn s" type="button">تمام</button>`;
    el.querySelector('button').onclick = () => { el.remove(); setTimeout(() => (quota.shown = false), 600_000); };
    document.body.prepend(el);
  }

  async function read(path, opts) {
    const key = `GET ${path}`;
    if (inflight.has(key) && !opts.signal) return inflight.get(key);
    const run = (async () => {
      let last;
      for (let i = 0; i < 3; i++) {
        const ac = new AbortController(), to = setTimeout(() => ac.abort(), GET_TIMEOUT), t0 = performance.now();
        try {
          const r = await raw(path, { ...opts, signal: ac.signal });
          rec({ m: 'GET', path, ms: Math.round(performance.now() - t0), ok: true, try: i });
          return r;
        } catch (e) {
          last = e.name === 'AbortError' ? Object.assign(new Error('السيرفر اتأخر أكتر من 15 ثانية — جرّب تاني'), { code: 'timeout', status: 0 }) : e;
          rec({ m: 'GET', path, ms: Math.round(performance.now() - t0), ok: false, try: i, code: last.code, status: last.status });
          noteQuota(last);
          const transient = last.code === 'timeout' || last.status === 0 || last.status === undefined || [500, 502, 504].includes(last.status);
          if (!transient || i === 2) break;
          await sleep(400 * 3 ** i);
        } finally { clearTimeout(to); }
      }
      throw last;
    })();
    inflight.set(key, run);
    run.then(() => inflight.delete(key), () => inflight.delete(key));
    return run;
  }

  async function pollJob(entry, jobId) {
    let wait = 350;
    while (performance.now() - entry.p0 < JOB_MAX) {
      await sleep(wait); wait = Math.min(2000, Math.round(wait * 1.5));
      let j;
      try { j = await raw(`/api/v2/hub/jobs/${jobId}`); }
      catch (e) { if (e.status === 404) throw Object.assign(new Error('الأمر اتقطع قبل ما يخلص (الخادم أعاد تشغيل نفسه) — شوف سجل العمليات وجرّب تاني'), { code: 'job_lost' }); noteQuota(e); continue; }
      if (j.progress && j.progress !== entry.progress) { entry.progress = j.progress; onChange(); }
      if (j.status === 'done') return j.result;
      if (j.status === 'failed') throw Object.assign(new Error(j.error?.message || 'فشل الأمر'), { code: j.error?.code, status: j.error?.status });
    }
    throw Object.assign(new Error('الأمر لسه شغال بعد دقيقتين — بص على سجل العمليات'), { code: 'job_slow' });
  }

  function command(path, opts) {
    const key = `${opts.method} ${path} ${opts.body || ''}`;
    if (inflight.has(key)) { toast('⏳ الأمر ده شغال بالفعل — استنى نتيجته'); return inflight.get(key); }
    const btn = lastBtn && performance.now() - lastBtnAt < 400 ? lastBtn : null;
    const label = labelOf(path), long = isLong(path);
    const entry = { id: Math.random().toString(36).slice(2), label, path, body: opts.body, method: opts.method, status: 'running', t0: Date.now(), p0: performance.now() };
    entries.unshift(entry); if (entries.length > 25) entries.pop();
    busy(btn, true);
    toast(`⏳ ${label}…`);           // feedback in the same tick as the click
    entry.tFeedback = Math.round(performance.now() - (btn ? lastBtnAt : entry.p0));
    onChange();
    const run = (async () => {
      try {
        let out;
        if (long) {
          const ac = new AbortController(), to = setTimeout(() => ac.abort(), POST_TIMEOUT);
          let acc;
          try { acc = await raw(`${path}${path.includes('?') ? '&' : '?'}async=1`, { ...opts, signal: ac.signal }); }
          catch (e) { throw e.name === 'AbortError' ? Object.assign(new Error('السيرفر مردّش على طلب الأمر في 30 ثانية — جرّب تاني'), { code: 'timeout' }) : e; }
          finally { clearTimeout(to); }
          entry.tAccept = Math.round(performance.now() - entry.p0);
          if (acc?.accepted && acc.jobId) { entry.jobId = acc.jobId; save(); onChange(); out = await pollJob(entry, acc.jobId); }
          else out = acc;                // old server: plain synchronous answer
        } else {
          const ac = new AbortController(), to = setTimeout(() => ac.abort(), POST_TIMEOUT);
          try { out = await raw(path, { ...opts, signal: ac.signal }); }
          catch (e) { throw e.name === 'AbortError' ? Object.assign(new Error('السيرفر مردّش في 30 ثانية — ممكن الأمر يكون اتنفذ، راجع السجل قبل ما تكرره'), { code: 'timeout' }) : e; }
          finally { clearTimeout(to); }
          entry.tAccept = Math.round(performance.now() - entry.p0);
        }
        entry.status = 'done';
        return out;
      } catch (e) {
        entry.status = 'failed'; entry.error = e.message; noteQuota(e);
        throw e;
      } finally {
        entry.ms = Math.round(performance.now() - entry.p0);
        rec({ m: 'POST', path, long, tFeedbackMs: entry.tFeedback, tAcceptMs: entry.tAccept, totalMs: entry.ms, status: entry.status });
        busy(btn, false); inflight.delete(key); save(); onChange();
      }
    })();
    inflight.set(key, run);
    return run;
  }

  function api(path, opts = {}, retry) {
    const o = { ...opts, method: (opts.method || 'GET').toUpperCase() };
    return o.method === 'GET' ? read(path, o) : command(path, o);
  }

  // ---- tray UI ----
  const fmtMs = (ms) => (ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}ث`);
  function paint() {
    const slot = document.getElementById('cmdSlot'); if (!slot) return;
    const running = entries.filter((x) => x.status === 'running').length, failed = entries.filter((x) => x.status === 'failed').length;
    const btn = slot.querySelector('#cmdBtn');
    if (btn) btn.innerHTML = `${running ? '<span class="spin"></span>' : '🧾'} الأوامر${running ? ` <b class="cmd-n">${running}</b>` : failed ? ` <b class="cmd-n bad">${failed}</b>` : ''}`;
    const panel = slot.querySelector('#cmdPanel'); if (!panel) return;
    panel.classList.toggle('on', panelOpen);
    if (!panelOpen) return;
    panel.innerHTML = `<div class="row"><b>الأوامر الشغالة</b><span class="sp"></span><button class="btn s" data-clear type="button">مسح المنتهي</button></div>` +
      (entries.length ? entries.map((x) => `<div class="cmd-it ${x.status}" data-id="${x.id}"><span class="cmd-ic">${x.status === 'running' ? '<span class="spin"></span>' : x.status === 'done' ? '✅' : '❌'}</span><div class="cmd-tx"><b>${esc(x.label)}</b><small>${x.status === 'running' ? esc(x.progress || (x.jobId ? 'شغّال في الخلفية…' : 'بيتبعت…')) : x.status === 'done' ? `خلص في ${fmtMs(x.ms)}` : esc(x.error || 'فشل')}${x.tAccept != null && x.jobId ? ` · وصل للسيرفر في ${fmtMs(x.tAccept)}` : ''}</small></div>${x.status === 'failed' && x.method ? '<button class="btn s" data-retry type="button">🔁 جرّب تاني</button>' : ''}</div>`).join('') : '<p class="muted small" style="margin:8px 0 0">مفيش أوامر لسه. أي زرار تدوسه هنا هيظهر هنا بحالته.</p>');
    panel.querySelector('[data-clear]').onclick = () => { for (let i = entries.length - 1; i >= 0; i--) if (entries[i].status !== 'running') entries.splice(i, 1); paint(); };
    panel.querySelectorAll('[data-retry]').forEach((b) => (b.onclick = () => { const x = entries.find((y) => y.id === b.closest('[data-id]').dataset.id); if (!x) return; api(x.path, { method: x.method, body: x.body }).then(() => toast(`✅ ${x.label}`), (e) => toast(`⚠️ ${e.message}`)); }));
  }
  onChange = paint;
  document.addEventListener('click', (e) => { if (panelOpen && !e.target.closest?.('#cmdSlot')) { panelOpen = false; paint(); } });

  // resume jobs that were running when the tab reloaded
  try {
    for (const x of JSON.parse(sessionStorage.getItem('hub.cmd.v1') || '[]')) {
      const entry = { ...x, method: 'POST', status: 'running', p0: performance.now() - (Date.now() - x.t0) };
      entries.push(entry);
      pollJob(entry, x.jobId).then(() => { entry.status = 'done'; }, (e) => { entry.status = 'failed'; entry.error = e.message; }).finally(() => { entry.ms = Math.round(performance.now() - entry.p0); save(); paint(); });
    }
  } catch {}

  return {
    api,
    slotHtml: () => '<span id="cmdSlot" class="cmd-slot"><button class="btn s" id="cmdBtn" type="button" aria-haspopup="dialog">🧾 الأوامر</button><div id="cmdPanel" class="cmd-panel" role="dialog" aria-label="الأوامر الشغالة"></div></span>',
    mount() { const b = document.getElementById('cmdBtn'); if (b) b.onclick = (e) => { e.stopPropagation(); panelOpen = !panelOpen; paint(); }; paint(); },
  };
}
