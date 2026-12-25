#!/bin/bash
# Google Play paketi (.aab): kendini güncelleme ve ön plan hizmeti yok (ikisi de Play'de beyan ya da yasak).
# Siteden inen APK'yı etkilemez. Play aynı sürüm kodunu iki kez almaz: KOD=13 scripts/play-aab.sh
set -euo pipefail; cd "$(dirname "$0")/.."
export PATH=/opt/node22/bin:$PATH ANDROID_HOME=${ANDROID_HOME:-/opt/android-sdk} JAVA_HOME=${JAVA_HOME:-$(ls -d /usr/lib/jvm/*21*|head -1)} EXPO_PUBLIC_MAGAZA=play
M=android/app/src/main/AndroidManifest.xml; Y=$(mktemp); cp "$M" "$Y"
G=android/app/build.gradle; YG=$(mktemp); cp "$G" "$YG"; KOD=${KOD:?Play sürüm kodu gerekli, ör. KOD=12}
B="android/app/build/generated/assets/react android/app/build/generated/assets/createBundleReleaseJsAndAssets android/app/build/generated/sourcemaps android/app/build/intermediates/sourcemaps"
# Paket içindeki JS, mağaza ayarıyla derlenir: önbellekte kalırsa APK'ya da karışırdı
temiz(){ cat "$Y" > "$M"; cat "$YG" > "$G"; rm -f "$Y" "$YG"; rm -rf $B; }
trap temiz EXIT
rm -rf $B
sed -i -E 's/^( *versionCode )[0-9]+/\1'"$KOD"'/' "$G"
python3 -I - "$M" <<'P'
import re, sys
p = sys.argv[1]; s = open(p, encoding='utf-8').read()
yok = ['REQUEST_INSTALL_PACKAGES', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'FOREGROUND_SERVICE_DATA_SYNC']
s = re.sub(r'\s*<uses-permission android:name="android\.permission\.(?:' + '|'.join(yok) + r')"[^>]*/>', '', s)
s = re.sub(r'(<manifest[^>]*>)', lambda m: m[1] + ''.join(f'\n  <uses-permission android:name="android.permission.{x}" tools:node="remove"/>' for x in yok), s, count=1)
s = s.replace('</application>', '  <service android:name="ai.hkyazilim.arkaplan.YanitServisi" tools:node="remove"/>\n  </application>')
s = re.sub(r'\s*<service android:name="expo\.modules\.audio\.service\.AudioControlsService".*?</service>', '', s, flags=re.S)  # kilit ekranı oynatıcısı, kullanılmıyor
open(p, 'w', encoding='utf-8').write(s)
P
(cd android && nice ./gradlew :app:createBundleReleaseJsAndAssets --rerun -q && nice ./gradlew bundleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a,x86_64 -q; ./gradlew --stop >/dev/null)
mkdir -p dist-play; cp android/app/build/outputs/bundle/release/app-release.aab dist-play/mihenk-play.aab; ls -l dist-play/mihenk-play.aab
