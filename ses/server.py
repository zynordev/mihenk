"""Mihenk ses servisi: konuşmayı yazıya çevirir (ufakzeka-kulak) ve yanıtı seslendirir (Ahenk Cep).

Yalnızca 127.0.0.1'de dinler. Uç noktalar:
  POST /stt          ses dosyası (m4a, wav, ...) -> {"text": "..."}
  POST /tts          {"text": "..."} -> {"id": "...", "duration": 1.23}
  GET  /tts/{id}.wav üretilmiş ses (5 dakika saklanır)
  GET  /health

Ahenk Cep: https://github.com/ozguradmin/ahenk-turkish-tts (CC BY 4.0). Ses yapaydır, gerçek bir kişiye ait değildir.
ufakzeka-kulak: https://huggingface.co/ufakai/ufakzeka-kulak (Apache-2.0). STT_ENGINE=whisper eski motora döner.
"""

import base64
import io
import os
import re
import subprocess
import tempfile
import sys
import threading
import time
import uuid

import numpy as np
import soundfile as sf
import torch
from fastapi import FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response
from huggingface_hub import snapshot_download
from pydantic import BaseModel

THREADS = int(os.environ.get("SES_THREADS", "6"))
WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "large-v3-turbo")
MAX_TTS_CHARS = 600
MAX_AUDIO_BYTES = 8 * 1024 * 1024
KEEP_SECONDS = 300

torch.set_num_threads(THREADS)

# --- Ahenk Cep ---
_cep_dir = snapshot_download("ozgurguler/ahenk-cep-tr", allow_patterns=["*.pt", "ahenk_cep.py"])
sys.path.insert(0, _cep_dir)
from ahenk_cep import AhenkCep  # noqa: E402

tts_model = AhenkCep(f"{_cep_dir}/student.pt", f"{_cep_dir}/decoder.pt")
tts_lock = threading.Lock()

# --- Konuşma tanıma: Kulak (varsayılan), Whisper (yedek) ---
import sherpa_onnx  # noqa: E402
from faster_whisper.vad import VadOptions, get_speech_timestamps  # noqa: E402

