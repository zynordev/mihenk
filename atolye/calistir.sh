#!/bin/bash
# Modelin yazdığı tasarımı kapalı ortamda PDF yapar: ağ yok, sunucu dosyaları görünmez, süre/bellek/dosya sınırı var.
# kullanım: calistir.sh <iş klasörü>  (içinde belge.html + bilgi.json; çıktı: cikti.pdf). root ise nobody'ye düşer.
set -u; D=$(realpath "$1"); A=$(dirname "$(realpath "$0")"); D0=()
[ "$(id -u)" = 0 ] && D0=(setpriv --reuid=65534 --regid=65534 --clear-groups --no-new-privs)
exec timeout -k 2 25 "${D0[@]}" \
 prlimit --cpu=20 --as=1500000000 --fsize=15000000 --nofile=128 --core=0 \
 bwrap --unshare-all --die-with-parent --new-session --cap-drop ALL --clearenv \
  --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/bin /bin \
  --ro-bind "$A/venv" "$A/venv" --ro-bind "$A/fontlar" /fontlar --ro-bind "$A/ciz.py" /ciz.py \
  --ro-bind /etc/fonts /etc/fonts --ro-bind-try /etc/ld.so.cache /etc/ld.so.cache \
  --proc /proc --dev /dev --size 60000000 --tmpfs /tmp --bind "$D" /is --chdir /is \
  --setenv HOME /tmp --setenv MPLCONFIGDIR /tmp --setenv LANG C.UTF-8 --setenv PATH /usr/bin \
  "$A/venv/bin/python" -B /ciz.py
