// Safqa Hub -> «⚖️ الحوكمة والمجتمع» — Unified Command & Governance Center
// Controls: Sentinel 30-Rule Engine & SHA-256 Crypto Audit Chain + Permanent Ban Queue,
// Multi-Complaints (CMP-XXXXXX) + SFQ-ID Lookup, Verification Applications, Co-Dev Proposals,
// Live Surprise Inspection Sweeps (INSP-XXXXXX), and Global Broadcast Notifications.
import { play } from './asmr.js';

export function installGovernance({ PAGES, VIEWS, api, post, esc, ago, toast }) {
  const at = PAGES.findIndex((p) => p[0] === 'moderation');
  PAGES.splice(at < 0 ? 1 : at, 0, ['governance', '⚖️', 'الحوكمة والمجتمع']);

  if (!document.querySelector('link[data-gov-css]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = '/governance.css?v=1';
    l.dataset.govCss = '1';
    document.head.append(l);
  }

  let activeTab = 'sentinel';
  const num = (n) => `<bdi class="num">${Number(n ?? 0).toLocaleString('en-US')}</bdi>`;

  VIEWS.governance = async (v) => {
    const loadAll = async () => {
      const [sentinel, hub] = await Promise.all([
        api('/api/v2/admin/security/sentinel').catch((e) => ({ _err: e.message })),
        api('/api/v6/community/governance/hub').catch((e) => ({ _err: e.message })),
      ]);
      renderGov(sentinel, hub);
    };

    const renderGov = (sentinel, hub) => {
      const sentinelErr = Boolean(sentinel?._err);
      const hubErr = Boolean(hub?._err);
      const pendingBans = (sentinel?.pendingPermBans || []).filter((x) => x.status === 'pending' || !x.status);
      const complaints = hub?.complaints || [];
      const openComplaints = complaints.filter((x) => x.status === 'open' || x.status === 'under_review');
      const verifApps = hub?.verificationApplications || [];
      const pendingVerif = verifApps.filter((x) => x.status === 'pending_hub_approval');
      const proposals = hub?.proposals || [];
      const inspections = hub?.inspections || [];
      const chainOk = !sentinelErr && sentinel?.auditChain?.valid === true;

      v.innerHTML = `<div class="gov-wrap">
        <div class="gov-hero">
          <div>
            <h2>⚖️ مركز القيادة والحوكمة الموحّد</h2>
            <p>تحكم لحظي بضغطة واحدة في منظومة الـ 30 قانونًا، سجل التشفير SHA-256، طابور الحظر، الشكاوى المتعددة، التوثيق، التفتيش المفاجئ، والإشعارات الجماعية.</p>
          </div>
          <button type="button" class="btn s" id="govRefresh">🔄 تحديث فوري</button>
        </div>
        ${sentinelErr || hubErr ? `<div class="card" style="border-color:var(--warn)">⚠️ تعذّر تحميل بعض البيانات: ${esc([sentinelErr ? `Sentinel: ${sentinel._err}` : '', hubErr ? `Hub: ${hub._err}` : ''].filter(Boolean).join(' · '))}</div>` : ''}

        <div class="gov-kpis">
          <div class="gov-kpi ${sentinelErr ? 'warn' : 'ok'}">
            <span class="k-val">${sentinelErr ? '—' : num(sentinel?.rulesCount ?? 30)}</span>
            <span class="k-lab">قانون نشط (Sentinel)</span>
          </div>
          <div class="gov-kpi ${sentinelErr ? 'warn' : chainOk ? 'ok' : 'danger'}">
            <span class="k-val">${sentinelErr ? '❔ تعذّر الفحص' : chainOk ? '✅ سليمة' : '⚠️ مراجعة'}</span>
            <span class="k-lab">سلسلة SHA-256 (${num(sentinel?.auditChain?.checked ?? 0)} سجل)</span>
          </div>
          <div class="gov-kpi ${pendingBans.length ? 'danger' : 'ok'}">
            <span class="k-val">${num(pendingBans.length)}</span>
            <span class="k-lab">حظر دائم بانتظار موافقتك</span>
          </div>
          <div class="gov-kpi ${openComplaints.length ? 'warn' : 'ok'}">
            <span class="k-val">${num(openComplaints.length)}</span>
            <span class="k-lab">شكوى مفتوحة (CMP)</span>
          </div>
          <div class="gov-kpi ${pendingVerif.length ? 'warn' : 'ok'}">
            <span class="k-val">${num(pendingVerif.length)}</span>
            <span class="k-lab">طلب توثيق بانتظار الاعتماد</span>
          </div>
        </div>

        <div class="gov-tabs">
          <button type="button" class="gov-tab ${activeTab === 'sentinel' ? 'on' : ''}" data-gtab="sentinel">🛡️ القوانين والحظر (${num(pendingBans.length)})</button>
          <button type="button" class="gov-tab ${activeTab === 'queue' ? 'on' : ''}" data-gtab="queue">⚖️ الشكاوى والتوثيق والمقترحات (${num(openComplaints.length + pendingVerif.length)})</button>
          <button type="button" class="gov-tab ${activeTab === 'inspect' ? 'on' : ''}" data-gtab="inspect">🚨 التفتيش المفاجئ (${num(inspections.length)})</button>
          <button type="button" class="gov-tab ${activeTab === 'broadcast' ? 'on' : ''}" data-gtab="broadcast">📢 إشعار جماعي للجميع</button>
        </div>

        <div id="govPane"></div>
      </div>`;

      v.querySelector('#govRefresh').onclick = () => { play('tap'); loadAll(); };
      v.querySelectorAll('[data-gtab]').forEach((b) => {
        b.onclick = () => {
          play('nav');
          activeTab = b.dataset.gtab;
          renderGov(sentinel, hub);
        };
      });

      const pane = v.querySelector('#govPane');

      if (activeTab === 'sentinel') {
        const recent = sentinel?.recentEvents || [];
        pane.innerHTML = `<div class="grid g2">
          <div class="card">
            <b>🚫 طابور الموافقة على الحظر الدائم (بضغطة واحدة)</b>
            <p class="small muted">لا يتم تنفيذ أي حظر دائم تلقائياً أبداً — القرار النهائي لك وحدك.</p>
            <div class="gov-list">
              ${pendingBans.length ? pendingBans.map((b) => `<div class="gov-item">
                <div class="gov-row">
                  <strong>${esc(b.actorKey || b.id)}</strong>
                  <span class="gov-pill danger">${esc((b.ruleIds || []).join(', ') || b.ruleId || 'ENF')}</span>
                </div>
                <div class="small muted">${esc(b.reasonAr || b.detail || 'مخالفة متكررة')}</div>
                <div class="gov-actions">
                  <button type="button" class="btn d" data-ban-approve="${esc(b.id)}">✅ اعتماد الحظر الدائم</button>
                  <button type="button" class="btn s" data-ban-reject="${esc(b.id)}">↩️ رفض وفك التوصية</button>
                </div>
              </div>`).join('') : '<div class="gov-empty">✅ لا توجد طلبات حظر دائم معلّقة دلوقتي.</div>'}
            </div>
          </div>

          <div class="card">
            <b>🔐 سجل التشفير والتنفيذ اللحظي (SHA-256)</b>
            <p class="small muted">حالة السلسلة: ${chainOk ? '✅ متصلة وموثّقة ضد التلاعب' : '⚠️ تم رصد كسر في السلسلة'}</p>
            <div class="gov-list">
              ${recent.slice(0, 12).map((ev) => `<div class="gov-item">
                <div class="gov-row">
                  <span class="gov-pill gold">${esc(ev.ruleId || 'RULE')}</span>
                  <span class="gov-pill ${ev.action === 'perm_ban_queue' ? 'danger' : 'warn'}">${esc(ev.action || 'enforce')}</span>
                  <span class="small muted">${ev.at ? ago(ev.at) : ''}</span>
                </div>
                <div class="small">${esc(ev.detail || ev.path || '')}</div>
                ${ev.hash ? `<div class="gov-hash">SHA-256: ${esc(String(ev.hash).slice(0, 32))}…</div>` : ''}
              </div>`).join('') || '<div class="gov-empty">لا توجد مخالفات مسجلة مؤخراً — المجتمع نظيف.</div>'}
            </div>
          </div>
        </div>`;

        pane.querySelectorAll('[data-ban-approve]').forEach((btn) => {
          btn.onclick = async () => {
            try {
              await post('/api/v2/admin/security/sentinel/ban-decision', { id: btn.dataset.banApprove, approve: true });
              play('ok'); toast('✅ تم اعتماد الحظر الدائم'); loadAll();
            } catch (e) { play('no'); toast('⚠️ ' + e.message); }
          };
        });
        pane.querySelectorAll('[data-ban-reject]').forEach((btn) => {
          btn.onclick = async () => {
            try {
              await post('/api/v2/admin/security/sentinel/ban-decision', { id: btn.dataset.banReject, approve: false });
              play('ok'); toast('↩️ تم رفض توصية الحظر'); loadAll();
            } catch (e) { play('no'); toast('⚠️ ' + e.message); }
          };
        });
      }

      if (activeTab === 'queue') {
        pane.innerHTML = `<div class="gov-wrap">
          <div class="card">
            <b>🔎 بحث فوري بـ SFQ-ID (سجل الشكاوى المتعددة)</b>
            <div class="gov-form-row" style="margin-top:8px">
              <input id="sfqLookupInput" placeholder="أدخل معرّف صفقة مثل SFQ-7A29C1" />
              <button type="button" class="btn p" id="sfqLookupBtn">🔎 فحص ملف المستخدم</button>
            </div>
            <div id="sfqLookupResult" style="margin-top:10px"></div>
          </div>

          <div class="grid g2">
            <div class="card">
              <b>📋 الشكاوى المتعددة ومحلل الصدق (CMP-XXXXXX)</b>
              <div class="gov-list">
                ${complaints.slice(0, 20).map((c) => {
                  const truth = c.truthAnalysis?.truthScore ?? c.truthScore ?? null;
                  const open = c.status === 'open' || c.status === 'under_review';
                  return `<div class="gov-item">
                    <div class="gov-row">
                      <strong>${esc(c.id)}</strong>
                      <span class="gov-pill gold">${esc(c.category || 'general')}</span>
                      ${truth !== null ? `<span class="gov-pill ${truth >= 65 ? 'ok' : truth >= 40 ? 'warn' : 'danger'}">صدق: ${num(truth)}%</span>` : ''}
                      <span class="gov-pill">${esc(c.status)}</span>
                    </div>
                    <div class="small">الهدف: <strong>${esc(c.targetSafqaId || c.targetId || '—')}</strong> · المُبلّغ: ${esc(c.reporterSafqaId || '—')}</div>
                    <div class="small muted">${esc(c.reason || c.evidenceText || '')}</div>
                    ${c.evidenceHash ? `<div class="gov-hash">دليل SHA-256: ${esc(String(c.evidenceHash).slice(0, 36))}…</div>` : ''}
                    ${open ? `<div class="gov-actions">
                      <button type="button" class="btn p" data-cmp-ok="${esc(c.id)}">✅ تأكيد المخالفة وعقاب</button>
                      <button type="button" class="btn s" data-cmp-no="${esc(c.id)}">✖️ رفض الشكوى</button>
                    </div>` : ''}
                  </div>`;
                }).join('') || '<div class="gov-empty">✅ لا توجد شكاوى في الطابور دلوقتي.</div>'}
              </div>
            </div>

            <div class="card">
              <b>👑 طلبات التوثيق بانتظار الاعتماد</b>
              <div class="gov-list">
                ${verifApps.slice(0, 15).map((a) => `<div class="gov-item">
                  <div class="gov-row">
                    <strong>${esc(a.userName || a.userId)}</strong>
                    <span class="gov-pill gold">${esc(a.type)}</span>
                    <span class="gov-pill">${esc(a.status)}</span>
                  </div>
                  <div class="small muted">${esc(a.note || 'طلب توثيق رسمي')}</div>
                  ${a.status === 'pending_hub_approval' ? `<div class="gov-actions">
                    <button type="button" class="btn p" data-verif-ok="${esc(a.id)}">✅ اعتماد التوثيق</button>
                    <button type="button" class="btn s" data-verif-no="${esc(a.id)}">✖️ رفض</button>
                  </div>` : ''}
                </div>`).join('') || '<div class="gov-empty">لا توجد طلبات توثيق معلّقة.</div>'}
              </div>

              <b style="display:block;margin-top:16px">🧪 مقترحات مختبر التطوير المشترك</b>
              <div class="gov-list">
                ${proposals.slice(0, 12).map((p) => `<div class="gov-item">
                  <div class="gov-row">
                    <strong>${esc(p.title)}</strong>
                    <span class="gov-pill gold">${esc(p.category)}</span>
                    <span class="gov-pill ok">👍 ${num(Array.isArray(p.votes) ? p.votes.length : (p.votes ?? 0))}</span>
                    <span class="gov-pill">${esc(p.status)}</span>
                  </div>
                  <div class="small muted">${esc(p.description || '')} · ${esc(p.authorSafqaId || '')}</div>
                  <div class="gov-actions">
                    <button type="button" class="btn s" data-prop-status="${esc(p.id)}" data-st="planned">📌 مخطط</button>
                    <button type="button" class="btn p" data-prop-status="${esc(p.id)}" data-st="shipped">🚀 تم الإطلاق</button>
                    <button type="button" class="btn s" data-prop-status="${esc(p.id)}" data-st="declined">✖️ رفض</button>
                  </div>
                </div>`).join('') || '<div class="gov-empty">لا توجد مقترحات في المختبر بعد.</div>'}
              </div>
            </div>
          </div>
        </div>`;

        pane.querySelector('#sfqLookupBtn').onclick = async () => {
          const val = (pane.querySelector('#sfqLookupInput').value || '').trim().toUpperCase();
          if (!val) return toast('اكتب معرّف SFQ-ID أولاً');
          try {
            const r = await api('/api/v6/community/complaints/target/' + encodeURIComponent(val));
            const total = (r.tickets || []).length || (r.bucket?.ticketIds || []).length;
            const unique = (r.bucket?.distinctReporterIds || []).length;
            const escLevel = r.bucket?.escalationLevel || 'none';
            pane.querySelector('#sfqLookupResult').innerHTML = `<div class="gov-item">
              <div class="gov-row"><strong>${esc(val)}</strong><span class="gov-pill ${total > 0 ? 'warn' : 'ok'}">إجمالي الشكاوى: ${num(total)}</span><span class="gov-pill">مُبلّغين فريدين: ${num(unique)}</span></div>
              <div class="small muted">حالة التصعيد: ${esc(escLevel)}</div>
            </div>`;
          } catch (e) { toast('⚠️ ' + e.message); }
        };

        pane.querySelectorAll('[data-cmp-ok]').forEach((btn) => {
          btn.onclick = async () => {
            try {
              await post('/api/v6/community/complaints/' + encodeURIComponent(btn.dataset.cmpOk) + '/resolve', { status: 'action_taken', resolutionNoteAr: 'تم تأكيد المخالفة وتطبيق العقوبة من Hub' });
              play('ok'); toast('✅ تم تأكيد الشكوى وتطبيق العقوبة'); loadAll();
            } catch (e) { play('no'); toast('⚠️ ' + e.message); }
          };
        });
        pane.querySelectorAll('[data-cmp-no]').forEach((btn) => {
          btn.onclick = async () => {
            try {
              await post('/api/v6/community/complaints/' + encodeURIComponent(btn.dataset.cmpNo) + '/resolve', { status: 'dismissed', resolutionNoteAr: 'تم رفض الشكوى بعد المراجعة في Hub' });
              play('ok'); toast('تم رفض الشكوى'); loadAll();
            } catch (e) { play('no'); toast('⚠️ ' + e.message); }
          };
        });
        pane.querySelectorAll('[data-verif-ok]').forEach((btn) => {
          btn.onclick = async () => {
            try {
              await post('/api/v6/community/verification/applications/' + encodeURIComponent(btn.dataset.verifOk) + '/decision', { approve: true });
              play('ok'); toast('✅ تم اعتماد التوثيق وإشعار المستخدم'); loadAll();
            } catch (e) { play('no'); toast('⚠️ ' + e.message); }
          };
        });
        pane.querySelectorAll('[data-verif-no]').forEach((btn) => {
          btn.onclick = async () => {
            try {
              await post('/api/v6/community/verification/applications/' + encodeURIComponent(btn.dataset.verifNo) + '/decision', { approve: false });
              play('ok'); toast('تم رفض طلب التوثيق'); loadAll();
            } catch (e) { play('no'); toast('⚠️ ' + e.message); }
          };
        });
        pane.querySelectorAll('[data-prop-status]').forEach((btn) => {
          btn.onclick = async () => {
            try {
              await post('/api/v6/community/proposals/' + encodeURIComponent(btn.dataset.propStatus) + '/status', { status: btn.dataset.st });
              play('ok'); toast('✅ تم تحديث حالة المقترح'); loadAll();
            } catch (e) { play('no'); toast('⚠️ ' + e.message); }
          };
        });
      }

      if (activeTab === 'inspect') {
        pane.innerHTML = `<div class="grid g2">
          <div class="card">
            <b>🚨 تنفيذ تفتيش مفاجئ فوري (INSP-XXXXXX)</b>
            <p class="small muted">افحص أي مستخدم بـ SFQ-ID أو قناة أو الفيد أو الستوري في نفس اللحظة، واحجز أي محتوى مخالف فوراً مع حفظ الدليل بتجزئة SHA-256.</p>
            <form class="gov-form" id="govSweepForm">
              <div class="gov-form-row">
                <select id="sweepType">
                  <option value="feed">📸 فيد الصفقات بالكامل</option>
                  <option value="stories">✨ ستوري الصفقات</option>
                  <option value="channel">📢 قناة محددة (مثل flash)</option>
                  <option value="user">👤 مستخدم محدد (SFQ-ID)</option>
                </select>
                <input id="sweepTarget" placeholder="all أو flash أو SFQ-XXXXXX" value="all" />
              </div>
              <button class="btn p" type="submit">🚨 ابدأ التفتيش المفاجئ الآن</button>
            </form>
            <div id="sweepLiveResult" style="margin-top:12px"></div>
          </div>

          <div class="card">
            <b>📜 أحدث تقارير التفتيش المفاجئ</b>
            <div class="gov-list">
              ${inspections.slice(0, 12).map((rep) => `<div class="gov-item">
                <div class="gov-row">
                  <strong>${esc(rep.id)}</strong>
                  <span class="gov-pill gold">${esc(rep.targetType)}: ${esc(rep.targetId)}</span>
                  <span class="gov-pill ${(rep.violationsFound || 0) > 0 ? 'danger' : 'ok'}">مخالفات: ${num(rep.violationsFound || 0)} / ${num(rep.itemsScanned || 0)}</span>
                </div>
                <div class="small muted">حُجز ${num(rep.itemsQuarantined || 0)} · عوقب ${num(rep.punishmentsExecuted || 0)}${rep.createdAt ? ` · ${ago(rep.createdAt)}` : ''}</div>
              </div>`).join('') || '<div class="gov-empty">لم يتم تشغيل أي تفتيش مفاجئ بعد.</div>'}
            </div>
          </div>
        </div>`;

        pane.querySelector('#govSweepForm').onsubmit = async (e) => {
          e.preventDefault();
          const targetType = pane.querySelector('#sweepType').value;
          const targetId = (pane.querySelector('#sweepTarget').value || '').trim() || 'all';
          try {
            const r = await post('/api/v6/community/inspect/sweep', { targetType, targetId });
            play('ok');
            const rep = r.report || r;
            pane.querySelector('#sweepLiveResult').innerHTML = `<div class="gov-item">
              <div class="gov-row"><strong>${esc(rep.id || 'INSP')}</strong><span class="gov-pill ${(rep.violationsFound || 0) > 0 ? 'danger' : 'ok'}">فُحص: ${num(rep.itemsScanned || 0)} · مخالفات: ${num(rep.violationsFound || 0)}</span></div>
              <div class="small">تم التفتيش الفوري — حُجز ${num(rep.itemsQuarantined || 0)} · نُفّذ ${num(rep.punishmentsExecuted || 0)} عقوبة</div>
            </div>`;
            toast('🚨 تم تنفيذ التفتيش المفاجئ بنجاح');
            await loadAll();
          } catch (err) { play('no'); toast('⚠️ ' + err.message); }
        };
      }

      if (activeTab === 'broadcast') {
        pane.innerHTML = `<div class="card">
          <b>📢 إرسال إشعار جماعي فوري لكل مستخدمي صفقة</b>
          <p class="small muted">يصل فوراً في مركز الإشعارات لجميع المستخدمين (مع احترام تفضيلات المستخدمين ما لم يكن إشعاراً حرجاً من المؤسس).</p>
          <form class="gov-form" id="govBroadcastForm">
            <div class="gov-form-row">
              <select id="bcCat">
                <option value="announcements">📣 إعلان رسمي من المؤسس</option>
                <option value="deals">🔥 عرض فلاش / صفقات</option>
                <option value="rewards">🎁 مكافآت ومسابقات</option>
                <option value="social">👥 تحديثات المجتمع</option>
                <option value="reports">🛡️ تنبيه أمان وقوانين</option>
              </select>
              <input id="bcLink" placeholder="رابط اختياري (مثلاً /community أو /deals)" value="/community" />
            </div>
            <input id="bcTitle" required maxlength="120" placeholder="عنوان الإشعار (مثال: 🔥 عرض فلاش حصري الآن على صفقة!)" />
            <textarea id="bcBody" required maxlength="500" placeholder="نص الإشعار الذي سيصل لكل المستخدمين..."></textarea>
            <label class="small" style="display:flex;align-items:center;gap:8px;cursor:pointer">
              <input type="checkbox" id="bcCritical" style="width:auto;min-height:auto" />
              <span>إشعار مهم وعاجل من المؤسس (يتجاوز ساعات الهدوء)</span>
            </label>
            <button class="btn p" type="submit">📢 إرسال الإشعار للجميع الآن</button>
          </form>
        </div>`;

        pane.querySelector('#govBroadcastForm').onsubmit = async (e) => {
          e.preventDefault();
          const category = pane.querySelector('#bcCat').value;
          const link = (pane.querySelector('#bcLink').value || '').trim() || null;
          const titleAr = (pane.querySelector('#bcTitle').value || '').trim();
          const bodyAr = (pane.querySelector('#bcBody').value || '').trim();
          const critical = pane.querySelector('#bcCritical').checked;
          if (!titleAr || !bodyAr) return toast('اكتب العنوان والنص أولاً');
          try {
            await post('/api/v6/community/notifications/broadcast', { category, titleAr, bodyAr, link, critical });
            play('ok');
            toast('📢 تم إرسال الإشعار الجماعي للجميع بنجاح!');
            pane.querySelector('#bcTitle').value = '';
            pane.querySelector('#bcBody').value = '';
          } catch (err) { play('no'); toast('⚠️ ' + err.message); }
        };
      }
    };

    await loadAll();
  };
}
