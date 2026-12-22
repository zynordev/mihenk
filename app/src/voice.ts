import { fetch } from 'expo/fetch';
import { Directory, File, Paths } from 'expo-file-system';
import { VOICE_BASE } from './config';

export class VoiceError extends Error {}

async function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let r;
  try {
    r = await fetch(`${VOICE_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch {
    throw new VoiceError('Ses sunucusuna ulaşılamıyor.');
  }
  if (!r.ok) {
    let msg = `Ses sunucusu hatası (${r.status})`;
    try {
      const j = (await r.json()) as { detail?: string };
      if (typeof j.detail === 'string') msg = j.detail;
    } catch {}
    throw new VoiceError(msg);
  }
  return (await r.json()) as T;
}

/** Kaydı yazıya çevirir. */
export async function transcribe(uri: string, signal?: AbortSignal): Promise<string> {
  const audio = await new File(uri).base64();
  const ext = uri.match(/\.[a-z0-9]{2,5}$/i)?.[0] ?? '.m4a';
  const r = await postJson<{ text: string }>('/stt64', { audio, ext }, signal);
  return r.text.trim();
}

let clipNo = 0;
const clipDir = new Directory(Paths.cache, 'ses');

/** Metni seslendirir: MP3'ü tek istekte indirir, çalınabilir yerel dosya adresini döner. */
export async function synthesize(text: string): Promise<string> {
  try {
    if (!clipDir.exists) clipDir.create({ idempotent: true });
    const dest = new File(clipDir, `c${++clipNo % 16}.mp3`);
    const url = `${VOICE_BASE}/say.mp3?text=${encodeURIComponent(text)}`;
    const out = await File.downloadFileAsync(url, dest, { idempotent: true });
    return out.uri;
  } catch {
    throw new VoiceError('Ses üretilemedi.');
  }
}

/**
 * Akan metni seslendirilecek cümlelere böler. Tamamlanan cümleleri döndürür, kalanı tamponda tutar.
 * Çok kısa parçaları birleştirir ki her biri ayrı bir istek olmasın.
 */
export class SentenceSplitter {
  private buf = '';
  private first = true;
  private inCode = false;
  private ticks = '';

  /** Kod bloklarını (```) sesli okumayız: akış içinde atlarız. */
  private stripCode(chunk: string) {
    let out = '';
    for (const ch of chunk) {
      if (ch === '`') {
        this.ticks += ch;
        if (this.ticks.length === 3) {
          this.inCode = !this.inCode;
          this.ticks = '';
          if (this.inCode) out += '. ';
        }
        continue;
      }
      if (this.ticks) {
        if (!this.inCode) out += this.ticks.length === 1 ? '' : this.ticks;
        this.ticks = '';
      }
      if (!this.inCode) out += ch;
    }
    return out;
  }

  push(chunk: string): string[] {
    this.buf += this.stripCode(chunk);
    const out: string[] = [];
    const re = /([.!?…]+["”’')\]]*\s+|\n+)/g;
    let last = 0;
    let m: RegExpExecArray | null;
    let pending = '';
    while ((m = re.exec(this.buf))) {
      const end = m.index + m[0].length;
      pending += this.buf.slice(last, end);
      last = end;
      if (pending.trim().length >= 24) {
        out.push(pending.trim());
        pending = '';
      }
    }
    this.buf = pending + this.buf.slice(last);
    // İlk parçayı beklemeden gönderelim: ses ekrandaki yazıyla birlikte başlasın.
    if (this.first) {
      if (out.length) this.first = false;
      else {
        const m2 = /^(.{10,}?[,;:—–]\s|(?:\S+\s+){6})/.exec(this.buf);
        if (m2) {
          out.push(m2[0].trim());
          this.buf = this.buf.slice(m2[0].length);
          this.first = false;
        }
      }
    }
    // Noktasız uzun bir parça birikirse virgülden bölelim
    if (this.buf.length > 280) {
      const cut = this.buf.lastIndexOf(', ', 260);
      if (cut > 60) {
        out.push(this.buf.slice(0, cut + 1).trim());
        this.buf = this.buf.slice(cut + 2);
      }
    }
    return out;
  }
  flush(): string[] {
    const rest = this.buf.trim();
    this.buf = '';
    return rest ? [rest] : [];
  }
}

/** Seslendirmede okunmayacak işaretleri olan ya da hiç harf içermeyen parçaları eler. */
export function speakable(s: string) {
  return /[a-zçğıöşü0-9]/i.test(s.replace(/```[\s\S]*?```/g, ''));
}
