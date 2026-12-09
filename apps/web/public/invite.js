// 💌 Named luxury invite: reads /invite/<CODE>, asks the edge for the name + welcome line, opens the envelope.
(function () {
  var API = 'https://safqa-api.safqaeg.workers.dev';
  var code = decodeURIComponent((location.pathname.split('/invite/')[1] || '').split('/')[0] || new URLSearchParams(location.search).get('c') || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  var $ = function (id) { return document.getElementById(id); };
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce) {
    var d = $('dust'), n = innerWidth < 500 ? 14 : 24;
    for (var i = 0; i < n; i++) { var s = document.createElement('i'); s.style.left = (Math.random() * 100) + '%'; s.style.animationDuration = (7 + Math.random() * 8) + 's'; s.style.animationDelay = (-Math.random() * 12) + 's'; d.appendChild(s); }
  }
  function bad() { $('bad').hidden = false; $('cta').hidden = true; }
  function fmt(t) { try { return new Date(t).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return ''; } }
  if (code.length < 6) return bad();
  fetch(API + '/api/v6/invite-card?c=' + encodeURIComponent(code), { credentials: 'omit' }).then(function (r) { return r.json(); }).then(function (j) {
    if (!j || !j.ok || !j.valid) return bad();
    document.title = 'دعوة خاصة لـ ' + j.name + ' — صفقة';
    $('nm').textContent = j.name; $('wl').textContent = j.welcome;
    $('nt').textContent = j.mode === 'perm' ? 'دعوة دائمة باسمك.' : ('الدعوة مؤقتة — شغالة لحد ' + fmt(j.expiresAt) + ' (بتوقيت القاهرة).');
    $('go').href = '/?invite=' + encodeURIComponent(code);
    $('scene').hidden = false; $('hint').hidden = false;
    var env = $('env'), app = $('app'), opened = false;
    function open() { if (opened) return; opened = true; env.classList.add('open'); app.classList.add('ready'); $('hint').hidden = true; }
    env.addEventListener('click', open);
    env.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    setTimeout(open, reduce ? 0 : 1600);
  }).catch(bad);
})();
