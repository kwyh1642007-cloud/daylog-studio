#!/usr/bin/env bash
set -euo pipefail

ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
BT="${ANDROID_HOME}/build-tools/34.0.0"
PLATFORM="${ANDROID_HOME}/platforms/android-34/android.jar"

if [ ! -f "$PLATFORM" ] || [ ! -x "$BT/aapt2" ]; then
  echo "Android SDK 34 + build-tools 34.0.0 not found at $ANDROID_HOME"
  exit 1
fi

DIR="$(cd "$(dirname "$0")" && pwd)"
rm -rf "$DIR/build" "$DIR/DaylogStudio.apk"
mkdir -p "$DIR/build/gen" "$DIR/build/obj" "$DIR/build/dex"

"$BT/aapt2" compile --dir "$DIR/res" -o "$DIR/build/res.zip"
"$BT/aapt2" link -I "$PLATFORM" --manifest "$DIR/AndroidManifest.xml" \
  -A "$DIR/assets" -o "$DIR/build/unsigned.apk" \
  --java "$DIR/build/gen" "$DIR/build/res.zip"

javac -source 11 -target 11 -cp "$PLATFORM" -d "$DIR/build/obj" \
  "$DIR/src/com/daylog/studio/MainActivity.java" \
  "$DIR/build/gen/com/daylog/studio/R.java"

"$BT/d8" --lib "$PLATFORM" --output "$DIR/build/dex" \
  "$DIR"/build/obj/com/daylog/studio/*.class

(cd "$DIR/build/dex" && zip -u "$DIR/build/unsigned.apk" classes.dex)
"$BT/zipalign" -f 4 "$DIR/build/unsigned.apk" "$DIR/build/aligned.apk"

KEYSTORE="$DIR/build/debug.keystore"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v -keystore "$KEYSTORE" -storepass android -keypass android \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Daylog Studio,O=Daylog,C=US" >/dev/null 2>&1
fi

"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass pass:android --key-pass pass:android \
  --out "$DIR/DaylogStudio.apk" "$DIR/build/aligned.apk"
echo "BUILT: $DIR/DaylogStudio.apk"
