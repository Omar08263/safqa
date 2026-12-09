# Safqa + Safqa Hub Android apps (Trusted Web Activity)

The Android apps ARE the live sites: `app.safqa.mobile` opens https://safqaeg.pages.dev and `app.safqa.hub` opens
https://safqa-admin.pages.dev full screen in Chrome (Trusted Web Activity, android-browser-helper). Every site deploy
shows up in the apps immediately; no app update needed. Google sign-in works (it is Chrome) and stays signed in.

- Flavors `safqa` / `hub` in `app/build.gradle` (package, versionCode/Name, start URL, colours, labels).
- `SplashActivity`: native animated phoenix (176dp on #0A0908, same as the old app), offline screen with auto-retry,
  warms Chrome up; hands off to `SafqaLauncherActivity` whose TWA splash is the same logo at the same size.
- Full-screen (no URL bar) needs `/.well-known/assetlinks.json` on each site listing the package + release-key
  SHA-256 (apps/web/public and apps/admin/public). Without it Chrome shows a URL bar.
- The site detects the app via `?app=android` / `android-app://` referrer -> `<html data-app="android">` (app mode).
- Web push from the site -> app notifications (DelegationService). Share text/links into Safqa -> `/search?q=`.
- Build: `apps/twa/build.sh` (needs the release keystore outside the repo: `~/.safqa/android/`). Output:
  `app/build/outputs/apk/{safqa,hub}/release/*.apk`. Bump versionCode in both flavors for every release.
- Needs Chrome (or another TWA browser) on the phone; otherwise it falls back to a Custom Tab.
