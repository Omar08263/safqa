// Native shell for the Safqa Android apps (Capacitor, apps/native): the same file runs in the site (apps/web) and
// the Hub (apps/admin). In a normal browser it does nothing (no window.Capacitor). Inside the app it adds:
//   back button closes sheets/menus first, then goes back, then «اضغط تاني للخروج»; pull-to-refresh; haptics for
//   navigator.vibrate; the Android share sheet for navigator.share; real Android notifications for the Notification API
//   (so live-deal alerts from the existing WebSocket show as system notifications); system bars that follow the theme;
//   splash hand-off; and a once-a-day update check against GitHub Releases (never our API / database).
(() => {
  const cap = window.Capacitor;
  if (
    !cap ||
    typeof cap.isNativePlatform !== 'function' ||
    !cap.isNativePlatform()
  )
    return;
  const P = (name) => cap.Plugins?.[name];
  const call = (plugin, method, arg) => {
    try {
      const f = P(plugin)?.[method];
      return f
        ? Promise.resolve(f.call(P(plugin), arg)).catch(() => undefined)
        : Promise.resolve(undefined);
    } catch {
      return Promise.resolve(undefined);
    }
  };
  const on = (plugin, event, cb) => {
    try {
      P(plugin)?.addListener?.(event, cb);
    } catch {
      /* plugin missing */
    }
  };
  const root = document.documentElement;
  root.dataset.native = '1';
  const isHub = location.hostname.startsWith('safqa-admin');
  const SN = window.SafqaNative || { refresh: null, version: null };
  window.SafqaNative = SN;

  // ---------- small toast (no innerHTML: the site enforces Trusted Types) ----------
  const toast = (text, action) => {
    document.getElementById('sf-native-toast')?.remove();
    const box = document.createElement('div');
    box.id = 'sf-native-toast';
    box.setAttribute('role', 'status');
    box.style.cssText =
      'position:fixed;z-index:2147483001;left:12px;right:12px;bottom:calc(var(--bottom-bar,0px) + 16px + env(safe-area-inset-bottom));margin:auto;max-width:440px;display:flex;gap:10px;align-items:center;justify-content:space-between;padding:12px 14px;border-radius:16px;background:#14110b;color:#f4ead2;border:1px solid rgba(240,180,41,.35);box-shadow:0 12px 40px rgba(0,0,0,.45);font:600 14px/1.5 system-ui,sans-serif;direction:rtl';
    const t = document.createElement('span');
    t.textContent = text;
    box.appendChild(t);
    if (action) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = action.label;
      b.style.cssText =
        'flex:none;border:0;border-radius:12px;padding:8px 12px;background:#f0b429;color:#1c1915;font:700 13px system-ui,sans-serif';
      b.onclick = () => {
        box.remove();
        action.run();
      };
      box.appendChild(b);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), action ? 12000 : 2200);
  };

  // ---------- haptics: navigator.vibrate -> Android haptic engine ----------
  try {
    navigator.vibrate = (p) => {
      const ms = Array.isArray(p)
        ? p.reduce((a, b) => a + (Number(b) || 0), 0)
        : Number(p) || 0;
      if (ms <= 0) return true;
      if (ms <= 25) call('Haptics', 'impact', { style: 'LIGHT' });
      else if (ms <= 60) call('Haptics', 'impact', { style: 'MEDIUM' });
      else call('Haptics', 'vibrate', { duration: Math.min(ms, 400) });
      return true;
    };
  } catch {
    /* read-only */
  }

  // ---------- share: navigator.share -> Android share sheet ----------
  try {
    navigator.share = (d = {}) =>
      call('Share', 'share', {
        title: d.title,
        text: d.text,
        url: d.url,
        dialogTitle: d.title,
      }).then(() => undefined);
    navigator.canShare = () => true;
  } catch {
    /* read-only */
  }

  // ---------- Notification API -> Android notifications (LocalNotifications) ----------
  const handlers = new Map();
  class NativeNotification {
    static permission = 'default';
    static async requestPermission(cb) {
      const r = await call('LocalNotifications', 'requestPermissions');
      NativeNotification.permission =
        r?.display === 'granted'
          ? 'granted'
          : r?.display === 'denied'
            ? 'denied'
            : 'default';
      cb?.(NativeNotification.permission);
      return NativeNotification.permission;
    }
    constructor(title, opts = {}) {
      this.title = String(title || '');
      this.body = String(opts.body || '');
      this.data = opts.data;
      this.onclick = null;
      this.onclose = null;
      this.id = Math.floor(Math.random() * 2147483000) + 1;
      handlers.set(this.id, this);
      const url = typeof opts.data?.url === 'string' ? opts.data.url : '';
      call('LocalNotifications', 'schedule', {
        notifications: [
          {
            id: this.id,
            title: this.title,
            body: this.body,
            smallIcon: 'ic_notification',
            iconColor: '#F0B429',
            extra: { url },
          },
        ],
      });
    }
    close() {
      call('LocalNotifications', 'cancel', {
        notifications: [{ id: this.id }],
      });
    }
    addEventListener(type, cb) {
      if (type === 'click') this.onclick = cb;
    }
    removeEventListener() {}
  }
  try {
    window.Notification = NativeNotification;
  } catch {
    /* read-only */
  }
  call('LocalNotifications', 'checkPermissions').then((r) => {
    if (r?.display === 'granted' || r?.display === 'denied')
      NativeNotification.permission = r.display;
  });
  on('LocalNotifications', 'localNotificationActionPerformed', (e) => {
    const n = e?.notification;
    const h = n && handlers.get(n.id);
    if (h?.onclick) {
      try {
        h.onclick.call(h, new Event('click'));
        return;
      } catch {
        /* fall through */
      }
    }
    const url = n?.extra?.url;
    if (typeof url === 'string' && url) {
      const safe = url.startsWith('/') && !url.startsWith('//')
        ? url
        : (() => { try { const u = new URL(url); return u.protocol === 'https:' && (u.hostname === 'safqaeg.pages.dev' || u.hostname === 'safqa-admin.pages.dev' || u.hostname === 'github.com') ? u.toString() : null; } catch { return null; } })();
      if (safe) location.assign(safe);
    }
  });

  // ---------- back button: sheets/menus first, then history, then double-press to leave ----------
  const visible = (el) =>
    el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility !== 'hidden';
  const overlays = () =>
    [
      ...document.querySelectorAll(
        '[role="dialog"],[role="alertdialog"],[aria-modal="true"],dialog[open],[role="menu"],.modal.open,.drawer.open,.sheet.open',
      ),
    ].filter(visible);
  let exitArmed = 0;
  on('App', 'backButton', () => {
    const open = overlays();
    if (open.length) {
      const top = open[open.length - 1];
      const ev = {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        bubbles: true,
        cancelable: true,
      };
      (document.activeElement || document.body).dispatchEvent(
        new KeyboardEvent('keydown', ev),
      );
      window.dispatchEvent(new KeyboardEvent('keydown', ev));
      setTimeout(() => {
        if (!top.isConnected || !visible(top)) return;
        const close =
          top.querySelector(
            '[aria-label^="اقفل"],[aria-label*="إغلاق"],[aria-label*="اغلاق"],[aria-label="Close"],[data-close],.close',
          ) || document.querySelector('[aria-expanded="true"]');
        if (close) close.click();
        else if (top.tagName === 'DIALOG') top.close();
      }, 120);
      return;
    }
    const home =
      location.pathname === '/' &&
      (!isHub ||
        !location.hash ||
        location.hash === '#/' ||
        location.hash === '#/overview' ||
        location.hash === '#/hub');
    if (!home) {
      if (history.length > 1) history.back();
      else location.replace('/');
      return;
    }
    if (Date.now() - exitArmed < 2000) {
      call('App', 'exitApp');
      return;
    }
    exitArmed = Date.now();
    toast('دوس رجوع تاني للخروج');
  });

  // ---------- pull-to-refresh ----------
  const ring = document.createElement('div');
  ring.setAttribute('aria-hidden', 'true');
  ring.style.cssText =
    'position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 6px);width:40px;height:40px;margin-left:-20px;border-radius:50%;z-index:2147483000;display:grid;place-items:center;background:#14110b;border:1px solid rgba(240,180,41,.45);box-shadow:0 6px 20px rgba(0,0,0,.35);transform:translateY(-70px);opacity:0;pointer-events:none;transition:transform .2s ease,opacity .2s ease';
  const arrow = document.createElement('div');
  arrow.style.cssText =
    'width:18px;height:18px;border-radius:50%;border:3px solid #f0b429;border-top-color:transparent';
  ring.appendChild(arrow);
  let y0 = -1;
  let x0 = 0;
  let pull = 0;
  let busy = false;
  const scrolledParent = (el) => {
    for (
      let n = el;
      n && n !== document.body && n !== root;
      n = n.parentElement
    ) {
      if (n.scrollTop > 0) return true;
    }
    return false;
  };
  const setRing = (px, spin) => {
    ring.style.transition =
      spin || px === 0 ? 'transform .2s ease,opacity .2s ease' : 'none';
    ring.style.transform = `translateY(${px - 70}px) rotate(${px * 4}deg)`;
    ring.style.opacity = String(Math.min(1, px / 50));
    arrow.style.animation = spin ? 'sfspin .7s linear infinite' : 'none';
  };
  const css = document.createElement('style');
  css.textContent =
    '@keyframes sfspin{to{transform:rotate(360deg)}}html[data-native]{-webkit-tap-highlight-color:transparent}html[data-native] body{overscroll-behavior-y:none}';
  document.head.appendChild(css);
  const doRefresh = async () => {
    busy = true;
    setRing(64, true);
    call('Haptics', 'impact', { style: 'MEDIUM' });
    try {
      if (typeof SN.refresh === 'function')
        await Promise.race([
          SN.refresh(),
          new Promise((r) => setTimeout(r, 8000)),
        ]);
      else {
        location.reload();
        return;
      }
    } catch {
      /* refresh failed: the page keeps its data */
    }
    busy = false;
    setRing(0, false);
  };
  window.addEventListener(
    'touchstart',
    (e) => {
      y0 = -1;
      if (
        busy ||
        e.touches.length !== 1 ||
        window.scrollY > 0 ||
        overlays().length ||
        scrolledParent(e.target)
      )
        return;
      y0 = e.touches[0].clientY;
      x0 = e.touches[0].clientX;
      pull = 0;
    },
    { passive: true },
  );
  window.addEventListener(
    'touchmove',
    (e) => {
      if (y0 < 0 || busy) return;
      const dy = e.touches[0].clientY - y0;
      const dx = Math.abs(e.touches[0].clientX - x0);
      if (dy <= 0 || dx > dy || window.scrollY > 0) {
        if (pull) setRing(0, false);
        pull = 0;
        return;
      }
      const next = Math.min(110, dy * 0.5);
      if (pull < 70 && next >= 70)
        call('Haptics', 'impact', { style: 'LIGHT' });
      pull = next;
      if (!ring.isConnected) document.body.appendChild(ring);
      setRing(pull, false);
    },
    { passive: true },
  );
  window.addEventListener(
    'touchend',
    () => {
      if (y0 < 0 || busy) return;
      y0 = -1;
      if (pull >= 70) doRefresh();
      else setRing(0, false);
      pull = 0;
    },
    { passive: true },
  );

  // ---------- system bars follow the page background (light/dark themes) ----------
  let lastChrome = '';
  const syncChrome = () => {
    const pick = (el) => (el ? getComputedStyle(el).backgroundColor : '');
    let bg = pick(document.body);
    if (!bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')
      bg = pick(root);
    const m = bg.match(/\d+(\.\d+)?/g);
    if (!m || m.length < 3 || (m.length > 3 && Number(m[3]) === 0)) return;
    const [r, g, b] = m.slice(0, 3).map(Number);
    const hex = `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
    const dark = 0.2126 * r + 0.7152 * g + 0.0722 * b < 140;
    if (hex + dark === lastChrome) return;
    lastChrome = hex + dark;
    call('SafqaShell', 'setChrome', { color: hex, dark });
  };
  let chromeTimer = 0;
  const queueChrome = () => {
    clearTimeout(chromeTimer);
    chromeTimer = setTimeout(syncChrome, 60);
  };
  new MutationObserver(queueChrome).observe(root, {
    attributes: true,
    attributeFilter: ['class', 'data-theme', 'style', 'data-design'],
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.(
    'change',
    queueChrome,
  );

  // ---------- splash hand-off: hide once the app has drawn something ----------
  let splashDone = false;
  const hideSplash = () => {
    if (splashDone) return;
    splashDone = true;
    syncChrome();
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        call('SplashScreen', 'hide', { fadeOutDuration: 250 }),
      ),
    );
  };
  const ready = () => {
    const appRoot =
      document.getElementById('root') ||
      document.getElementById('app') ||
      document.body;
    return (
      appRoot &&
      appRoot.children.length > 0 &&
      appRoot.textContent.trim().length > 0
    );
  };
  const watch = () => {
    if (ready()) return hideSplash();
    const mo = new MutationObserver(() => {
      if (ready()) {
        mo.disconnect();
        hideSplash();
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    setTimeout(hideSplash, 3500);
  };
  if (document.body) watch();
  else document.addEventListener('DOMContentLoaded', watch, { once: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') queueChrome();
  });

  // ---------- update check: GitHub Releases, at most once a day ----------
  const newer = (a, b) => {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
    }
    return false;
  };
  const checkUpdate = async () => {
    const info = await call('SafqaShell', 'info');
    if (!info?.versionName) return;
    SN.version = info.versionName;
    root.dataset.appVersion = info.versionName;
    const key = 'safqa.native.updateCheck.v1';
    try {
      const last = JSON.parse(localStorage.getItem(key) || 'null');
      if (last && Date.now() - last.at < 864e5) {
        if (last.tag && newer(last.tag, info.versionName)) offer(last);
        return;
      }
    } catch {
      /* corrupt cache */
    }
    if (!navigator.onLine) return;
    try {
      const r = await fetch(
        'https://api.github.com/repos/Omar08263/safqa/releases?per_page=20',
        { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout?.(10_000) },
      );
      if (!r.ok) return;
      const list = await r.json();
      const prefix = info.releasePrefix;
      const rel = list.find(
        (x) =>
          !x.draft &&
          !x.prerelease &&
          x.tag_name.startsWith(prefix) &&
          /^\d/.test(x.tag_name.slice(prefix.length)),
      );
      const apk = rel?.assets?.find((a) => a.name.endsWith('.apk'));
      const rec = {
        at: Date.now(),
        tag: rel ? rel.tag_name.slice(prefix.length) : '',
        url: apk?.browser_download_url || rel?.html_url || '',
      };
      localStorage.setItem(key, JSON.stringify(rec));
      if (rec.tag && newer(rec.tag, info.versionName)) offer(rec);
    } catch {
      /* offline / rate-limited: try tomorrow */
    }
  };
  const offer = (rec) => {
    if (!rec.url) return;
    try {
      if (sessionStorage.getItem('safqa.native.updateOffered') === rec.tag) return;
      sessionStorage.setItem('safqa.native.updateOffered', rec.tag);
    } catch { /* storage blocked */ }
    toast(`فيه نسخة جديدة من التطبيق (${rec.tag})`, {
      label: 'حدّث',
      run: () => {
        try {
          const u = new URL(rec.url);
          if (u.protocol === 'https:' && (u.hostname === 'github.com' || u.hostname === 'safqaeg.pages.dev' || u.hostname === 'safqa-admin.pages.dev')) {
            window.open(u.toString(), '_blank', 'noopener,noreferrer');
          }
        } catch { /* ignore invalid update URL */ }
      },
    });
  };
  setTimeout(checkUpdate, 6000);
})();
