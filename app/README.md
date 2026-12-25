# Mihenk uygulaması (iPhone, Android, web)

Expo SDK 58 / React Native. Sohbetler yalnız cihazda (telefonda SQLite, tarayıcıda IndexedDB) tutulur; API anahtarı uygulamada bulunmaz.

## Derleme

Node 22, JDK 21 ve Android SDK gerekir.

```bash
npm ci
npx tsc --noEmit
npx expo prebuild --platform android --no-install   # android/ üretilir, elle düzenlenmez
cd android && ./gradlew assembleRelease
npx expo prebuild --platform ios                    # Mac ve Xcode gerekir
scripts/web.sh                                      # tarayıcı sürümü: dist-web/
```

- `*.web.ts(x)` dosyaları tarayıcıya özeldir; web sürümü sunucuyla aynı adresten (`/api`, `/llm`, `/ses`) konuşur ([örnek ayar](../docs/Caddyfile.ornek)).
- `src/cizim.ts`: modelin verdiği problem bilgisinden ölçülü şekil çizer; koordinatları model değil kod hesaplar. `src/components/Grafik.tsx` grafikleri çizer.
- `web/cizim`: hazır nesne çizimleri, Twemoji (CC BY 4.0).
- `modules/arka-plan`: uygulamadan çıkınca yanıtı sürdüren ve bitince yerel bildirim gösteren modül.
- `KOD=<sürüm kodu> scripts/play-aab.sh`: Google Play paketi. Kendini güncelleme ve ön plan hizmeti içermez; önce `prebuild` gerekir.

## Ayarlar

| Ortam değişkeni | Ne işe yarar |
|---|---|
| `EXPO_PUBLIC_API_BASE` | Sohbet ve PDF sunucusu (`/api/run`, `/api/status`, `/api/pdf`) |
| `EXPO_PUBLIC_LLM_BASE` | CPU modelleri ağ geçidi (`llm/`) |
| `EXPO_PUBLIC_VOICE_BASE` | Ses servisi (konuşma tanıma ve seslendirme) |
| `EXPO_PUBLIC_MAGAZA=play` | Play paketinde kendini güncellemeyi kapatır |
| `MIHENK_SIGNING` | İmza bilgilerinin durduğu dosya. Yoksa hata ayıklama anahtarıyla imzalanır |

`MIHENK_SITE=1 scripts/web.sh` yalnız mihenkai.com.tr ve mihenk.gen.tr içindir: arama sayfaları kendi adreslerimizi gösterir. Kendi sitenizde kullanmayın.

Varsayılan adresler bizim herkese açık, günlük sınırlı demo sunucumuzdur. Kendi sürümünüzü
yayımlayacaksanız kendi sunucunuzu kullanın; `app.json` içindeki paket adını, uygulama adını ve
simgeyi de değiştirin.
