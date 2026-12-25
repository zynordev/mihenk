import { fetch } from 'expo/fetch';
import { API_BASE, LLM_BASE } from './config';
import { getModel, type ModelId } from './models';

export type Source = { title: string; url?: string; domain?: string; snippet?: string };

/** Günlük hak: token ile ölçülür (kısa mesaj az, uzun yanıt çok harcar) */
export type Quota = { remaining?: number; dailyLimit?: number; tokensLeft?: number; tokensTotal?: number };
/** 0–1 arası kalan pay; sunucu bildirmediyse null */
export const quotaShare = (q: Quota) =>
  q.tokensTotal ? Math.max(0, (q.tokensLeft ?? 0) / q.tokensTotal) : q.dailyLimit ? Math.max(0, (q.remaining ?? 0) / q.dailyLimit) : null;

export type HistoryTurn = { prompt: string; response: string };

export type ChatRequest = {
  model: ModelId;
  text: string;
  history: HistoryTurn[];
  webSearch: boolean;
  thinking: boolean;
  image?: string; // data:image/jpeg;base64,...
  /** Sunucuya yüklenmiş PDF'in kimliği; soruyla ilgili bölümleri sunucu ekler */
  docId?: string;
  /** Magibu'ya PDF verebildiği bildirilsin mi? PDF'i <pdf> bloğu olarak yazar (bkz. pdf.ts, splitPdf) */
  pdf?: boolean;
  maxTokens?: number;
};

/** Sunucudaki belge: dosyanın kendisi cihazda tutulmaz, yalnızca bu kayıt sohbete bağlanır. */
export type DocRef = { id: string; name: string; pages: number; /** "12 sayfa", "3 slayt", "1.240 satır" */ label?: string; title?: string; at: number };

export type ChatHandlers = {
  onStart?: (d: Quota) => void;
  onQueue?: (position: number) => void;
  onSearch?: (tool?: string) => void;
  onSources?: (sources: Source[]) => void;
  onDoc?: (d: { pages: number[]; partial: boolean }) => void;
  onThinking?: (text: string) => void;
  onToken: (text: string) => void;
  onDone?: (d: Quota & { tokens?: number }) => void;
};

export class ApiError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
  }
}

/**
 * Dosyayı (PDF, Word, Excel, sunum, CSV, metin…) sunucuya yükler; en çok 20 MB. Dosya orada okunur ve
 * 1 saat kullanılmazsa silinir. Yükleme ilerlemesi 0–1 arası bildirilir.
 */
export async function uploadPdf(
  file: {
    name: string;
    size: number;
    upload: (url: string, o: any) => Promise<{ status: number; body: string }>;
    arrayBuffer: () => Promise<ArrayBuffer>;
  },
  deviceId: string,
  onProgress?: (p: number) => void,
): Promise<DocRef> {
  if (file.size > 20 * 1024 * 1024) throw new ApiError('Dosya en fazla 20 MB olabilir.');
  const url = `${API_BASE}/api/pdf`;
  const headers = { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name || 'belge.pdf'), 'X-Device-Id': deviceId };
  let r: { status: number; body: string };
  try {
    // Yerel yükleme ilerleme bildirir; olmazsa dosyayı okuyup düz fetch ile göndeririz
    r = await file.upload(url, {
      httpMethod: 'POST',
      uploadType: 0, // ham dosya gövdesi (multipart değil)
      headers,
      onProgress: ({ bytesSent, totalBytes }: { bytesSent: number; totalBytes: number }) => totalBytes > 0 && onProgress?.(bytesSent / totalBytes),
    });
  } catch (e) {
    console.warn('pdf upload (native) failed', String(e));
    try {
      const resp = await fetch(url, { method: 'POST', headers, body: new Uint8Array(await file.arrayBuffer()) });
      r = { status: resp.status, body: await resp.text() };
    } catch (e2) {
      console.warn('pdf upload (fetch) failed', String(e2));
      throw new ApiError('Dosya yüklenemedi; internet bağlantınızı kontrol edin.');
    }
  }
  let j: any = null;
  try {
    j = JSON.parse(r.body);
  } catch {}
  if (r.status === 200 && j?.id) return { id: j.id, name: j.name, pages: j.pages, label: j.label, title: j.title || undefined, at: Date.now() };
  throw new ApiError(j?.message || (r.status === 413 ? 'Dosya en fazla 20 MB olabilir.' : `Dosya yüklenemedi (${r.status}).`), j?.error);
}

