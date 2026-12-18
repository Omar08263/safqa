// 💌 Named invite: /invite/<CODE> → opens envelope immediately, redeems invite directly, and enters Safqa with zero freeze.
(function () {
  var API = 'https://safqa-api.safqaeg.workers.dev';
  var GATE_TOKEN_KEY = 'safqa.gate.v1';
  var GATE_TEMP_KEY = 'safqa.gate.temp.v1';
  var code = decodeURIComponent((location.pathname.split('/invite/')[1] || '').split('/')[0] || new URLSearchParams(location.search).get('c') || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  var $ = function (id) { return document.getElementById(id); };
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var small = innerWidth < 500;
  var redeeming = false;

  if (!reduce) {
    var d = $('dust'), n = small ? 16 : 28;
    for (var i = 0; i < n; i++) {
      var s = document.createElement('i');
      s.style.left = (Math.random() * 100) + '%';
      s.style.animationDuration = (7 + Math.random() * 8) + 's';
      s.style.animationDelay = (-Math.random() * 12) + 's';
      d.appendChild(s);
    }
  }

  function tiltOn(el) {
    if (reduce) return;
    var set = function (x, y) { el.style.setProperty('--ry', (x * 14).toFixed(2) + 'deg'); el.style.setProperty('--rx', (-y * 10).toFixed(2) + 'deg'); };
    addEventListener('pointermove', function (e) { set(e.clientX / innerWidth - .5, e.clientY / innerHeight - .5); }, { passive: true });
  }

  function sparks(host, k) {
    if (reduce) return;
    for (var i = 0; i < k; i++) {
      var p = document.createElement('span');
      p.className = 'spark';
      var a = Math.random() * Math.PI * 2, r = 80 + Math.random() * 140;
      p.style.setProperty('--x', (Math.cos(a) * r).toFixed(0) + 'px');
      p.style.setProperty('--y', (Math.sin(a) * r).toFixed(0) + 'px');
      p.style.animationDelay = (Math.random() * .25).toFixed(2) + 's';
      host.appendChild(p);
      setTimeout(function (x) { return function () { x.remove(); }; }(p), 1600);
    }
  }

  function hideLoading() {
    var l = $('loading');
    if (l) l.hidden = true;
  }

  function bad(title, msg) {
    hideLoading();
    if (title) $('badTitle').textContent = title;
    if (msg) $('badMsg').textContent = msg;
    $('bad').hidden = false;
    $('cta').hidden = true;
    $('scene').hidden = true;
    $('sv').hidden = true;
    $('enter').hidden = true;
  }

  function showErr(msg) {
    var box = $('err');
    var txt = $('errMsg');
    if (txt) txt.textContent = msg || 'مقدرناش نفعّل الدعوة دلوقتي — جرّب تاني.';
    if (box) box.hidden = false;
  }

  function fmt(t) {
    try { return new Date(t).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return ''; }
  }

  function deviceFp() {
    try {
      var k = 'safqa.fp.v1';
      var existing = localStorage.getItem(k);
      if (existing) return existing;
      var raw = [navigator.userAgent, navigator.language, screen.width + 'x' + screen.height, Intl.DateTimeFormat().resolvedOptions().timeZone].join('|');
      var h = 2166136261;
      for (var i = 0; i < raw.length; i++) { h ^= raw.charCodeAt(i); h = Math.imul(h, 16777619); }
      var fp = 'inv_' + (h >>> 0).toString(36);
      localStorage.setItem(k, fp);
      return fp;
    } catch (e) { return 'inv_fallback'; }
  }

  function saveGateToken(token, expiresAt) {
    try {
      localStorage.setItem(GATE_TOKEN_KEY, token);
      if (expiresAt && Number(expiresAt) > Date.now()) {
        localStorage.setItem(GATE_TEMP_KEY, JSON.stringify({ exp: Number(expiresAt), via: 'code' }));
      } else {
        localStorage.removeItem(GATE_TEMP_KEY);
      }
    } catch (e) { /* storage blocked — fallback to /?invite= */ }
  }

  async function postJson(path, body) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, 15000);
    try {
      var res = await fetch(API + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctl.signal,
      });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok) {
        var msg = (data && data.error && data.error.message) || (data && data.message) || ('HTTP ' + res.status);
        var err = new Error(msg);
        err.status = res.status;
        throw err;
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  async function enterSafqa() {
    if (redeeming) return;
    redeeming = true;
    var btn = $('go');
    var enterBtn = $('enter');
    var errBox = $('err');
    if (errBox) errBox.hidden = true;
    if (btn) { btn.disabled = true; btn.textContent = 'جاري فتح البوابة وتفعيل دعوتك…'; }
    if (enterBtn) enterBtn.disabled = true;
    try {
      var r = null;
      try {
        r = await postJson('/api/v6/access/verify', { code: code, fp: deviceFp() });
      } catch (e1) {
        // Fallback to legacy /api/gate/redeem if needed
        if (e1 && (e1.status === 404 || e1.status === 400 || e1.status === 401)) {
          r = await postJson('/api/gate/redeem', { code: code });
        } else {
          throw e1;
        }
      }
      if (!r || !r.token) throw new Error('الدعوة دي مش صالحة أو انتهت صلاحيتها.');
      saveGateToken(r.token, r.expiresAt);
      if (btn) btn.textContent = 'تم تفعيل الدعوة ✓ جاري الدخول…';
      location.assign('/');
    } catch (e) {
      redeeming = false;
      if (btn) { btn.disabled = false; btn.textContent = 'افتح الدعوة وادخل صفقة ✨'; }
      if (enterBtn) enterBtn.disabled = false;
      var m = (e && e.name === 'AbortError')
        ? 'الاتصال أخد وقت طويل — اتأكد من الإنترنت وجرّب تاني.'
        : ((e && e.message) ? e.message : 'مقدرناش نفعّل الدعوة دلوقتي — جرّب تاني.');
      showErr(m);
    }
  }

  if (code.length < 6) return bad();

  var ctl = new AbortController();
  var fetchTimer = setTimeout(function () { ctl.abort(); }, 12000);
  fetch(API + '/api/v6/invite-card?c=' + encodeURIComponent(code), { credentials: 'omit', signal: ctl.signal })
    .then(function (r) { clearTimeout(fetchTimer); return r.json(); })
    .then(function (j) {
      hideLoading();
      if (!j || !j.ok || !j.valid) return bad();
      var app = $('app'), opened = false;
      if (j.style === 'silent') {
        document.body.classList.add('silent'); document.title = '✨';
        var sv = $('sv'), sh = $('shards');
        for (var i = 0; i < (small ? 7 : 11); i++) {
          var s = document.createElement('i'); s.className = 'shard';
          var a = i / (small ? 7 : 11) * Math.PI * 2, r = 120 + (i % 3) * 30;
          s.style.transform = 'translate3d(' + (Math.cos(a) * r).toFixed(0) + 'px,' + (Math.sin(a) * r * .5).toFixed(0) + 'px,' + ((i % 4) * 50 - 90) + 'px) rotateY(' + (i * 33) + 'deg)';
          s.style.animationDelay = (-i * .6) + 's';
          sh.appendChild(s);
        }
        var coin = $('coin');
        for (var k = -8; k <= 8; k++) { var e = document.createElement('div'); e.className = 'e'; e.style.transform = 'translateZ(' + k + 'px)'; coin.insertBefore(e, coin.firstChild); }
        $('enter').hidden = false;
        $('enter').addEventListener('click', enterSafqa);
        sv.hidden = false; tiltOn($('tilt'));
        var openS = function () {
          if (opened) { enterSafqa(); return; }
          opened = true; sv.classList.add('open'); app.classList.add('ready'); sparks(sv, small ? 18 : 30);
        };
        sv.addEventListener('click', openS);
        setTimeout(openS, reduce ? 0 : 900);
        return;
      }
      document.title = 'دعوة خاصة لـ ' + j.name + ' — صفقة';
      $('nm').textContent = j.name;
      $('wl').textContent = j.welcome;
      $('nt').textContent = j.mode === 'perm' ? 'دعوة دائمة باسمك.' : ('الدعوة مؤقتة — شغالة لحد ' + fmt(j.expiresAt) + ' (بتوقيت القاهرة).');
      $('cta').hidden = false;
      $('go').addEventListener('click', enterSafqa);
      $('retryBtn').addEventListener('click', enterSafqa);
      var scene = $('scene'); scene.hidden = false; $('hint').hidden = false; tiltOn(scene);
      var env = $('env');
      function open() {
        if (opened) { enterSafqa(); return; }
        opened = true;
        env.classList.add('open');
        app.classList.add('ready');
        $('hint').hidden = true;
        setTimeout(function () { sparks(env, small ? 16 : 26); }, 350);
      }
      env.addEventListener('click', open);
      env.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
      setTimeout(open, reduce ? 0 : 650);
    })
    .catch(function (err) {
      clearTimeout(fetchTimer);
      bad('تعذّر تحميل الدعوة', (err && err.name === 'AbortError') ? 'الاتصال بطيء — اتأكد من الإنترنت وجرّب تاني.' : 'حصل خطأ في الاتصال — جرّب تاني بعد ثواني.');
    });
})();
