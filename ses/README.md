# Ses servisi

Konuşmayı yazıya çevirir, yanıtı seslendirir (Python, FastAPI). `ffmpeg` gerekir. Model dosyaları depoda yoktur.

- **Konuşma tanıma:** [ufakzeka-kulak](https://huggingface.co/ufakai/ufakzeka-kulak) (ufak AI, Apache-2.0). Dosyalarını `models/kulak` içine indirin ya da `KULAK_DIR` verin. `STT_ENGINE=whisper` ile Whisper kullanılır.
- **Seslendirme:** [Ahenk](https://github.com/ozguradmin/ahenk-turkish-tts) (CC BY 4.0, atıf zorunlu). Ses yapaydır, bunu arayüzde belirtin.

```bash
python3 -m venv venv && venv/bin/pip install -r requirements.txt
venv/bin/uvicorn server:app --host 127.0.0.1 --port 8091
```

Kimlik doğrulaması yoktur; yalnız `127.0.0.1` dinleyin ve önüne istek boyutunu sınırlayan bir vekil sunucu koyun.