export type Status = Quota & { maxInputChars: number; queued: number };

export async function getStatus(deviceId: string): Promise<Status> {
  const r = await fetch(`${API_BASE}/api/status`, { headers: { 'X-Device-Id': deviceId } });
  if (!r.ok) throw new ApiError(`Sunucuya ulaşılamadı (${r.status})`);
  return (await r.json()) as Status;
}

/** Yanıtı SSE akışı olarak alır. Bitince ya da hata olunca döner; signal ile durdurulabilir. */
export async function streamChat(req: ChatRequest, h: ChatHandlers, deviceId: string, signal: AbortSignal) {
  let resp;
  try {
    const base = getModel(req.model).backend === 'cpu' ? LLM_BASE : API_BASE;
    resp = await fetch(`${base}/api/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', 'X-Device-Id': deviceId },
      body: JSON.stringify({
        mode: 'chat',
        model: req.model,
        text: req.text,
        history: req.history.slice(-6),
        webSearch: req.webSearch,
        thinking: req.thinking,
        maxTokens: req.maxTokens ?? 1024,
        ...(req.image ? { image: req.image } : {}),
        ...(req.docId ? { docId: req.docId } : {}),
        ...(req.pdf ? { pdf: 2, grafik: true, gorsel: true, cizim: true } : {}),
      }),
      signal,
    });
  } catch (e) {
    if (signal.aborted) return;
    throw new ApiError('İnternet bağlantısı yok ya da sunucuya ulaşılamıyor.');
  }

  if (!resp.ok) {
    let msg = `Sunucu hatası (${resp.status})`;
    try {
      const j = (await resp.json()) as { error?: string };
      if (j.error) msg = j.error;
    } catch {}
    throw new ApiError(msg);
  }
  if (!resp.body) throw new ApiError('Sunucu yanıtı okunamadı.');

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let finished = false;

  const handle = (event: string, raw: string) => {
    let d: any = {};
    try {
      d = JSON.parse(raw);
    } catch {
      return;
    }
    switch (event) {
      case 'start': h.onStart?.(d); break;
      case 'queue': h.onQueue?.(Number(d.position) || 0); break;
      case 'search': h.onSearch?.(d.tool); break;
      case 'sources': h.onSources?.(Array.isArray(d.sources) ? d.sources : []); break;
      case 'thinking': if (d.text) h.onThinking?.(String(d.text)); break;
      case 'token': if (d.text) h.onToken(String(d.text)); break;
      case 'done': finished = true; h.onDone?.(d); break;
      case 'doc': h.onDoc?.({ pages: Array.isArray(d.pages) ? d.pages : [], partial: !!d.partial }); break;
      case 'error': throw new ApiError(String(d.message || 'Bilinmeyen hata'), d.code ? String(d.code) : undefined);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) !== -1) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let event = 'message';
        const data: string[] = [];
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
        }
        if (data.length) handle(event, data.join('\n'));
      }
    }
  } catch (e) {
    if (signal.aborted) return;
    if (e instanceof ApiError) throw e;
    throw new ApiError('Bağlantı yarıda kesildi.');
  }
  if (!finished && !signal.aborted) throw new ApiError('Yanıt tamamlanmadan bağlantı kapandı.');
}

/** Cevap değerlendirmesi. Hata olursa sessizce geçeriz (kullanıcıyı uğraştırmayız). */
export async function sendFeedback(body: {
  fid: string;
  model: string;
  rating: 1 | -1;
  comment?: string;
  share?: boolean;
  prompt?: string;
  response?: string;
}) {
  try {
    const { getDeviceId } = await import('./db');
    const deviceId = await getDeviceId();
    await fetch(`${LLM_BASE}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId },
      body: JSON.stringify(body),
    });
  } catch {}
}
