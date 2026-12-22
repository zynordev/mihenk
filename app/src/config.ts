// Uygulamanın konuştuğu sunucu. API anahtarları burada değil, sunucuda durur.
export const API_BASE = process.env.EXPO_PUBLIC_API_BASE ?? 'https://bilge.bilgicoderteam.tr';

export const LINKS = {
  privacy: 'https://bilge.bilgicoderteam.tr/gizlilik',
  terms: 'https://bilge.bilgicoderteam.tr/kosullar',
  site: 'https://hkyazilim.com.tr',
};

// Ses servisi (konuşmayı yazıya çevirme ve seslendirme). Sunucuda Caddy /ses/* yolunu 127.0.0.1:8091'e iletir.
/** Bizim sunucuda işlemcide çalışan modeller (Kıvılcım, Tigin, Ersa, Cisimcik, Kumru) */
export const LLM_BASE = process.env.EXPO_PUBLIC_LLM_BASE ?? 'https://bilge.bilgicoderteam.tr/llm';
export const VOICE_BASE = process.env.EXPO_PUBLIC_VOICE_BASE ?? 'https://bilge.bilgicoderteam.tr/ses';
