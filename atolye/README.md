# Atölye: modelin tasarladığı belgeyi PDF yapar

Dil modeli belgeyi HTML ve CSS ile tasarlar; bu servis onu WeasyPrint ile A4 PDF'e çevirir. `pdf/` servisi buraya
iletir, çizilemezse sade Typst düzenine düşer.

- Çizim `bwrap` ile kurulan kapalı ortamda yapılır: ağ yok, sunucu dosyaları görünmez; süre, bellek ve dosya boyutu sınırlı (`calistir.sh`).
- Modelin yazdığı kod çalıştırılmaz: betik, çerçeve ve dış adresler ayıklanır.
- `<grafik>` ve `<sus>` etiketlerini sistem çizer; metin sığmazsa sayfa orantılı küçülür, zeminle aynı renkteki yazı okunur yapılır.

```bash
apt install bubblewrap libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz-subset0
python3 -m venv venv && venv/bin/pip install -r requirements.txt
python3 -I servis.py      # 127.0.0.1:8098
curl -s localhost:8098 -H 'Content-Type: application/json' -d '{"html":"<h1>Merhaba</h1>","baslik":"Deneme"}' -o deneme.pdf
```

Örnek birim dosyası `/opt/mihenk-atolye` yolunu varsayar. Yazı tipleri SIL OFL 1.1 lisanslıdır (`fontlar/OFL.txt`).
