import { AppState, PermissionsAndroid, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import * as db from './db';

/**
 * Uzun yanıtta uygulamadan çıkılırsa bağlantıyı açık tutar, bitince telefonun kendi bildirimini gösterir.
 * Bildirim sunucudan gelmez; soru ve yanıt metni bildirimde yazmaz (kilit ekranında görünmesin).
 */
type Yerel = { tut(): boolean; birak(): void; bildir(baslik: string, metin: string): void; temizle(): void; izinIste(): Promise<boolean> };
const yerel = requireOptionalNativeModule<Yerel>('ArkaPlan');

const IZIN_MS = 5000; // yanıt bundan uzun sürerse bildirim izni (bir kez) sorulur
const suren = new Set<symbol>();

AppState.addEventListener('change', (st) => {
  if (!yerel) return;
  if (st === 'background' && suren.size) yerel.tut();
  if (st === 'active') {
    yerel.birak();
    yerel.temizle();
  }
});

async function izin() {
  if (!yerel || AppState.currentState !== 'active' || (await db.getSetting('bildirim_izni'))) return;
  await db.setSetting('bildirim_izni', 'soruldu');
  if (Platform.OS === 'ios') await yerel.izinIste();
  else if (Number(Platform.Version) >= 33) await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS');
}

/** Yanıt başlarken çağrılır; dönen işlev yanıt bitince çağrılır (sonuç yoksa, ör. kullanıcı durdurduysa, bildirim çıkmaz). */
export function uzunYanit() {
  const is = Symbol();
  suren.add(is);
  const t = setTimeout(() => izin().catch(() => {}), IZIN_MS);
  return (sonuc: 'yanit' | 'pdf' | 'hata' | null) => {
    clearTimeout(t);
    if (!suren.delete(is) || !yerel) return;
    if (sonuc && AppState.currentState !== 'active') {
      if (sonuc === 'hata') yerel.bildir('Yanıt tamamlanamadı', 'Mihenk’i açıp yeniden deneyin.');
      else yerel.bildir(sonuc === 'pdf' ? 'PDF’iniz hazır' : 'Yanıtınız hazır', 'Görmek için dokunun.');
    }
    if (!suren.size) yerel.birak();
  };
}
