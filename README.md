# Mihenk

Türkçe odaklı yapay zekâ modelleriyle sohbet eden asistan: iPhone, Android ve web uygulaması ile sunucu parçaları.

**[Tarayıcıda aç](https://mihenkai.com.tr)** · [Tanıtım ve indirme](https://mihenkai.com.tr/indir) · [Gizlilik](https://bilge.bilgicoderteam.tr/gizlilik)

| Platform | Durum |
|---|---|
| Web | [mihenkai.com.tr](https://mihenkai.com.tr) |
| Android | APK [tanıtım sayfasında](https://mihenkai.com.tr/indir); Google Play kapalı testte ([test grubuna katılın](https://groups.google.com/g/mihenk-test)) |
| iPhone | [TestFlight](https://testflight.apple.com/join/36fqqXXM) ile deneme; App Store incelemesi sürüyor |

- Magibu Melez, ufakzeka-2, Tigin, Kıvılcım, Ersa, Cisimcik, Vorn ve Kumru ile sohbet; yanıtları karşılaştırma
- PDF hazırlatma: belgeyi model tasarlar, sistem çizer
- PDF, Word, Excel, sunum, metin ve görsel ekleyip soru sorma
- Sesle yazdırma ve sesli sohbet
- Hesap gerekmez; sohbet geçmişi yalnız cihazda ya da tarayıcıda durur

## Depoda ne var?

| Klasör | İçerik |
|---|---|
| [`app/`](app) | iPhone, Android ve web uygulaması (Expo, React Native, TypeScript) |
| [`site/`](site) | Tanıtım ve indirme sayfası (düz HTML) |
| [`pdf/`](pdf) | Belge okuma, bölüm seçme ve PDF oluşturma servisi (Rust) |
| [`atolye/`](atolye) | Modelin tasarladığı belgeyi kapalı ortamda PDF'e çevirir (Python, WeasyPrint) |
| [`llm/`](llm) | CPU'da çalışan modellerin ağ geçidi (Node.js, llama.cpp) |
| [`ses/`](ses) | Konuşma tanıma ve seslendirme (Python) |
| [`docs/`](docs) | Örnek vekil sunucu ayarı |

Magibu isteklerini karşılayan sohbet sunucusu (`/api/run`, `/api/status`) bu depoda **değildir**; model ağırlıkları da yer almaz.
Uygulama varsayılan olarak bizim günlük sınırlı sunucumuza bağlanır. Her klasörün kendi README'sinde kurulum adımları vardır.

## Bağımsız bir projedir

Mihenk; Magibu AI, TÜBİTAK BİLGEM ya da diğer model geliştiricilerinin resmî ürünü değildir.
Model adları sahiplerine aittir. Yapay zekâ yanıtları hatalı olabilir; önemli bilgileri doğrulayın.

## Lisans ve atıflar

Bu depodaki kod [MIT](LICENSE) lisanslıdır. Üçüncü taraf parçalar kendi lisanslarına tabidir:

- Modeller: liste ve lisanslar [`llm/katalog.json`](llm/katalog.json) içinde. Tigin, Kıvılcım ve Ersa **Bilge ile geliştirilmiştir** ([Bilge lisansı](https://bilge.gov.tr/license)).
- Konuşma tanıma: [ufakzeka-kulak](https://huggingface.co/ufakai/ufakzeka-kulak), ufak AI (Apache-2.0)
- Seslendirme: [Ahenk](https://github.com/ozguradmin/ahenk-turkish-tts) (CC BY 4.0). Ses yapaydır.
- Yazı tipleri: SIL OFL 1.1 ([`atolye/fontlar/OFL.txt`](atolye/fontlar/OFL.txt), [`site/indir/f/OFL.txt`](site/indir/f/OFL.txt))

Hata ve öneriler için issue açabilirsiniz. Güvenlik açıklarını herkese açık yazmadan önce
info@hkyazilim.com.tr adresine bildirin.

## Yayın

`main` dalına giren kod önce denetimden geçer. Ardından **Canlı site** akışı, `canli` ortamının onayını bekler
(Actions → ilgili çalışma → *Review deployments*). Onaydan sonra sunucu paketi kendisi indirir ve siteyi değiştirir;
depoda sunucu anahtarı yoktur. Yeni sürüm açılmazsa sunucu önceki sürüme döner.
