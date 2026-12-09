#!/bin/bash
# usage: apps/twa/build.sh  — builds both release APKs (safqa + hub) signed with the Safqa release key (kept outside the repo)
set -e
cd "$(dirname "$0")"
export ANDROID_HOME=${ANDROID_HOME:-~/Android/Sdk} JAVA_HOME=${JAVA_HOME:-/workspace/tools/jdk}
export PATH=$JAVA_HOME/bin:$PATH
export SAFQA_KEYSTORE=${SAFQA_KEYSTORE:-$HOME/.safqa/android/safqa.keystore}
export SAFQA_KEYSTORE_PASS="${SAFQA_KEYSTORE_PASS:-$(cat $HOME/.safqa/android/keystore.pass)}"
echo "sdk.dir=$ANDROID_HOME" > local.properties
./gradlew assembleRelease --no-daemon -q
ls -la app/build/outputs/apk/*/release/*.apk
