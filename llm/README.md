# CPU modelleri ağ geçidi

Birden çok `llama-server` örneğinin önünde duran, bağımlılıksız Node sunucusu: sıra, IP başına
günlük sınır, SSE akışı, içeriksiz istatistik ve değerlendirme kaydı.

Modeller depoda yoktur. Hugging Face'ten GGUF dosyalarını indirin, `env/*.env` içindeki adlarla eşleyin
ve `mihenk-llm@.service` örneğini kendi yollarınıza göre düzenleyin.

```bash
node server.mjs   # 127.0.0.1:8093
```

| Ortam değişkeni | Not |
|---|---|
| `DAILY_LIMIT` | IP başına günlük mesaj (varsayılan 30) |
| `STATS_SALT` | **Uzun, rastgele bir değer verin.** Cihaz ve IP özetleri bununla üretilir; boşsa özetler tahmin edilebilir |
| `DL_TOKEN` | APK indirme klasörünün adı. Gizli tutun; kullanmıyorsanız `/dl` ucunu kaldırın |
| `STATS_DIR`, `USAGE_FILE` | Kayıtların yeri |
| `PANEL_USER`, `PANEL_PASS` | İstatistik paneli. Parola boşsa panel kapalıdır |
| `UNLIMITED_DEVICE_IDS` | Günlük sınırın uygulanmadığı cihaz kimlikleri. Gizli tutun |

İstemci IP'si vekil sunucu başlıklarından okunur; sunucuyu doğrudan internete açmayın.

`katalog.json` uygulamadaki model listesidir; uygulama onu `/katalog` ucundan alır, dosya değişince yeniden başlatmak gerekmez.