STT_ENGINE = os.environ.get("STT_ENGINE", "kulak")
KULAK_DIR = os.environ.get("KULAK_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "models/kulak"))
SR = 16000
KULAK_GAIN = 8.0  # model kartındaki giriş kazancı (sherpa-onnx dosyaları için)
stt_lock = threading.Lock()
_whisper = None


def _load_kulak():
    return sherpa_onnx.OfflineRecognizer.from_transducer(
        encoder=f"{KULAK_DIR}/encoder.int8.onnx", decoder=f"{KULAK_DIR}/decoder.int8.onnx",
        joiner=f"{KULAK_DIR}/joiner.int8.onnx", tokens=f"{KULAK_DIR}/tokens.txt",
        sample_rate=SR, feature_dim=80, decoding_method="greedy_search", model_type="nemo_transducer",
        num_threads=min(THREADS, 4),
    )


kulak = _load_kulak() if STT_ENGINE == "kulak" else None


def _stt_kulak(audio: np.ndarray) -> str:
    """Model tek seferde bir konuşma parçası bekler: sesi sessizliklerden böler, her parçayı çözer."""
    level = float(np.percentile(np.abs(audio), 99.5))
    if level < 1e-4:
        return ""
    audio = audio * min(20.0, 0.35 / level) if level < 0.35 else audio  # kısık kaydı olağan düzeye getirir
    parts = get_speech_timestamps(
        audio, VadOptions(min_silence_duration_ms=600, speech_pad_ms=300, max_speech_duration_s=25), sampling_rate=SR
    )
    # Kısa duraklamada bölmek cümleyi keser: yakın parçalar 20 saniyeye kadar bir arada çözülür
    groups: list[dict] = []
    for p in parts:
        if groups and p["end"] - groups[-1]["start"] <= 20 * SR and p["start"] - groups[-1]["end"] <= 2 * SR:
            groups[-1]["end"] = p["end"]
        else:
            groups.append({"start": p["start"], "end": p["end"]})
    out = []
    for p in groups:
        st = kulak.create_stream()
        st.accept_waveform(SR, (audio[p["start"] : p["end"]] * KULAK_GAIN).astype(np.float32))
        kulak.decode_stream(st)
        out.append(st.result.text.strip())
    return " ".join(t for t in out if t)


def _stt_whisper(audio: np.ndarray) -> str:
    global _whisper
    if _whisper is None:  # belleği yalnız gerektiğinde kullanır
        from faster_whisper import WhisperModel

        _whisper = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8", cpu_threads=THREADS)
    segments, _ = _whisper.transcribe(audio, language="tr", beam_size=2, vad_filter=True, condition_on_previous_text=False)
    return " ".join(s.text.strip() for s in segments).strip()


def _recognize(audio: np.ndarray) -> tuple[str, str]:
    if kulak is not None:
        try:
            return _stt_kulak(audio), "kulak"
        except Exception as e:  # noqa: BLE001
            print(f"kulak hatası, whisper'a geçiliyor: {e!r}", flush=True)
    return _stt_whisper(audio), "whisper"

clips: dict[str, tuple[float, bytes]] = {}
clips_lock = threading.Lock()

app = FastAPI(title="Mihenk ses", docs_url=None, redoc_url=None, openapi_url=None)

# --- Kötüye kullanıma karşı günlük sınırlar (IP başına; Cloudflare/Caddy arkasında gerçek IP başlıktan okunur) ---
DAILY_SAY = int(os.environ.get("SES_DAILY_SAY", "600"))  # seslendirilen parça (cümle) sayısı
DAILY_STT = int(os.environ.get("SES_DAILY_STT", "200"))
_usage: dict[str, int] = {}
_usage_day = time.strftime("%Y-%m-%d")
_usage_lock = threading.Lock()


def _client(req: Request) -> str:
    h = req.headers
    return (h.get("cf-connecting-ip") or h.get("x-forwarded-for", "").split(",")[0] or (req.client.host if req.client else "?")).strip()


def _charge(req: Request, kind: str, limit: int):
    global _usage_day
    key = f"{kind}:{_client(req)}"
    with _usage_lock:
        today = time.strftime("%Y-%m-%d")
        if today != _usage_day:
            _usage.clear()
            _usage_day = today
        n = _usage.get(key, 0)
        if n >= limit:
            raise HTTPException(429, "Bugünkü sesli kullanım sınırına ulaşıldı. Yarın tekrar deneyin.")
        _usage[key] = n + 1


def clean_for_speech(text: str) -> str:
    """Markdown ve konuşmada okunmayacak işaretleri temizler."""
    t = text
    t = re.sub(r"```.*?```", " ", t, flags=re.S)  # kod blokları okunmaz
    t = re.sub(r"`([^`]*)`", r"\1", t)
    t = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", t)
    t = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", t)  # bağlantının yalnız metni
    t = re.sub(r"https?://\S+", " ", t)
    t = re.sub(r"^\s{0,3}#{1,6}\s*", "", t, flags=re.M)
    t = re.sub(r"^\s*[-*•]\s+", "", t, flags=re.M)
    t = re.sub(r"[*_~>|#]", " ", t)
    t = re.sub(r"\[\d+\]", " ", t)  # kaynak numaraları [1]
    t = re.sub(r"[\U0001F000-\U0001FAFF\u2600-\u27BF]", " ", t)  # emoji
    t = re.sub(r"\s+", " ", t).strip()
    return t


def _prune():
    now = time.time()
    with clips_lock:
        for k in [k for k, (ts, _) in clips.items() if now - ts > KEEP_SECONDS]:
            clips.pop(k, None)


class TtsIn(BaseModel):
    text: str


@app.get("/health")
def health():
    return {"ok": True, "stt": STT_ENGINE, "threads": THREADS}


@app.post("/tts")
def tts(body: TtsIn, request: Request):
    _charge(request, "say", DAILY_SAY)
    text = clean_for_speech(body.text)[:MAX_TTS_CHARS]
    if not re.search(r"\w", text):
        raise HTTPException(400, "Seslendirilecek metin yok.")
    t0 = time.time()
    with tts_lock:
        audio, sr = tts_model.say(text)
    audio = np.asarray(audio, dtype=np.float32)
    buf = io.BytesIO()
    sf.write(buf, audio, sr, format="WAV", subtype="PCM_16")
    cid = uuid.uuid4().hex
    _prune()
    with clips_lock:
        clips[cid] = (time.time(), buf.getvalue())
    dur = len(audio) / sr
    print(f"tts {len(text)} karakter, {dur:.1f} sn ses, {time.time() - t0:.2f} sn", flush=True)
    return {"id": cid, "duration": round(dur, 2)}


def _mp3(audio: np.ndarray, sr: int) -> bytes:
    pcm = np.clip(audio, -1, 1).astype(np.float32).tobytes()
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(sr), "-ac", "1", "-i", "pipe:0",
         "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "48k", "-f", "mp3", "pipe:1"],
        input=pcm, capture_output=True, check=True, timeout=20,
    ).stdout


