import { fetch } from 'expo/fetch';
import Constants from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import * as db from './db';
import { API_BASE, LLM_BASE } from './config';
import { viewFile } from './viewer';

/** Yalnız siteden indirilen Android sürümü kendini günceller; mağaza sürümlerini mağaza günceller. */
export const SELF_UPDATE = Platform.OS === 'android' && process.env.EXPO_PUBLIC_MAGAZA !== 'play';

/** Sunucudaki yeni sürüm bilgisi (yayın betiği APK'dan üretir) */
export type Update = { versionCode: number; version: string; notes: string[]; sizeMb?: number; bytes?: number };

export const UPDATE_URL = `${LLM_BASE}/dl?k=guncelleme`;
const CURRENT = Constants.expoConfig?.android?.versionCode ?? 0;
const SNOOZE_MS = 3 * 24 * 3600 * 1000;

/** Daha yeni bir sürüm varsa döner; yoksa null. Ağ hatasında hata fırlatır. */
export async function checkUpdate(): Promise<Update | null> {
  if (!SELF_UPDATE) return null;
  const r = await fetch(`${API_BASE}/indir/surum.json?t=${Date.now()}`);
  if (!r.ok) throw new Error(`surum ${r.status}`);
  const j = (await r.json()) as Partial<Update>;
  if (typeof j.versionCode !== 'number' || typeof j.version !== 'string' || !CURRENT || j.versionCode <= CURRENT) return null;
  return {
    versionCode: j.versionCode,
    version: j.version,
    sizeMb: typeof j.sizeMb === 'number' ? j.sizeMb : undefined,
    bytes: typeof j.bytes === 'number' ? j.bytes : undefined,
    notes: Array.isArray(j.notes) ? j.notes.filter((x) => typeof x === 'string').slice(0, 6) : [],
  };
}

/** "Sonra" denen sürüm 3 gün sessiz kalır; daha yenisi çıkarsa hemen sorulur. */
export async function snoozed(u: Update) {
  const [code, at] = ((await db.getSetting('guncelleme_sonra')) ?? '').split(':').map(Number);
  return code === u.versionCode && Date.now() - at < SNOOZE_MS;
}
export const snooze = (u: Update) => db.setSetting('guncelleme_sonra', `${u.versionCode}:${Date.now()}`);

const dir = () => new Directory(Paths.cache, 'guncelleme');

/** Yarım kalan ya da kurulmuş sürümün dosyasını siler (67 MB boşuna durmasın). */
export function clearDownloads() {
  try {
    if (dir().exists) dir().delete();
  } catch {}
}

/** Yeni sürümü uygulamanın içinde indirir. Aynı sürüm tam indiyse yeniden indirmez. */
export async function downloadUpdate(u: Update, onProgress: (p: number) => void, signal: AbortSignal): Promise<File> {
  const d = dir();
  const file = new File(d, `Mihenk-${u.version}.apk`);
  if (file.exists && u.bytes && file.size === u.bytes) return file;
  clearDownloads();
  d.create({ intermediates: true, idempotent: true });
  const done = await File.createDownloadTask(UPDATE_URL, file, {
    signal,
    onProgress: ({ bytesWritten, totalBytes }) => {
      const total = totalBytes > 0 ? totalBytes : (u.bytes ?? 0);
      if (total > 0) onProgress(Math.min(1, bytesWritten / total));
    },
  }).downloadAsync();
  if (!done || !file.exists || (u.bytes && file.size !== u.bytes)) {
    clearDownloads();
    throw new Error('eksik indirme');
  }
  return file;
}

/** Android'in kurulum ekranını açar. İmzayı Android denetler; onaysız kurulum yapılamaz. */
export async function installUpdate(file: File) {
  await viewFile(file, 'application/vnd.android.package-archive');
}
