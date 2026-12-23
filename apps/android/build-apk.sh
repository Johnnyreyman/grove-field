#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ANDROID_DIR="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_HOME:-$HOME/Android/Sdk}"
BUILD_TOOLS="$SDK/build-tools/35.0.1"
ANDROID_JAR="$SDK/platforms/android-35/android.jar"
AAPT2="$BUILD_TOOLS/aapt2"
D8="$BUILD_TOOLS/d8"
ZIPALIGN="$BUILD_TOOLS/zipalign"
APKSIGNER="$BUILD_TOOLS/apksigner"
WORK="$ANDROID_DIR/build"
KEYSTORE="$ANDROID_DIR/debug.keystore"
OUT="$ROOT/Grove-Field.apk"

if [[ ! -x "$AAPT2" || ! -f "$ANDROID_JAR" ]]; then
  echo "Android SDK platform 35 and build-tools 35.0.1 are required in $SDK" >&2
  exit 1
fi

if [[ ! -f "$ROOT/apps/field/dist/index.html" ]]; then
  echo "Grove Field web build is missing. Run: npm run build -w @grove/field" >&2
  exit 1
fi

rm -rf "$WORK"
mkdir -p "$WORK/compiled" "$WORK/gen" "$WORK/classes" "$WORK/dex" "$WORK/assets" "$ANDROID_DIR/res/mipmap-xxxhdpi"

cp "$ROOT/apps/field/public/icon-192.png" "$ANDROID_DIR/res/mipmap-xxxhdpi/ic_launcher.png"
cp -a "$ROOT/apps/field/dist/." "$WORK/assets/"

"$AAPT2" compile --dir "$ANDROID_DIR/res" -o "$WORK/compiled"
"$AAPT2" link \
  -o "$WORK/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$ANDROID_DIR/AndroidManifest.xml" \
  --min-sdk-version 24 \
  --target-sdk-version 35 \
  --version-code 1 \
  --version-name 1.0.0 \
  --java "$WORK/gen" \
  "$WORK/compiled/"*.flat

javac --release 8 -classpath "$ANDROID_JAR" -d "$WORK/classes" "$ANDROID_DIR/src/dev/grove/field/MainActivity.java"
"$D8" --min-api 24 --output "$WORK/dex" "$WORK/classes/dev/grove/field/"*.class

python3 - "$WORK" <<'PY'
import sys
import zipfile
from pathlib import Path
work = Path(sys.argv[1])
src = work / "unsigned.apk"
dst = work / "repacked.apk"
keep = {"AndroidManifest.xml", "resources.arsc"}
with zipfile.ZipFile(src, "r") as zin, zipfile.ZipFile(dst, "w") as zout:
    for info in zin.infolist():
        name = info.filename
        if name == "classes.dex":
            continue
        if name in keep or name.startswith("res/"):
            zout.writestr(info, zin.read(name))
    dex = (work / "dex" / "classes.dex").read_bytes()
    zout.writestr("classes.dex", dex)
    assets = work / "assets"
    for path in assets.rglob("*"):
        if not path.is_file():
            continue
        rel = path.relative_to(assets).as_posix()
        zout.write(path, "assets/" + rel)
print(dst)
PY

"$ZIPALIGN" -p -f 4 "$WORK/repacked.apk" "$WORK/aligned.apk"

if [[ ! -f "$KEYSTORE" ]]; then
  keytool -genkeypair -keystore "$KEYSTORE" -storepass android -keypass android \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Grove Field Debug,O=Grove,C=US"
fi

"$APKSIGNER" sign --ks "$KEYSTORE" --ks-pass pass:android --key-pass pass:android \
  --ks-key-alias androiddebugkey --out "$OUT" "$WORK/aligned.apk"
mkdir -p "$ROOT/apps/studio/release"
cp "$OUT" "$ROOT/apps/studio/release/Grove-Field.apk" 2>/dev/null || true
cp "$OUT" "$ANDROID_DIR/Grove-Field.apk"
"$APKSIGNER" verify --verbose "$OUT"
ls -lh "$OUT"
