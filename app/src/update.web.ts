/** Web sürümü her açılışta zaten günceldir. */
export type { Update } from './update';
import type { Update } from './update';
export const SELF_UPDATE = false;
export const UPDATE_URL = '';
export const checkUpdate = async (): Promise<Update | null> => null;
export const snoozed = async (_u: Update) => true;
export const snooze = async (_u: Update) => {};
export const clearDownloads = () => {};
