import { fetch } from 'expo/fetch';
import { ApiError, type Source } from './api';
import { API_BASE } from './config';
import { pdfAc, pdfPaylas, pdfYaz, type PdfDosya } from './dosya';

/** PDF'e çevrilecek yanıt */
export type PdfSource = { content: string; prompt?: string; model?: string; sources?: Source[] | null };

/** Magibu PDF'i <pdf>…</pdf> bloğu olarak yazar. Bloğu metinden ayırır; akış sürerken yarım etiketi de gizler. */
export function splitPdf(content: string): { text: string; doc: string; writing: boolean } {
  const m = /<pdf>([\s\S]*?)(<\/pdf>|$)/i.exec(content);
  if (!m) return { text: content.replace(/<p?d?f?$/i, ''), doc: '', writing: false };
  const doc = m[1]
    .replace(/<\/?p?d?f?$/i, '')
    .trim()
    .replace(/^```\w*\n([\s\S]*?)\n?```$/, '$1');
  return { text: (content.slice(0, m.index) + content.slice(m.index + m[0].length)).trim(), doc, writing: !m[2] };
}

export function pdfTitle(s: PdfSource) {
  const h = /^#{1,2}\s+(.+)$/m.exec(s.content);
  return (h ? h[1].replace(/[*`#]/g, '') : s.prompt || 'Belge').trim().slice(0, 120);
}

export type Pdf = { file: PdfDosya; pages: { w: number; h: number; src: string }[] };

// Son belgeler bellekte kalır: önizlemeyi yeniden açmak sunucuya gitmez
const cache = new Map<string, Promise<Pdf>>();

/** Yanıtı sunucuda A4 PDF'e çevirir; dosyayı önbelleğe yazar, sayfa görüntülerini döner. Sunucuda saklanmaz. */
export function createPdf(s: PdfSource): Promise<Pdf> {
  let job = cache.get(s.content);
  if (!job) {
    if (cache.size >= 4) cache.delete(cache.keys().next().value as string);
    job = render(s);
    job.catch(() => cache.delete(s.content));
    cache.set(s.content, job);
  }
  return job;
}

async function render(s: PdfSource): Promise<Pdf> {
  let r;
  try {
    r = await fetch(`${API_BASE}/api/pdf-olustur`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        markdown: s.content,
        preview: true,
        title: pdfTitle(s),
        model: s.model ?? '',
        sources: (s.sources ?? []).map((k) => ({ title: k.title || k.domain || '', url: k.url || '' })),
      }),
    });
  } catch {
    throw new ApiError('PDF sunucusuna ulaşılamadı; internet bağlantınızı kontrol edin.');
  }
  const j = (await r.json().catch(() => null)) as { message?: string; fileName?: string; pdf?: string; pages?: Pdf['pages'] } | null;
  if (!r.ok || !j?.pdf) throw new ApiError(j?.message || 'PDF oluşturulamadı.');
  let name = 'Belge.pdf';
  try {
    name = decodeURIComponent(j.fileName || name).replace(/[\\/:*?"<>|%#]/g, '') || name;
  } catch {}
  return { file: pdfYaz(name, j.pdf), pages: j.pages ?? [] };
}

export const sharePdf = pdfPaylas;
export const openPdf = pdfAc;
