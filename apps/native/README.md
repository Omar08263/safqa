# Safqa Android apps (Capacitor) — صفقة 7.2+ + Safqa Hub 3.x

Real apps, not a browser frame: the **production web builds are bundled in the APK** and served from the app at the
site's own origin (`server.hostname`), so CORS, saved logins and the API behave exactly like the website, pages open
instantly and the last prices show offline.

| Flavor | Package | Bundled web | Served as |
|---|---|---|---|
| `safqa` | `app.safqa.mobile` | `apps/web` production build (+ the live `/demo/snapshot.json`) | https://safqaeg.pages.dev |
| `hub` | `app.safqa.hub` | `apps/admin/public` | https://safqa-admin.pages.dev |

- Same packages + release key as the TWA / Expo apps → installs over them (bump `versionCode` in `android/app/build.gradle`).
- The launcher keeps the TWA component name (`app.safqa.twa.SplashActivity` alias) so the home-screen icon survives the upgrade.
- Files over 2 MB (on-device AI runtime, 4K art) are not bundled; `SafqaWebViewClient` fetches anything not in the APK from the live site.
- Native layer: `packages/brand/native-shell.js` (shared by both web apps, no-op in browsers) + Capacitor plugins
  (App/back button, SplashScreen, Haptics, Share, LocalNotifications) + `SafqaShellPlugin` (system-bar colour, version info).
- No extra API traffic: pull-to-refresh only re-runs the queries on screen; the update check hits GitHub Releases once a day.
- Site links / the Google sign-in return open in the app through App Links (`assetlinks.json` on both sites lists the key).

Build (JDK 21 + Android SDK; the keystore lives outside the repo and is never printed):

    apps/native/build.sh            # both → apps/native/dist/safqa.apk, safqa-hub.apk
    SAFQA_WEBDEBUG=1 apps/native/build.sh safqa   # QA build with WebView debugging (never publish)

Publish: GitHub release `v<version>` (asset `safqa.apk`) and `hub-v<version>` (asset `safqa-hub.apk`), then bump
`APP_VERSION` in `apps/web/src/lib/app-links.ts`. `apps/twa` is the previous (6.0.0 / hub 2.0.0) TWA build, kept for reference.
