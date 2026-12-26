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
    var wrap = document.createElement('div'); wrap.className = 'login';
    var card = document.createElement('div'); card.className = 'card ds-login-card'; card.style.margin = 'auto';
    var brand = document.createElement('div'); brand.className = 'ds-login-brand';
    var img = document.createElement('img'); img.src = '/icons/admin-192.png'; img.alt = '';
    var bt = document.createElement('div');
    var b1 = document.createElement('b'); b1.textContent = 'صفقة';
    var s1 = document.createElement('small'); s1.textContent = 'Safqa Hub';
    bt.append(b1, s1); brand.append(img, bt);
    var h2 = document.createElement('h2'); h2.textContent = 'حصلت مشكلة مؤقتة';
    var p1 = document.createElement('p'); p1.className = 'muted'; p1.textContent = 'الصفحة مفتحتش زي ما المفروض — جرّب تاني.';
    var p2 = document.createElement('p'); p2.className = 'muted small'; p2.textContent = 'مفيش حاجة اتمسحت أو اتغيرت.';
    var btn = document.createElement('button'); btn.className = 'btn p'; btn.id = 'bootRetry'; btn.type = 'button'; btn.textContent = '🔁 جرّب تاني';
    btn.onclick = function () { location.reload(); };
    card.append(brand, h2, p1, p2, btn);
    wrap.append(card);
    app.replaceChildren(wrap);
  }, STEP);
})();
