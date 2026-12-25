import type { DocRef } from './api';
import type { Comparison, Conversation, Message } from './db';
export type { Comparison, Conversation, Message };

/** db.ts'in tarayıcı karşılığı: sohbetler yalnız bu tarayıcıda (IndexedDB) durur. Gizli sekmede sekme kapanınca silinir. */
type Tablo = 'conversations' | 'messages' | 'kv';
let ac: Promise<IDBDatabase> | null = null;
const db = () =>
  (ac ??= new Promise<IDBDatabase>((ok, hata) => {
    const r = indexedDB.open('mihenk', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('conversations', { keyPath: 'id' });
      r.result.createObjectStore('messages', { keyPath: 'id' }).createIndex('conv', 'conversationId');
      r.result.createObjectStore('kv');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => hata(r.error);
  }));

/** Tek işlem: hepsi yazılır ya da hiçbiri */
async function islem<T>(t: Tablo[], kip: IDBTransactionMode, fn: (s: (t: Tablo) => IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const d = await db();
  return new Promise((ok, hata) => {
    const tx = d.transaction(t, kip);
    const r = fn((x) => tx.objectStore(x));
    tx.oncomplete = () => ok((r ? r.result : undefined) as T);
    tx.onerror = tx.onabort = () => hata(tx.error);
  });
}
const degistir = (t: Tablo, id: string, y: object) =>
  islem<void>([t], 'readwrite', (s) => {
    const r = s(t).get(id);
    r.onsuccess = () => r.result && s(t).put({ ...r.result, ...y });
  });

export const newId = (): string => crypto.randomUUID();

export async function listConversations(): Promise<Conversation[]> {
  const l = await islem<Conversation[]>(['conversations'], 'readonly', (s) => s('conversations').getAll());
  return l.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 200);
}
export async function createConversation(title: string, model: string): Promise<Conversation> {
  const c = { id: newId(), title, model, updatedAt: Date.now() };
  await islem(['conversations'], 'readwrite', (s) => void s('conversations').put(c));
  return c;
}
export const touchConversation = (id: string, model: string) => degistir('conversations', id, { model, updatedAt: Date.now() });
export const renameConversation = (id: string, title: string) => degistir('conversations', id, { title });

export const deleteConversation = (id: string) =>
  islem<void>(['conversations', 'messages', 'kv'], 'readwrite', (s) => {
    s('conversations').delete(id);
    s('kv').delete(`doc:${id}`);
    const r = s('messages').index('conv').openKeyCursor(IDBKeyRange.only(id));
    r.onsuccess = () => {
      if (!r.result) return;
      s('messages').delete(r.result.primaryKey);
      r.result.continue();
    };
  });
export const deleteAllConversations = () =>
  islem<void>(['conversations', 'messages'], 'readwrite', (s) => {
    s('conversations').clear();
    s('messages').clear();
  });

export async function getMessages(conversationId: string): Promise<Message[]> {
  const l = await islem<Message[]>(['messages'], 'readonly', (s) => s('messages').index('conv').getAll(conversationId));
  return l.sort((a, b) => a.createdAt - b.createdAt);
}
export const saveMessage = (m: Message) => islem<void>(['messages'], 'readwrite', (s) => void s('messages').put(m));
export const saveComparisons = (id: string, comparisons: Comparison[]) => degistir('messages', id, { comparisons });
export const deleteMessage = (id: string) => islem<void>(['messages'], 'readwrite', (s) => void s('messages').delete(id));

export async function getSetting(k: string): Promise<string | null> {
  return (await islem<string | undefined>(['kv'], 'readonly', (s) => s('kv').get(k))) ?? null;
}
export const setSetting = (k: string, v: string) => islem<void>(['kv'], 'readwrite', (s) => void s('kv').put(v, k));

export async function getConversationDoc(id: string): Promise<DocRef | null> {
  try {
    const v = await getSetting(`doc:${id}`);
    return v ? (JSON.parse(v) as DocRef) : null;
  } catch {
    return null;
  }
}
export const setConversationDoc = (id: string, doc: DocRef | null) =>
  doc ? setSetting(`doc:${id}`, JSON.stringify(doc)) : islem<void>(['kv'], 'readwrite', (s) => void s('kv').delete(`doc:${id}`));

export async function getDeviceId(): Promise<string> {
  let id = await getSetting('device_id');
  if (!id) {
    id = newId();
    await setSetting('device_id', id);
  }
  return id;
}
