# mihenk-pdf

Belgeleri sunucuda okuyup soruyla ilgili bölümleri dil modeline ileten ve yanıtı PDF yapan Rust servisi.
PDF dışında Word, Excel, sunum, CSV, RTF, OpenDocument, HTML ve düz metin okur.

- Metin, başlık, tablo ve iki sütunlu düzeni çıkarır; tekrar eden üst ve alt bilgileri atar.
- Belge bütçeye sığmazsa BM25 ile soruyla ilgili bölümleri seçer. Türkçe ekler için kök eşlemesi vardır.
- Taranmış sayfaları görüntü olarak modele gönderir. **OCR yoktur**; el yazısında ve küçük yazıda hata olabilir.
- Her PDF ayrı, bellek ve CPU sınırlı bir alt süreçte ayrıştırılır. Belge diske yazılmaz, bellekte tutulur.
- Varsayılan sınırlar: 20 sayfa, 20 MB, 60 dakika kullanılmazsa silinir.

## Çalıştırma

[bblanchon/pdfium-binaries](https://github.com/bblanchon/pdfium-binaries) `chromium/8218` sürümünden
işletim sisteminize uygun paketi `vendor/pdfium` içine açın.

PDF oluşturmak için `vendor/typst` içine [Typst](https://github.com/typst/typst) 0.15, `fonts/` (Barlow, IBM Plex Mono, Noto)
ve `packages/preview` altına `cmarker` ile `mitex` paketlerini koyun (`TYPST_DIR`).

```bash
cargo test
cargo build --release
export PDFIUM_DIR=$PWD/vendor/pdfium/lib
./target/release/mihenk-pdf inspect belge.pdf "Kira ne kadar?"   # modele ne gideceğini gösterir, istek atmaz
MAGIBU_API_KEY=... ./target/release/mihenk-pdf serve             # 127.0.0.1:8096
```

## Uçlar

- `POST /v1/docs`: gövde ham PDF, `X-File-Name` başlığı isteğe bağlı. Yanıtta `id` döner.
- `POST /v1/chat/completions`: OpenAI biçimi. `X-Mihenk-Doc: <id>` verilirse belge soruya eklenir.
- `POST /v1/render`: Markdown ya da modelin HTML tasarımı → PDF. `preview: true` sayfa görüntülerini de döner. HTML tasarımı [`atolye/`](../atolye) çizer (`ATELIER_URL`, boşsa kapalı).

Servisin kendi kimlik doğrulaması yoktur ve istemci IP'sini vekil sunucu başlıklarından okur.
`127.0.0.1` dışında dinletmeyin; önüne bu başlıkları kendisi yazan bir vekil sunucu koyun.
Bütün ayarlar `src/config.rs` içindedir. `MAGIBU_URL` ile OpenAI uyumlu başka bir adres verilebilir;
model adı istekten gelir, token tahminleri ise Magibu Melez'e göre ayarlanmıştır.
