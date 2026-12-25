import type { Attachment } from './components/Composer';

export type Yapistir = { acik: boolean; gorsel: (a: Attachment) => void; dosya: (f: File) => void; hata: (m: string) => void };

/** Yapıştırma ve sürükleyip bırakma yalnız tarayıcıda vardır (yapistir.web.ts) */
export function useYapistir(_: Yapistir): boolean {
  return false;
}
