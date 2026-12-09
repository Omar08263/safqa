// 💌 Named invite: /invite/<CODE> → edge says style (classic | silent), name + line (classic only), validity.
(function () {
  var API = 'https://safqa-api.safqaeg.workers.dev';
  var code = decodeURIComponent((location.pathname.split('/invite/')[1] || '').split('/')[0] || new URLSearchParams(location.search).get('c') || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  var $ = function (id) { return document.getElementById(id); };
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var small = innerWidth < 500;
  if (!reduce) {
    var d = $('dust'), n = small ? 16 : 28;
    for (var i = 0; i < n; i++) { var s = document.createElement('i'); s.style.left = (Math.random() * 100) + '%'; s.style.animationDuration = (7 + Math.random() * 8) + 's'; s.style.animationDelay = (-Math.random() * 12) + 's'; d.appendChild(s); }
  }
  function tiltOn(el) {
    if (reduce) return;
    var set = function (x, y) { el.style.setProperty('--ry', (x * 14).toFixed(2) + 'deg'); el.style.setProperty('--rx', (-y * 10).toFixed(2) + 'deg'); };
    addEventListener('pointermove', function (e) { set(e.clientX / innerWidth - .5, e.clientY / innerHeight - .5); }, { passive: true });
    addEventListener('deviceorientation', function (e) { if (e.gamma != null) set(Math.max(-1, Math.min(1, e.gamma / 30)) / 2, Math.max(-1, Math.min(1, (e.beta - 45) / 30)) / 2); }, { passive: true });
  }
  function sparks(host, k) {
    if (reduce) return;
    for (var i = 0; i < k; i++) { var p = document.createElement('span'); p.className = 'spark'; var a = Math.random() * Math.PI * 2, r = 80 + Math.random() * 140;
      p.style.setProperty('--x', (Math.cos(a) * r).toFixed(0) + 'px'); p.style.setProperty('--y', (Math.sin(a) * r).toFixed(0) + 'px'); p.style.animationDelay = (Math.random() * .25).toFixed(2) + 's';
      host.appendChild(p); setTimeout(function (x) { return function () { x.remove(); }; }(p), 1600); }
  }
  function bad() { $('bad').hidden = false; $('cta').hidden = true; }
  function fmt(t) { try { return new Date(t).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return ''; } }
  if (code.length < 6) return bad();
  fetch(API + '/api/v6/invite-card?c=' + encodeURIComponent(code), { credentials: 'omit' }).then(function (r) { return r.json(); }).then(function (j) {
    if (!j || !j.ok || !j.valid) return bad();
    var go = '/?invite=' + encodeURIComponent(code), app = $('app'), opened = false;
    if (j.style === 'silent') {
      document.body.classList.add('silent'); document.title = '✨';
      var sv = $('sv'), sh = $('shards');
      for (var i = 0; i < (small ? 7 : 11); i++) { var s = document.createElement('i'); s.className = 'shard'; var a = i / (small ? 7 : 11) * Math.PI * 2, r = 120 + (i % 3) * 30;
        s.style.transform = 'translate3d(' + (Math.cos(a) * r).toFixed(0) + 'px,' + (Math.sin(a) * r * .5).toFixed(0) + 'px,' + ((i % 4) * 50 - 90) + 'px) rotateY(' + (i * 33) + 'deg)'; s.style.animationDelay = (-i * .6) + 's'; sh.appendChild(s); }
      var coin = $('coin');
      for (var k = -8; k <= 8; k++) { var e = document.createElement('div'); e.className = 'e'; e.style.transform = 'translateZ(' + k + 'px)'; coin.insertBefore(e, coin.firstChild); }
      $('enter').href = go; sv.hidden = false; tiltOn($('tilt'));
      var openS = function () { if (opened) return; opened = true; sv.classList.add('open'); app.classList.add('ready'); sparks(sv, small ? 18 : 30); };
      sv.addEventListener('click', openS); setTimeout(openS, reduce ? 0 : 2200);
      return;
    }
    document.title = 'دعوة خاصة لـ ' + j.name + ' — صفقة';
    $('nm').textContent = j.name; $('wl').textContent = j.welcome;
    $('nt').textContent = j.mode === 'perm' ? 'دعوة دائمة باسمك.' : ('الدعوة مؤقتة — شغالة لحد ' + fmt(j.expiresAt) + ' (بتوقيت القاهرة).');
    $('go').href = go;
    var scene = $('scene'); scene.hidden = false; $('hint').hidden = false; tiltOn(scene);
    var env = $('env');
    function open() { if (opened) return; opened = true; env.classList.add('open'); app.classList.add('ready'); $('hint').hidden = true; setTimeout(function () { sparks(env, small ? 16 : 26); }, 500); }
    env.addEventListener('click', open);
    env.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    setTimeout(open, reduce ? 0 : 1600);
  }).catch(bad);
})();
