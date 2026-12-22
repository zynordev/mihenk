# Mihenk uygulaması (Android)

Expo SDK 58 / React Native. Sohbetler yalnız cihazda (SQLite) tutulur; API anahtarı uygulamada bulunmaz.

## Derleme

Node 22, JDK 21 ve Android SDK gerekir.

```bash
npm ci
npx tsc --noEmit
npx expo prebuild --platform android --no-install   # android/ üretilir, elle düzenlenmez
cd android && ./gradlew assembleRelease
```

## Ayarlar

| Ortam değişkeni | Ne işe yarar |
|---|---|
| `EXPO_PUBLIC_API_BASE` | Sohbet ve PDF sunucusu (`/api/run`, `/api/status`, `/api/pdf`) |
| `EXPO_PUBLIC_LLM_BASE` | CPU modelleri ağ geçidi (`llm/`) |
| `EXPO_PUBLIC_VOICE_BASE` | Ses servisi (konuşma tanıma ve seslendirme) |
| `MIHENK_SIGNING` | İmza bilgilerinin durduğu dosya. Yoksa hata ayıklama anahtarıyla imzalanır |

Varsayılan adresler bizim herkese açık, günlük sınırlı demo sunucumuzdur. Kendi sürümünüzü
yayımlayacaksanız kendi sunucunuzu kullanın; `app.json` içindeki paket adını, uygulama adını ve
simgeyi de değiştirin.
