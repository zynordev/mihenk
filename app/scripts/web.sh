#!/bin/bash
# Tarayıcı sürümünü derler: scripts/web.sh [hedef klasör]. Site, sunucuyla aynı adresten (/api, /llm, /ses) konuşur.
set -euo pipefail; cd "$(dirname "$0")/.."; H=${1:-dist-web}; export PATH=/opt/node22/bin:$PATH
rm -rf "$H.yeni"; npx expo export --platform web --output-dir "$H.yeni"
python3 -I - "$H.yeni/index.html" <<'P'
import re, sys
p = sys.argv[1]; s = open(p, encoding='utf-8').read()
s = s.replace('<html lang="en">', '<html lang="tr">').replace(', shrink-to-fit=no', ', viewport-fit=cover, interactive-widget=resizes-content')
s = re.sub(r'<title>.*?</title>', '''<title>Mihenk: Türkçe yapay zekâ asistanı</title>
    <meta name="description" content="Türkçe yapay zekâ modelleriyle sohbet edin, belge sorun, PDF hazırlatın, sesle konuşun. Ücretsiz, hesap gerekmez.">
    <meta property="og:title" content="Mihenk: Türkçe yapay zekâ asistanı">
    <meta property="og:description" content="Sohbet edin, belge sorun, PDF hazırlatın, sesle konuşun.">
    <meta property="og:image" content="https://mihenkai.com.tr/og.png">
    <meta property="og:url" content="https://mihenkai.com.tr/">
    <link rel="canonical" href="https://mihenkai.com.tr/">
    <meta name="theme-color" content="#F4F3EF" media="(prefers-color-scheme: light)">
    <meta name="theme-color" content="#0B0C0E" media="(prefers-color-scheme: dark)">''', s)
s = re.sub(r'<style id="expo-reset">.*?</style>', lambda m: '<style>' + re.sub(r'\n\s*', '', open('web/stil.css', encoding='utf-8').read()) + '</style>', s, flags=re.S)
s = re.sub(r'<link rel="icon"[^>]*>', '<link rel="icon" href="/simge.svg?v=2" type="image/svg+xml"><link rel="alternate icon" href="/simge-48.png?v=2" type="image/png" sizes="48x48"><link rel="apple-touch-icon" href="/simge-180.png?v=2"><link rel="manifest" href="/site.webmanifest">', s)
s = s.replace('You need to enable JavaScript to run this app.', 'Mihenk’i kullanmak için tarayıcınızda JavaScript açık olmalı.')
open(p, 'w', encoding='utf-8').write(s)
P
cp web/favicon.svg "$H.yeni/simge.svg"; cp web/og.png "$H.yeni/og.png"; cp web/simge-*.png "$H.yeni/"; cp web/simge-48.png "$H.yeni/favicon.ico"
echo '{"name":"Mihenk","short_name":"Mihenk","lang":"tr","start_url":"/","display":"standalone","background_color":"#F4F3F0","theme_color":"#F4F3F0","icons":[{"src":"/simge-192.png","sizes":"192x192","type":"image/png"},{"src":"/simge-512.png","sizes":"512x512","type":"image/png"}]}' > "$H.yeni/site.webmanifest"
cp -r web/cizim "$H.yeni/cizim" # Twemoji çizimleri (CC BY 4.0)
# Yalnız bizim sitelerimiz için: arama sayfaları ve mihenk.gen.tr ana sayfası (adresleri mihenkai.com.tr'yi gösterir)
if [ -n "${MIHENK_SITE:-}" ]; then cp web/robots.txt "$H.yeni/"; python3 -I web/seo.py "$H.yeni"; fi
rm -rf "$H.eski"; [ -d "$H" ] && mv "$H" "$H.eski"; mv "$H.yeni" "$H"; rm -rf "$H.eski"; du -sh "$H"
if [ -n "${MIHENK_SITE:-}" ]; then python3 -I web/gen.py "$H" "$H-gen"; fi
