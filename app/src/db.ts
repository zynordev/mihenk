import * as SQLite from 'expo-sqlite';
import * as Crypto from 'expo-crypto';
import type { DocRef, Source } from './api';

export type Conversation = { id: string; title: string; model: string; updatedAt: number };

export type Message = {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string | null;
  sources?: Source[] | null;
  imageUri?: string | null;
  /** Soru sorulurken sohbete bağlı PDF'in adı (yalnız gösterim için) */
  docName?: string | null;
  error?: string | null;
  /** Cevabı yazan model (eski kayıtlarda yok) */
  model?: string | null;
  /** Aynı soruya başka modellerin cevapları; sohbet geçmişine karışmaz */
  comparisons?: Comparison[] | null;
  createdAt: number;
};

export type Comparison = { id: string; model: string; content: string; thinking?: string | null; error?: string | null };

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

function db() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const d = await SQLite.openDatabaseAsync('sohbetler.db');
      await d.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS conversations (
          id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, model TEXT NOT NULL, updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS messages (
          id TEXT PRIMARY KEY NOT NULL,
          conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
          role TEXT NOT NULL, content TEXT NOT NULL, thinking TEXT, sources TEXT, image_uri TEXT, error TEXT,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
        CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL);
      `);
      // Sonradan eklenen sütunlar (önceki sürümden güncelleyenler için)
      const cols = (await d.getAllAsync<{ name: string }>('PRAGMA table_info(messages)')).map((c) => c.name);
      for (const c of ['model', 'comparisons', 'doc_name']) if (!cols.includes(c)) await d.execAsync(`ALTER TABLE messages ADD COLUMN ${c} TEXT`);
      return d;
    })();
  }
  return dbPromise;
}

export const newId = () => Crypto.randomUUID();

export async function listConversations(): Promise<Conversation[]> {
  const rows = await (await db()).getAllAsync<any>('SELECT * FROM conversations ORDER BY updated_at DESC LIMIT 200');
  return rows.map((r) => ({ id: r.id, title: r.title, model: r.model, updatedAt: r.updated_at }));
}

export async function createConversation(title: string, model: string): Promise<Conversation> {
  const c = { id: newId(), title, model, updatedAt: Date.now() };
  await (await db()).runAsync('INSERT INTO conversations (id, title, model, updated_at) VALUES (?, ?, ?, ?)', c.id, c.title, c.model, c.updatedAt);
  return c;
}

export async function touchConversation(id: string, model: string) {
  await (await db()).runAsync('UPDATE conversations SET updated_at = ?, model = ? WHERE id = ?', Date.now(), model, id);
}

export async function renameConversation(id: string, title: string) {
  await (await db()).runAsync('UPDATE conversations SET title = ? WHERE id = ?', title, id);
}

export async function deleteConversation(id: string) {
  const d = await db();
  const msgs = await d.getAllAsync<{ id: string; comparisons: string | null }>(
    'SELECT id, comparisons FROM messages WHERE conversation_id = ?',
    id,
  );
  const kvKeys: string[] = [`doc:${id}`];
  for (const m of msgs) {
    kvKeys.push(`rating:${m.id}`);
    if (m.comparisons) {
      try {
        const list = JSON.parse(m.comparisons) as Comparison[];
        for (const c of list) if (c?.id) kvKeys.push(`rating:${c.id}`);
      } catch {}
    }
  }
  await d.runAsync('DELETE FROM conversations WHERE id = ?', id);
  if (kvKeys.length) {
    const placeholders = kvKeys.map(() => '?').join(', ');
    await d.runAsync(`DELETE FROM kv WHERE k IN (${placeholders})`, ...kvKeys);
  }
}

export async function deleteAllConversations() {
  const d = await db();
  await d.runAsync('DELETE FROM conversations');
  await d.runAsync("DELETE FROM kv WHERE k LIKE 'doc:%' OR k LIKE 'rating:%'");
}

export async function getMessages(conversationId: string): Promise<Message[]> {
  const rows = await (await db()).getAllAsync<any>('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC', conversationId);
  return rows.map((r) => ({
    id: r.id,
    conversationId: r.conversation_id,
    role: r.role,
    content: r.content,
    thinking: r.thinking,
    sources: r.sources ? JSON.parse(r.sources) : null,
    imageUri: r.image_uri,
    error: r.error,
    model: r.model,
    comparisons: r.comparisons ? JSON.parse(r.comparisons) : null,
    docName: r.doc_name ?? null,
    createdAt: r.created_at,
  }));
}

export async function saveMessage(m: Message) {
  await (await db()).runAsync(
    `INSERT OR REPLACE INTO messages (id, conversation_id, role, content, thinking, sources, image_uri, error, model, comparisons, doc_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    m.id, m.conversationId, m.role, m.content, m.thinking ?? null,
    m.sources ? JSON.stringify(m.sources) : null, m.imageUri ?? null, m.error ?? null, m.model ?? null,
    m.comparisons?.length ? JSON.stringify(m.comparisons) : null, m.docName ?? null, m.createdAt,
  );
}

export async function saveComparisons(messageId: string, list: Comparison[]) {
  await (await db()).runAsync('UPDATE messages SET comparisons = ? WHERE id = ?', JSON.stringify(list), messageId);
}

export async function deleteMessage(id: string) {
  await (await db()).runAsync('DELETE FROM messages WHERE id = ?', id);
}

export async function getSetting(k: string): Promise<string | null> {
  const r = await (await db()).getFirstAsync<{ v: string }>('SELECT v FROM kv WHERE k = ?', k);
  return r?.v ?? null;
}

export async function setSetting(k: string, v: string) {
  await (await db()).runAsync('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)', k, v);
}

/** Sohbete bağlı PDF kaydı (kv tablosunda; boş değer = PDF yok). */
export async function getConversationDoc(conversationId: string): Promise<DocRef | null> {
  const v = await getSetting(`doc:${conversationId}`);
  try {
    return v ? (JSON.parse(v) as DocRef) : null;
  } catch {
    return null;
  }
}

export async function setConversationDoc(conversationId: string, doc: DocRef | null) {
  if (doc) await setSetting(`doc:${conversationId}`, JSON.stringify(doc));
  else await (await db()).runAsync('DELETE FROM kv WHERE k = ?', `doc:${conversationId}`);
}

/** Cihaza özel rastgele kimlik: sunucu günlük sınırı IP yerine bununla sayabilsin diye. Kişisel veri içermez. */
export async function getDeviceId(): Promise<string> {
  let id = await getSetting('device_id');
  if (!id) {
    id = newId();
    await setSetting('device_id', id);
  }
  return id;
}
