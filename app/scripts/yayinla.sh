#!/bin/bash
# Derlenmiş APK'yı yayımlar ve uygulamaların okuduğu surum.json'u APK'dan üretir.
# Kullanım: scripts/yayinla.sh "Yenilik 1" "Yenilik 2" ...
set -euo pipefail
APK=${APK:-$(dirname "$0")/../android/app/build/outputs/apk/release/app-release.apk}
KOK=${KOK:-/srv/mihenk-indir}            # surum.json buraya
HEDEF=${HEDEF:-$(find "$KOK" -mindepth 2 -maxdepth 2 -name Mihenk.apk | head -1)}
YEDEK=${YEDEK:-/root}
BT=$(ls -d "${ANDROID_HOME:-/opt/android-sdk}"/build-tools/* | tail -1)
[ $# -ge 1 ] || { echo "En az bir yenilik yazın"; exit 1; }
[ -f "$APK" ] && [ -f "$HEDEF" ] || { echo "APK ya da hedef yok"; exit 1; }
bilgi() { "$BT/aapt2" dump badging "$1" | sed -n "1s/.*versionCode='\([0-9]*\)' versionName='\([^']*\)'.*/\1 \2/p"; }
imza() { "$BT/apksigner" verify --print-certs "$1" | grep -m1 'SHA-256 digest'; }
read -r KOD AD <<<"$(bilgi "$APK")"; read -r EKOD EAD <<<"$(bilgi "$HEDEF")"
[ "$KOD" -gt "$EKOD" ] || { echo "versionCode artmamış ($EKOD -> $KOD)"; exit 1; }
[ "$(imza "$APK")" = "$(imza "$HEDEF")" ] || { echo "İmza farklı: kullanıcılar üstüne kuramaz"; exit 1; }
cp "$HEDEF" "$YEDEK/Mihenk-$EAD-yedek.apk"
ls -t "$YEDEK"/Mihenk-*-yedek.apk | tail -n +3 | xargs -r rm --   # son iki sürüm yeter
cp "$APK" "$HEDEF.yeni" && chmod 644 "$HEDEF.yeni" && mv "$HEDEF.yeni" "$HEDEF"
python3 - "$KOD" "$AD" "$(stat -c %s "$HEDEF")" "$KOK/surum.json" "$@" <<'P'
import json, os, sys
kod, ad, boyut, dosya, *notlar = sys.argv[1:]
json.dump({"versionCode": int(kod), "version": ad, "sizeMb": round(int(boyut) / 1048576), "bytes": int(boyut), "notes": notlar}, open(dosya + ".yeni", "w"), ensure_ascii=False)
os.replace(dosya + ".yeni", dosya)
P
chmod 644 "$KOK/surum.json"; echo "Yayında: $EAD -> $AD ($KOD)"; cat "$KOK/surum.json"; echo
