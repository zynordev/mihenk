#!/usr/bin/env python3
"""mihenk.gen.tr: aynı uygulama, kendi ana sayfa bilgisiyle. Kullanım: gen.py <derlenmiş site> <hedef>
Yalnız ana sayfa bu adrese ait: rehber sayfaları iki adreste de açılır ama asıl adresleri (canonical) mihenkai.com.tr'de kalır."""
import json, os, re, sys
A, B = 'https://mihenkai.com.tr', 'https://mihenk.gen.tr'
T = 'Mihenk: Türkçe Yapay Zeka Asistanı | Çizer, Anlatır'
D = 'Matematik sorusunu yaz, şeklini çizip adım adım çözsün. Grafik çizer, PDF hazırlar, sesli konuşur. Türkçe yapay zekâ; üyelik yok, günlük hakla ücretsiz.'
assert len(T) <= 60 and 140 <= len(D) <= 158, (len(T), len(D))
H, G = sys.argv[1:3]; os.makedirs(G, exist_ok=True)
s = open(f'{H}/index.html', encoding='utf-8').read()
et = re.search(r'<title>(.*?)</title><meta name="description" content="(.*?)">', s)
s = s.replace(et[1], T).replace(et[2], D).replace(A, B)
s = s.replace('"alternateName": ["Mihenk AI", "mihenkai"]', '"alternateName": ["Mihenk Yapay Zeka", "mihenk.gen.tr"]')
s, n = re.subn(r'<h1>Mihenk: Türkçe yapay zekâ</h1><p>.*?</p>', '<h1>Mihenk: soruyu çizip anlatan Türkçe yapay zekâ</h1><p>Üçgeni, çemberi, kesri ve grafiği ölçülü çizer, altında adım adım çözer. Belgeni okur, PDF hazırlar, sesli konuşur.</p>', s, count=1)
assert n == 1 and A not in s
def yaz(ad, m):
    with open(f'{G}/{ad}.yeni', 'w', encoding='utf-8') as f: f.write(m)
    os.replace(f'{G}/{ad}.yeni', f'{G}/{ad}')
yaz('index.html', s)
yaz('robots.txt', open(f'{H}/robots.txt', encoding='utf-8').read().replace(A, B))
gun = re.search(r'<lastmod>(.*?)<', open(f'{H}/sitemap.xml').read())[1]
yaz('sitemap.xml', f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>{B}/</loc><lastmod>{gun}</lastmod></url>\n</urlset>\n')
yaz('llms.txt', open(f'{H}/llms.txt', encoding='utf-8').read().replace(f'({A}/)', f'({B}/)'))
