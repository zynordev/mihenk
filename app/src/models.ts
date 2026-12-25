import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/** Model kimlikleri sunucudaki listeden gelir */
export type ModelId = string;

/** magibu: Magibu'nun GPU sunucusu (site API'si) · cpu: bizim sunucudaki CPU modelleri */
export type Backend = 'magibu' | 'cpu';

export type ModelInfo = {
  id: ModelId;
  /** Modelin resmî adı (yapımcının verdiği gibi) */
  name: string;
  maker: string;
  /** Parametre sayısı, ör. "9B" */
  size: string;
  description: string;
  backend: Backend;
  /** Sunucu bu modeli şu an sunuyor mu? */
  available: boolean;
  supportsImage: boolean;
  supportsWebSearch: boolean;
  supportsThinking: boolean;
  license: string;
  /** Hugging Face sayfası */
  url: string;
  /** Bilge Topluluk Lisansı: "Bilge ile geliştirilmiştir" notu gerekir */
  builtWithBilge?: boolean;
  /** Menüde grup başlığı */
  group: string;
};

/**
 * Uygulamadaki bütün modeller. Liste sunucudan gelir (LLM_BASE/katalog) ve son hâli cihazda saklanır:
 * model eklemek ya da kapatmak için yeni APK gerekmez. Burada yalnız varsayılan model yazılıdır; liste
 * hiç alınamadıysa (ilk açılış, internet yok) uygulama onunla açılır.
 */
export const MODELS: ModelInfo[] = [
  {
    id: 'magibu-melez',
    name: 'Magibu Melez',
    maker: 'Magibu AI',
    size: '34B',
    description: 'Türkçe odaklı hibrit model. Web araması, görsel anlama ve düşünme kipi destekler.',
    backend: 'magibu',
    available: true,
    supportsImage: true,
    supportsWebSearch: true,
    supportsThinking: true,
    license: 'Apache 2.0',
    url: 'https://huggingface.co/alibayram/magibu-melez',
    group: 'Hızlı · ekran kartında',
  },
];

export const DEFAULT_MODEL: ModelId = 'magibu-melez';

let version = 0;
const listeners = new Set<() => void>();

/** Model listesi değişince bileşeni yeniden çizer. */
export function useModels() {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => version,
  );
}

/** Sunucudan gelen listeyi denetler; tanımadığı türdeki ya da eksik kayıtları atlar (ileride eklenecek alanlar için). */
export function parseCatalog(raw: unknown): ModelInfo[] {
  const list = (raw as { models?: unknown } | null)?.models;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  return list.flatMap((x: any) => {
    const text = ['id', 'name', 'maker', 'size', 'description', 'license', 'url', 'group'].every((k) => typeof x?.[k] === 'string');
    if (!text || !/^[a-z0-9.-]{2,60}$/.test(x.id) || seen.has(x.id) || !['magibu', 'cpu'].includes(x.backend) || !x.url.startsWith('https://')) return [];
    seen.add(x.id);
    return [
      {
        id: x.id, name: x.name, maker: x.maker, size: x.size, description: x.description, backend: x.backend, license: x.license, url: x.url, group: x.group,
        available: x.available === true,
        supportsImage: x.supportsImage === true,
        supportsWebSearch: x.supportsWebSearch === true,
        supportsThinking: x.supportsThinking === true,
        builtWithBilge: x.builtWithBilge === true,
      },
    ];
  });
}

/** Listeyi yerinde değiştirir. Kullanılabilir modeli olmayan bir liste (hatalı yayın) uygulanmaz. */
export function applyCatalog(all: ModelInfo[]) {
  // App Store henüz çalışmayan ("Yakında") özellikleri kabul etmiyor
  const models = Platform.OS === 'ios' ? all.filter((m) => m.available) : all;
  if (!models.some((m) => m.available) || JSON.stringify(models) === JSON.stringify(MODELS)) return false;
  MODELS.splice(0, MODELS.length, ...models);
  version++;
  listeners.forEach((f) => f());
  return true;
}

export function getModel(id: string | null | undefined): ModelInfo {
  const m = MODELS.find((x) => x.id === id);
  if (m) return m;
  if (!id) return MODELS[0];
  // Listeden kaldırılmış bir modelin eski cevapları başka modelin adıyla görünmesin
  return { ...MODELS[0], id, name: id, maker: '', size: '', description: '', backend: 'cpu', available: false, supportsImage: false, supportsWebSearch: false, supportsThinking: false, builtWithBilge: false, group: '' };
}
