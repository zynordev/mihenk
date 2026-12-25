import type { DocumentPickerAsset } from 'expo-document-picker';

/** dosya.ts'in tarayıcı karşılığı: dosyalar bellekte (Blob) durur, diske yazılmaz. */
export type PdfDosya = { name: string; url: string };

export function secilen(a: DocumentPickerAsset) {
  const f = (a as { file?: File }).file;
  return {
    size: a.size ?? f?.size ?? 0,
    // fetch yükleme ilerlemesi bildirmez
    upload: (url: string, o: { headers: Record<string, string>; onProgress?: (p: { bytesSent: number; totalBytes: number }) => void }) =>
      new Promise<{ status: number; body: string }>((ok, hata) => {
        const x = new XMLHttpRequest();
        x.open('POST', url);
        for (const [k, v] of Object.entries(o.headers)) x.setRequestHeader(k, v);
        x.upload.onprogress = (e) => e.lengthComputable && o.onProgress?.({ bytesSent: e.loaded, totalBytes: e.total });
        x.onload = () => ok({ status: x.status, body: x.responseText });
        x.onerror = () => hata(new Error('ağ'));
        x.send(f ?? null);
      }),
    arrayBuffer: async () => (f ? f.arrayBuffer() : new ArrayBuffer(0)),
    sil: () => {},
  };
}

export function pdfYaz(ad: string, base64: string): PdfDosya {
  const b = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return { name: ad, url: URL.createObjectURL(new Blob([b], { type: 'application/pdf' })) };
}

export async function pdfPaylas(f: PdfDosya) {
  const a = document.createElement('a');
  a.href = f.url;
  a.download = f.name;
  a.click();
}

export async function pdfAc(f: PdfDosya) {
  if (!window.open(f.url, '_blank')) await pdfPaylas(f);
}

export async function kayitOku(uri: string) {
  const b = await (await fetch(uri)).blob();
  const audio = await new Promise<string>((ok, hata) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] ?? '');
    r.onerror = () => hata(r.error);
    r.readAsDataURL(b);
  });
  return { audio, ext: /mp4|m4a|aac/.test(b.type) ? '.m4a' : /ogg/.test(b.type) ? '.ogg' : '.webm' };
}

const parcalar: string[] = [];
export async function sesIndir(url: string): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(String(r.status));
  const u = URL.createObjectURL(await r.blob());
  parcalar.push(u);
  if (parcalar.length > 16) URL.revokeObjectURL(parcalar.shift()!);
  return u;
}
