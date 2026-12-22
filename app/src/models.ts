export type ModelId =
  | 'magibu-melez'
  | 'kivilcim-bilge-9b'
  | 'tigin-9b'
  | 'ersa-bilge-9b'
  | 'cisimcik-4b'
  | 'vorn-3b'
  | 'kumru-2b'
  | 'bilge-gemma3-27b-it';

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
  {
    id: 'tigin-9b',
    name: 'Tigin-9B-Instruct',
    maker: 'OrkhonAI',
    size: '9B',
    description: 'Bilge-9B-Base üzerine eğitilmiş Türkçe sohbet modeli.',
    backend: 'cpu',
    available: true,
    supportsImage: false,
    supportsWebSearch: false,
    supportsThinking: false,
    license: 'Bilge Topluluk Lisansı 1.0',
    url: 'https://huggingface.co/OrkhonAI/Tigin-9B-Instruct',
    builtWithBilge: true,
    group: 'Deneysel · işlemcide',
  },
  {
    id: 'kivilcim-bilge-9b',
    name: 'Kıvılcım-Bilge-9B-Instruct-TR',
    maker: 'merterbak',
    size: '9B',
    description: 'Bilge-9B-Base üzerine eğitilmiş Türkçe talimat modeli.',
    backend: 'cpu',
    available: true,
    supportsImage: false,
    supportsWebSearch: false,
    supportsThinking: false,
    license: 'Bilge Topluluk Lisansı 1.0',
    url: 'https://huggingface.co/merterbak/Kivilcim-Bilge-9B-Instruct-TR',
    builtWithBilge: true,
    group: 'Deneysel · işlemcide',
  },
  {
    id: 'ersa-bilge-9b',
    name: 'Ersa-Bilge-9B-Chat-TR',
    maker: 'ersaayan',
    size: '9B',
    description: 'Bilge-9B-Base üzerine eğitilmiş Türkçe sohbet modeli.',
    backend: 'cpu',
    available: true,
    supportsImage: false,
    supportsWebSearch: false,
    supportsThinking: false,
    license: 'Bilge Topluluk Lisansı 1.0',
    url: 'https://huggingface.co/ersaayan/Ersa-Bilge-9B-Chat-TR',
    builtWithBilge: true,
    group: 'Deneysel · işlemcide',
  },
  {
    id: 'cisimcik-4b',
    name: 'Cisimcik-4B',
    maker: 'Cisimcik',
    size: '4B',
    description: 'Küçük ve hızlı Türkçe model.',
    backend: 'cpu',
    available: true,
    supportsImage: false,
    supportsWebSearch: false,
    supportsThinking: false,
    license: 'Apache 2.0',
    url: 'https://huggingface.co/cisimcik/cisimcik-4b',
    group: 'Deneysel · işlemcide',
  },
  {
    id: 'vorn-3b',
    name: 'Vorn-1.0-3B',
    maker: 'Polyvorn',
    size: '3B',
    description: 'Kod ve matematik odaklı küçük model; cevaplamadan önce kısaca düşünür.',
    backend: 'cpu',
    available: true,
    supportsImage: false,
    supportsWebSearch: false,
    supportsThinking: false,
    license: 'Apache 2.0',
    url: 'https://huggingface.co/Polyvorn/Vorn-1.0-3B',
    group: 'Deneysel · işlemcide',
  },
  {
    id: 'kumru-2b',
    name: 'Kumru-2B',
    maker: 'VNGRS',
    size: '2B',
    description: 'En küçük ve en hızlı model; kısa sorular için.',
    backend: 'cpu',
    available: true,
    supportsImage: false,
    supportsWebSearch: false,
    supportsThinking: false,
    license: 'Apache 2.0',
    url: 'https://huggingface.co/vngrs/Kumru-2B',
    group: 'Deneysel · işlemcide',
  },
  {
    id: 'bilge-gemma3-27b-it',
    name: 'Bilge-gemma3-27B-it',
    maker: 'TÜBİTAK BİLGEM',
    size: '27B',
    description: 'Açık kaynak Türkçe sohbet modeli. Ekran kartı gerektirir; hazırlanıyor.',
    backend: 'cpu',
    available: false,
    supportsImage: false,
    supportsWebSearch: false,
    supportsThinking: false,
    license: 'Gemma Kullanım Koşulları + Bilge Ek Koşulları',
    url: 'https://huggingface.co/BILGEM-AI',
    builtWithBilge: true,
    group: 'Yakında',
  },
];

export const DEFAULT_MODEL: ModelId = 'magibu-melez';

export function getModel(id: string | null | undefined): ModelInfo {
  // Eski kayıtlardaki 'bilge-27b-it' gibi kimlikler varsayılana düşer
  return MODELS.find((m) => m.id === id) ?? MODELS[0];
}
