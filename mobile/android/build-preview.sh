#!/bin/sh
# Requires Android platform 35 and Android Build Tools 35, JDK 17/21.
set -eu
cd "$(dirname "$0")"
: "${ANDROID_PLATFORM:?Set ANDROID_PLATFORM to Android platform 35 directory}"
: "${ANDROID_BUILD_TOOLS:?Set ANDROID_BUILD_TOOLS to Android build-tools 35 directory}"
: "${PREVIEW_KEYSTORE:?Set PREVIEW_KEYSTORE to a private test signing key}"
: "${PREVIEW_KEY_PASSWORD:?Set PREVIEW_KEY_PASSWORD}"
OUT="${OUT_DIR:-$(pwd)/build}"
mkdir -p "$OUT/classes" "$OUT/dex"
"$ANDROID_BUILD_TOOLS/aapt" package -f -M AndroidManifest.xml -S res -I "$ANDROID_PLATFORM/android.jar" -F "$OUT/resources.apk"
if command -v javac >/dev/null; then
  javac -source 8 -target 8 -encoding UTF-8 -classpath "$ANDROID_PLATFORM/android.jar" -d "$OUT/classes" src/bo/jacare/central/*.java
else
  : "${ECJ_JAR:?Set ECJ_JAR if javac is not installed}"
  java -jar "$ECJ_JAR" -8 -encoding UTF-8 -bootclasspath "$ANDROID_PLATFORM/android.jar" -classpath "$ANDROID_BUILD_TOOLS/core-lambda-stubs.jar" -d "$OUT/classes" src/bo/jacare/central/*.java
fi
"$ANDROID_BUILD_TOOLS/d8" --min-api 26 --lib "$ANDROID_PLATFORM/android.jar" --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
cp "$OUT/resources.apk" "$OUT/unsigned.apk"
(cd "$OUT/dex"; zip -q "$OUT/unsigned.apk" classes.dex)
"$ANDROID_BUILD_TOOLS/zipalign" -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
"$ANDROID_BUILD_TOOLS/apksigner" sign --ks "$PREVIEW_KEYSTORE" --ks-pass env:PREVIEW_KEY_PASSWORD --key-pass env:PREVIEW_KEY_PASSWORD --out "$OUT/Jacare-Central-Preview.apk" "$OUT/aligned.apk"
"$ANDROID_BUILD_TOOLS/apksigner" verify --verbose --print-certs "$OUT/Jacare-Central-Preview.apk"
