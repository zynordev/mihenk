import { fetch } from 'expo/fetch';
import { LLM_BASE } from './config';
import * as db from './db';
import { applyCatalog, parseCatalog } from './models';

const KEY = 'model_katalogu';

/** Son indirilen listeyi yükler (açılışta, ağ beklemeden). */
export async function loadCatalog() {
  try {
    applyCatalog(parseCatalog(JSON.parse((await db.getSetting(KEY)) ?? 'null')));
  } catch {}
}

/** Sunucudaki güncel listeyi alır; alınamazsa eldeki liste kalır. */
export async function refreshCatalog() {
  try {
    const r = await fetch(`${LLM_BASE}/katalog`);
    if (!r.ok) return;
    const raw = await r.text();
    const models = parseCatalog(JSON.parse(raw));
    if (!models.some((m) => m.available)) return;
    applyCatalog(models);
    await db.setSetting(KEY, raw);
  } catch {}
}
