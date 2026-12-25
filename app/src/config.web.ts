// Tarayıcı sürümü sunucuyla aynı adresten konuşur (Caddy ilgili servise iletir): başka alan adına istek gitmez.
export const API_BASE = process.env.EXPO_PUBLIC_API_BASE ?? '';
export const LINKS = { privacy: 'https://bilge.bilgicoderteam.tr/gizlilik', terms: 'https://bilge.bilgicoderteam.tr/kosullar', site: 'https://hkyazilim.com.tr' };
export const LLM_BASE = process.env.EXPO_PUBLIC_LLM_BASE ?? '/llm';
export const VOICE_BASE = process.env.EXPO_PUBLIC_VOICE_BASE ?? '/ses';
