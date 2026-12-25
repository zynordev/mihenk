import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { DocumentPickerAsset } from 'expo-document-picker';
import { viewFile } from './viewer';

/** Telefonun dosya işleri tek yerde; tarayıcıdaki karşılığı dosya.web.ts. */
export type PdfDosya = File;

/** Seçilen dosya: sunucuya yüklenir, bitince önbellekteki kopyası silinir. */
export function secilen(a: DocumentPickerAsset) {
  const f = new File(a.uri);
  return {
    size: a.size ?? f.size,
    upload: (u: string, o: any) => f.upload(u, o),
    arrayBuffer: () => f.arrayBuffer(),
    sil: () => {
      try {
        if (f.exists) f.delete();
      } catch {}
    },
  };
}

export function pdfYaz(ad: string, base64: string): PdfDosya {
  const dir = new Directory(Paths.cache, 'pdf');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, ad);
  if (file.exists) file.delete();
  file.create();
  file.write(base64, { encoding: 'base64' });
  return file;
}

export async function pdfPaylas(file: PdfDosya) {
  await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: 'PDF’i paylaş' });
}

/** Telefondaki PDF okuyucuda açar; okuyucu yoksa paylaşma ekranına düşer. */
export async function pdfAc(file: PdfDosya) {
  try {
    await viewFile(file, 'application/pdf');
  } catch {
    await pdfPaylas(file);
  }
}

/** Ses kaydını okur: içerik + uzantı */
export async function kayitOku(uri: string) {
  return { audio: await new File(uri).base64(), ext: uri.match(/\.[a-z0-9]{2,5}$/i)?.[0] ?? '.m4a' };
}

let clipNo = 0;
const clipDir = new Directory(Paths.cache, 'ses');

/** MP3'ü indirir, çalınabilir yerel adresini döner. */
export async function sesIndir(url: string): Promise<string> {
  if (!clipDir.exists) clipDir.create({ idempotent: true });
  const out = await File.downloadFileAsync(url, new File(clipDir, `c${++clipNo % 16}.mp3`), { idempotent: true });
  return out.uri;
}
