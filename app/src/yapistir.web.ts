import { useEffect, useRef, useState } from 'react';
import type { Attachment } from './components/Composer';
import type { Yapistir } from './yapistir';

/** Görseli küçültüp beyaz zemine JPEG olarak çizer (saydam ekran görüntüsü siyah çıkmasın) */
async function hazirla(f: File): Promise<Attachment> {
  const b = await createImageBitmap(f);
  const k = Math.min(1, 1280 / b.width, 2400 / b.height);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(b.width * k));
  c.height = Math.max(1, Math.round(b.height * k));
  const x = c.getContext('2d')!;
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(b, 0, 0, c.width, c.height);
  b.close();
  const d = c.toDataURL('image/jpeg', 0.85);
  return { uri: d, dataUrl: d };
}

/** Sayfanın her yerinde Ctrl+V ve sürükle bırak. Dosya pencerenin üstündeyken true döner. */
export function useYapistir(p: Yapistir): boolean {
  const [ustunde, setUstunde] = useState(false);
  const son = useRef(p);
  son.current = p;
  useEffect(() => {
    const al = (f: File) => {
      const s = son.current;
      if (!s.acik) return s.hata('Görsel ve dosya için Magibu Melez modeline geçin.');
      if (!f.type.startsWith('image/')) return s.dosya(f);
      hazirla(f).then((a) => son.current.gorsel(a), () => son.current.hata('Bu görsel açılamadı. PNG ya da JPG deneyin.'));
    };
    const yapistir = (e: ClipboardEvent) => {
      const h = e.target as HTMLElement | null, d = e.clipboardData;
      // Word ve Excel metinle birlikte resmini de koyar; metin varsa metin yapışsın
      if (!d?.files.length || d.getData('text/plain').trim() || h?.tagName === 'INPUT') return;
      e.preventDefault();
      al(d.files[0]);
    };
    const dosyaMi = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const uzerinde = (e: DragEvent) => {
      if (!dosyaMi(e)) return;
      e.preventDefault();
      setUstunde(true);
    };
    const cikti = (e: DragEvent) => !e.relatedTarget && setUstunde(false);
    const birak = (e: DragEvent) => {
      if (!dosyaMi(e)) return;
      e.preventDefault(); // yoksa tarayıcı dosyayı açıp sohbetten çıkar
      setUstunde(false);
      const f = e.dataTransfer?.files[0];
      if (f) al(f);
    };
    document.addEventListener('paste', yapistir);
    document.addEventListener('dragover', uzerinde);
    document.addEventListener('dragleave', cikti);
    document.addEventListener('drop', birak);
    return () => {
      document.removeEventListener('paste', yapistir);
      document.removeEventListener('dragover', uzerinde);
      document.removeEventListener('dragleave', cikti);
      document.removeEventListener('drop', birak);
    };
  }, []);
  return ustunde;
}
