import type { File } from 'expo-file-system';

/** iOS'ta "şu uygulamada aç" yok: çağıran, paylaşma ekranına düşer (Dosyalar'a kaydet, Kitaplar, Yazdır…). */
export async function viewFile(_file: File, _type: string): Promise<void> {
  throw new Error('desteklenmiyor');
}
