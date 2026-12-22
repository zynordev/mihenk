# Mihenk

Türkçe odaklı yapay zekâ modellerini tek uygulamada deneyip karşılaştırmak için Android uygulaması ve sunucu parçaları.

**[Uygulamayı indir](https://bilge.bilgicoderteam.tr/indir/)** · [Web demosu](https://bilge.bilgicoderteam.tr/) · [Gizlilik](https://bilge.bilgicoderteam.tr/gizlilik)

- Magibu Melez, Tigin, Kıvılcım, Ersa, Cisimcik, Vorn ve Kumru ile sohbet
- Aynı soruyu başka bir modele de sorup yanıtları karşılaştırma
- PDF ve görsel ekleme, web araması (Magibu Melez ile)
- Sesle yazdırma ve sesli sohbet
- Hesap gerekmez; sohbet geçmişi cihazda kalır

## Depoda ne var?

| Klasör | İçerik |
|---|---|
| [`app/`](app) | Android uygulaması (Expo, React Native, TypeScript) |
| [`pdf/`](pdf) | PDF okuma ve bölüm seçme servisi (Rust) |
| [`llm/`](llm) | CPU'da çalışan modellerin ağ geçidi (Node.js, llama.cpp) |

Web sitesi, Magibu isteklerini karşılayan `/api/run` sunucusu ve ses servisi bu depoda değildir.
Model ağırlıkları da yer almaz.

## Bağımsız bir projedir

Mihenk; Magibu AI, TÜBİTAK BİLGEM ya da diğer model geliştiricilerinin resmî ürünü değildir.
Model adları sahiplerine aittir. Yapay zekâ yanıtları hatalı olabilir; önemli bilgileri doğrulayın.

## Lisans

Bu depodaki kod [MIT](LICENSE) lisanslıdır. Modeller kendi lisanslarına tabidir; listesi
[`app/src/models.ts`](app/src/models.ts) içindedir. Tigin, Kıvılcım ve Ersa **Bilge ile geliştirilmiştir**
([Bilge lisansı](https://bilge.gov.tr/license)).

Hata ve öneriler için issue açabilirsiniz. Güvenlik açıklarını herkese açık yazmadan önce
info@hkyazilim.com.tr adresine bildirin.
