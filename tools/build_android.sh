#!/bin/bash
# Builds a signed Android APK without the Android SDK download:
# Godot exports an unsigned APK, then uber-apk-signer (apksig + zipalign) signs it
# with the project's own keystore (tools/release.keystore, created on first run).
set -e
cd "$(dirname "$0")/.."
TOOLS=tools/.cache
mkdir -p $TOOLS build/android
[ -f $TOOLS/uber-apk-signer.jar ] || curl -sSL -o $TOOLS/uber-apk-signer.jar \
  https://github.com/patrickfav/uber-apk-signer/releases/download/v1.3.0/uber-apk-signer-1.3.0.jar
if [ ! -f tools/release.keystore ]; then
  keytool -genkeypair -v -keystore tools/release.keystore -alias equinox -keyalg RSA -keysize 2048 \
    -validity 10000 -storepass equinoxrealms -keypass equinoxrealms -dname "CN=Equinox Realms, O=Equinox Realms, C=US"
fi
sed -i 's/^package\/signed=true/package\/signed=false/' export_presets.cfg
godot --headless --path . --export-release "Android" build/android/EquinoxRealms-unsigned.apk || true
sed -i 's/^package\/signed=false/package\/signed=true/' export_presets.cfg
java -jar $TOOLS/uber-apk-signer.jar -a build/android/EquinoxRealms-unsigned.apk \
  --ks tools/release.keystore --ksAlias equinox --ksPass equinoxrealms --ksKeyPass equinoxrealms \
  -o build/android/ --allowResign
ls -la build/android/
