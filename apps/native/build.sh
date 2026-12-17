#!/bin/bash
# Builds both Android apps (Capacitor) with the real web builds bundled inside, signed with the Safqa release key
# (kept outside the repo, never printed). Usage: apps/native/build.sh [all|safqa|hub]   -> apps/native/dist/*.apk
#   SAFQA_WEBDEBUG=1  -> QA build with WebView remote debugging on (never publish those)
set -euo pipefail
cd "$(dirname "$0")"
HERE=$(pwd); ROOT=$(cd ../.. && pwd); WHICH=${1:-all}
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Android/Sdk} JAVA_HOME=${JAVA_HOME:-/workspace/tools/jdk21}
export PATH=$JAVA_HOME/bin:$PATH
export SAFQA_KEYSTORE=${SAFQA_KEYSTORE:-$HOME/.safqa/android/safqa.keystore}
if [ -z "${SAFQA_KEYSTORE_PASS:-}" ] && [ -f "$HOME/.safqa/android/keystore.pass" ]; then SAFQA_KEYSTORE_PASS="$(cat "$HOME/.safqa/android/keystore.pass")"; fi
export SAFQA_KEYSTORE_PASS
DEBUG=${SAFQA_WEBDEBUG:-0}; [ "$DEBUG" = 1 ] && DBG=true || DBG=false
SITE=https://safqaeg.pages.dev
APP=android/app/src
[ -d node_modules/@capacitor/android ] || npm ci --no-audit --no-fund

config() { # flavor appId name host bg
  cat > "$APP/$1/assets/capacitor.config.json" <<EOF
{
  "appId": "$2", "appName": "$3", "webDir": "www",
  "server": { "hostname": "$4", "androidScheme": "https" },
  "appendUserAgent": "SafqaApp/$1",
  "backgroundColor": "$5",
  "android": { "webContentsDebuggingEnabled": $DBG, "resolveServiceWorkerRequests": false },
  "plugins": {
    "SplashScreen": { "launchAutoHide": true, "launchShowDuration": 4000, "launchFadeOutDuration": 250, "backgroundColor": "$5", "showSpinner": false, "androidScaleType": "CENTER" },
    "SystemBars": { "insetsHandling": "native", "style": "DARK" },
    "LocalNotifications": { "smallIcon": "ic_notification", "iconColor": "#F0B429" }
  }
}
EOF
}

# plugin registry (capacitor.plugins.json, capacitor.build.gradle) - the web itself goes into the flavor folders
npx cap sync android >/dev/null
rm -rf "$APP/main/assets/public" "$APP/main/assets/capacitor.config.json"

if [ "$WHICH" != hub ]; then
  WEB=$(mktemp -d)
  ( cd "$ROOT/apps/web" && VITE_DEMO_MODE=static VITE_API_URL= VITE_GOOGLE_CLIENT_ID=${VITE_GOOGLE_CLIENT_ID:-700154178904-k0hi0kp5v19m775u8t1bt6m6mnfhrghc.apps.googleusercontent.com} "$ROOT/node_modules/.bin/vite" build --outDir "$WEB" --emptyOutDir >/dev/null )
  # Files over 2 MB stay on the site (on-device AI model runtime, 4K artwork); the app fetches them only if used.
  find "$WEB" -type f -size +2M -print -delete | sed "s|$WEB|  not bundled (served from the site):|"
  # Real price snapshot from the live site = what the app shows offline / before the API answers (same file the site uses).
  mkdir -p "$WEB/demo" && curl -sf --max-time 60 "$SITE/demo/snapshot.json" -o "$WEB/demo/snapshot.json" || echo "  snapshot: not bundled (offline start will wait for the network)"
  rm -rf "$APP/safqa/assets/public" && mkdir -p "$APP/safqa/assets" && cp -rL "$WEB" "$APP/safqa/assets/public" && rm -rf "$WEB"
  config safqa app.safqa.mobile "صفقة" safqaeg.pages.dev "#0A0908"
fi
if [ "$WHICH" != safqa ]; then
  rm -rf "$APP/hub/assets/public" && mkdir -p "$APP/hub/assets" && cp -rL "$ROOT/apps/admin/public" "$APP/hub/assets/public"
  config hub app.safqa.hub "Safqa Hub" safqa-admin.pages.dev "#0B1220"
fi

echo "sdk.dir=$ANDROID_HOME" > android/local.properties
TASKS=(); [ "$WHICH" != hub ] && TASKS+=(assembleSafqaRelease); [ "$WHICH" != safqa ] && TASKS+=(assembleHubRelease)
( cd android && ./gradlew "${TASKS[@]}" --no-daemon -q --warning-mode=none )
mkdir -p dist
[ "$WHICH" != hub ] && cp android/app/build/outputs/apk/safqa/release/app-safqa-release.apk dist/safqa.apk
[ "$WHICH" != safqa ] && cp android/app/build/outputs/apk/hub/release/app-hub-release.apk dist/safqa-hub.apk
for f in dist/*.apk; do "$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --print-certs "$f" | grep -m1 "SHA-256" | sed "s|^|$f: |"; done
ls -la dist/
