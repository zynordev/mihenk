import type { File } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';

/** Dosyayı ilgili Android uygulamasında açar (PDF okuyucu ya da kurulum ekranı). */
export async function viewFile(file: File, type: string) {
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: file.contentUri, type, flags: 1 }); // 1: okuma izni ver
}
