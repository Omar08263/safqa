// Boot watchdog (classic script, loads before the app module): if the app never replaces the
// static boot screen within 12 s (module parse error, hung import, dead boot path), show a
// retry card instead of an eternal «جاري التحميل…». No server-error wording ever reaches the owner.
(function () {
  var LIMIT = 12000, STEP = 500, waited = 0;
  var timer = setInterval(function () {
    var app = document.getElementById('app');
    if (!app) return;
    if (!app.querySelector('.boot')) { clearInterval(timer); return; }
    waited += STEP;
    if (waited < LIMIT) return;
    clearInterval(timer);
    app.innerHTML = '<div class="login"><div class="card ds-login-card" style="margin:auto">'
      + '<div class="ds-login-brand"><img src="/icons/admin-192.png" alt=""><div><b>صفقة</b><small>Safqa Hub</small></div></div>'
      + '<h2>حصلت مشكلة مؤقتة</h2><p class="muted">الصفحة مفتحتش زي ما المفروض — جرّب تاني.</p>'
      + '<p class="muted small">مفيش حاجة اتمسحت أو اتغيرت.</p>'
      + '<button class="btn p" id="bootRetry" type="button">🔁 جرّب تاني</button></div></div>';
    var b = document.getElementById('bootRetry');
    if (b) b.onclick = function () { location.reload(); };
  }, STEP);
})();