@app.get("/say.mp3")
def say_mp3(request: Request, text: str = Query(..., max_length=2000)):
    """Tek istekte seslendirme: oynatıcı bu adresi doğrudan çalar (WAV'dan ~10 kat küçük)."""
    _charge(request, "say", DAILY_SAY)
    clean = clean_for_speech(text)[:MAX_TTS_CHARS]
    if not re.search(r"\w", clean):
        raise HTTPException(400, "Seslendirilecek metin yok.")
    t0 = time.time()
    with tts_lock:
        audio, sr = tts_model.say(clean)
    t1 = time.time()
    data = _mp3(np.asarray(audio, dtype=np.float32), sr)
    print(f"say {len(clean)} karakter, {len(audio) / sr:.1f} sn ses, {len(data) // 1024} KB, model {t1 - t0:.2f} sn, mp3 {time.time() - t1:.2f} sn", flush=True)
    return Response(data, media_type="audio/mpeg", headers={"Cache-Control": "no-store"})


@app.get("/tts/{cid}.wav")
def tts_clip(cid: str):
    with clips_lock:
        item = clips.get(cid)
    if not item:
        raise HTTPException(404, "Ses bulunamadı ya da süresi doldu.")
    return Response(item[1], media_type="audio/wav", headers={"Cache-Control": "no-store"})


class SttIn(BaseModel):
    audio: str  # base64
    ext: str = ".m4a"


@app.post("/stt64")
def stt64(body: SttIn, request: Request):
    _charge(request, "stt", DAILY_STT)
    try:
        data = base64.b64decode(body.audio, validate=True)
    except Exception:
        raise HTTPException(400, "Ses verisi bozuk.")
    return _transcribe(data, body.ext if body.ext.startswith(".") and len(body.ext) <= 6 else ".m4a")


@app.post("/stt")
async def stt(request: Request, file: UploadFile = File(...)):
    _charge(request, "stt", DAILY_STT)
    data = await file.read()
    return _transcribe(data, os.path.splitext(file.filename or "")[1] or ".m4a")


def _transcribe(data: bytes, suffix: str):
    if not data:
        raise HTTPException(400, "Ses boş.")
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(413, "Kayıt çok uzun.")
    t0 = time.time()
    # Sesi ffmpeg ile 16 kHz tek kanala çeviririz (m4a, wav, ogg... hepsi olur)
    # m4a'nın dizini dosyanın sonunda olabilir; bu yüzden boru yerine geçici dosya kullanılır.
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix) as f:
            f.write(data)
            f.flush()
            pcm = subprocess.run(
                ["ffmpeg", "-v", "error", "-i", f.name, "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"],
                capture_output=True, check=True, timeout=30,
            ).stdout
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        raise HTTPException(400, "Ses dosyası okunamadı.")
    audio = np.frombuffer(pcm, dtype=np.float32)
    if audio.size < 1600:
        return {"text": "", "duration": 0}
    with stt_lock:
        text, engine = _recognize(audio)
    dur = audio.size / SR
    print(f"stt {engine} {dur:.1f} sn ses, {time.time() - t0:.2f} sn", flush=True)
    return {"text": text, "duration": round(dur, 2)}
