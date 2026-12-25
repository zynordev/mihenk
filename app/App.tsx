import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, AppState, FlatList, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import * as Haptics from 'expo-haptics';
import { useFonts } from 'expo-font';
import { Barlow_400Regular } from '@expo-google-fonts/barlow/400Regular';
import { Barlow_500Medium } from '@expo-google-fonts/barlow/500Medium';
import { Barlow_600SemiBold } from '@expo-google-fonts/barlow/600SemiBold';
import { Newsreader_400Regular } from '@expo-google-fonts/newsreader/400Regular';
import { Newsreader_500Medium } from '@expo-google-fonts/newsreader/500Medium';
import { IBMPlexMono_400Regular } from '@expo-google-fonts/ibm-plex-mono/400Regular';
import { Feather, Ionicons } from '@expo/vector-icons';
import { secilen } from './src/dosya';
import * as DocumentPicker from 'expo-document-picker';
import { ApiError, getStatus, quotaShare, type Quota, streamChat, uploadPdf, type DocRef, type HistoryTurn } from './src/api';
import * as db from './src/db';
import type { Conversation, Message } from './src/db';
import { DEFAULT_MODEL, getModel, useModels, type ModelId } from './src/models';
import { loadCatalog, refreshCatalog } from './src/katalog';
import { fonts, resolveTheme, ThemeContext, useColorScheme, useTheme, type ThemePref } from './src/theme';
import { MessageBubble } from './src/components/MessageBubble';
import { Composer, type Attachment, type ComposerHandle } from './src/components/Composer';
import { SettingsSheet } from './src/components/Panels';
import { DrawerContent } from './src/components/Kenar';
import { WebOneriler } from './src/components/WebOneriler';
import { Drawer } from './src/components/Drawer';
import { BrandMark } from './src/components/BrandMark';
import { VoiceMode, type AskHooks } from './src/components/VoiceMode';
import { OverlayContext } from './src/components/Overlay';
import { PressableScale, usePresence } from './src/components/Motion';
import { Intro } from './src/components/Intro';
import { UpdateSheet } from './src/components/UpdateSheet';
import { uzunYanit } from './src/arkaplan';
import { checkUpdate, clearDownloads, snooze, snoozed, type Update } from './src/update';

SplashScreen.preventAutoHideAsync().catch(() => {});

const SUGGESTIONS = [
  { icon: 'map-outline', text: 'Türkiye’nin en uzun 5 nehrini anlat' },
  { icon: 'document-text-outline', text: 'Kısa bir kira sözleşmesi PDF hazırla' },
  { icon: 'mail-outline', text: 'Bu e-postayı daha resmî bir dille yeniden yaz:' },
  { icon: 'partly-sunny-outline', text: 'Bugün İstanbul’da hava nasıl?' },
] as const;

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'İyi geceler, aklınızda ne var?';
  if (h < 12) return 'Günaydın, bugün ne yapalım?';
  if (h < 18) return 'İyi günler, nasıl yardımcı olabilirim?';
  return 'İyi akşamlar, neler konuşalım?';
}

const WEB = Platform.OS === 'web';

export default function App() {
  const system = useColorScheme();
  const [themePref, setThemePref] = useState<ThemePref>('system');
  const [ready, setReady] = useState(false);
  const theme = resolveTheme(themePref, system);
  const [fontsLoaded] = useFonts({
    Barlow_400Regular,
    Barlow_500Medium,
    Barlow_600SemiBold,
    Newsreader_400Regular,
    Newsreader_500Medium,
    IBMPlexMono_400Regular,
  });

  useEffect(() => {
    db.getSetting('theme')
      .then((v) => v && setThemePref(v as ThemePref))
      .finally(() => setReady(true));
  }, []);
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(theme.bg).catch(() => {});
  }, [theme.bg]);
  useEffect(() => {
    if (fontsLoaded && ready) SplashScreen.hideAsync().catch(() => {});
  }, [fontsLoaded, ready]);

  const changeTheme = (p: ThemePref) => {
    setThemePref(p);
    db.setSetting('theme', p);
  };

  if (!fontsLoaded || !ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeContext.Provider value={theme}>
          <StatusBar style={theme.dark ? 'light' : 'dark'} />
          <ChatScreen themePref={themePref} onTheme={changeTheme} />
        </ThemeContext.Provider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** Önceki mesajlardan sunucunun beklediği (soru, yanıt) çiftlerini çıkarır. */
function toHistory(msgs: Message[]): HistoryTurn[] {
  const out: HistoryTurn[] = [];
  for (let i = 0; i < msgs.length - 1; i++) {
    const a = msgs[i];
    const b = msgs[i + 1];
    // Bağlantısı yarıda kesilen yanıt da gider: kullanıcı onun devamını konuşuyor
    if (a.role === 'user' && b.role === 'assistant' && b.content) {
      out.push({ prompt: a.content, response: b.content });
      i++;
    }
  }
  return out.slice(-6);
}

function ChatScreen({ themePref, onTheme }: { themePref: ThemePref; onTheme: (p: ThemePref) => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();

  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  useModels(); // liste sunucudan yenilenince ekran da yenilenir
  const [modelId, setModelId] = useState<ModelId>(DEFAULT_MODEL);
  const [webSearch, setWebSearch] = useState(WEB); // web'de açık gelir; kullanıcı kapatırsa hatırlanır
  const [thinking, setThinking] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [quota, setQuota] = useState<number | null>(null); // Magibu'da bugün kalan pay, 0–1
  const [maxChars, setMaxChars] = useState(4000);
  const [sheet, setSheet] = useState<'none' | 'settings'>('none');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // Sohbete bağlı PDF (yeni sohbette ilk mesajla birlikte kaydedilir) ve yükleme ilerlemesi
  const [doc, setDoc] = useState<DocRef | null>(null);
  const [docProgress, setDocProgress] = useState<number | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [hello] = useState(greeting);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [feedbackDoneInChat, setFeedbackDoneInChat] = useState(false);
  const [overlayNode, setOverlayNode] = useState<ReactNode>(null);
  const hostRef = useRef<ComponentRef<typeof View>>(null);
  const overlayApi = useMemo(() => ({ show: setOverlayNode, hostRef }), []);

  const deviceId = useRef<string>('');
  const abortRef = useRef<AbortController | null>(null);
  const composerRef = useRef<ComposerHandle>(null);
  const conversationRef = useRef<Conversation | null>(conversation);
  conversationRef.current = conversation;
  const messagesRef = useRef<Message[]>(messages);
  messagesRef.current = messages;
  // Seçili model listeden kalkmış ya da kapatılmışsa varsayılana dönülür
  const { width: ekranW } = useWindowDimensions();
  const chosen = getModel(modelId);
  const model = chosen.available ? chosen : getModel(DEFAULT_MODEL);
  useEffect(() => {
    if (model.id !== modelId) setModelId(model.id);
  }, [model.id, modelId]);

  const lastToastRef = useRef<string | null>(toast);
  if (toast) lastToastRef.current = toast;
  const { mounted: toastMounted, progress: toastProgress } = usePresence(!!toast, { enterDuration: 240, exitDuration: 180 });
  const toastStyle = useAnimatedStyle(() => ({
    opacity: toastProgress.get(),
    transform: [{ translateY: (1 - toastProgress.get()) * 8 }],
  }));

  const { mounted: suggestionsMounted, progress: suggestionsProgress } = usePresence(!keyboardOpen, { enterDuration: 200, exitDuration: 150 });
  const suggestionsStyle = useAnimatedStyle(() => ({
    opacity: suggestionsProgress.get(),
    transform: [{ translateY: (1 - suggestionsProgress.get()) * 8 }],
  }));

  const feedbackCache = useRef(new Map<string, { key: string; info: { ask: boolean; model: string; prompt: string } }>());
  // Değerlendirme kartı ilk mesajda veya kısa selamlaşmada çıkmaz:
  // en az 3 tamamlanmış yanıtta ya da 2. turdan itibaren nitelikli (>=200 karakter) ilk yanıtta sorulur.
  const feedbackAskId = useMemo(() => {
    if (feedbackDoneInChat) return undefined;
    const done = messages.filter((m) => m.role === 'assistant' && !m.error && m.content.trim().length > 0);
    return done.find((m, idx) => idx >= 2 || (idx >= 1 && m.content.trim().length >= 200))?.id;
  }, [messages, feedbackDoneInChat]);
  const onFeedbackInteracted = useCallback(() => setFeedbackDoneInChat(true), []);
  const feedbackFor = (m: Message) => {
    const i = messages.findIndex((x) => x.id === m.id);
    let prompt = '';
    for (let j = i - 1; j >= 0; j--) if (messages[j].role === 'user') { prompt = messages[j].content; break; }
    const info = { ask: !WEB && m.id === feedbackAskId && !m.comparisons?.length, model: m.model ?? conversation?.model ?? modelId, prompt };
    // Aynı içerik için aynı nesne: mesaj balonları (memo) akış sırasında boşuna yeniden çizilmesin
    const key = `${info.ask}|${info.model}|${prompt}`;
    const prev = feedbackCache.current.get(m.id);
    if (prev && prev.key === key) return prev.info;
    feedbackCache.current.set(m.id, { key, info });
    return info;
  };

  useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const b = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(id);
  }, [toast]);

  // İlk açılış tanıtımı ve yeni sürüm uyarısı (tanıtım açıkken uyarı bekler)
  const [intro, setIntro] = useState(false);
  const [introSeen, setIntroSeen] = useState(false);
  const [consented, setConsented] = useState(false); // veriyi yapay zekâ hizmetlerine gönderme onayı
  const [update, setUpdate] = useState<Update | null>(null);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [updateNow, setUpdateNow] = useState(false); // Ayarlar'dan istendiyse sormadan indirmeye başlar
  const lastCheck = useRef(0);
  const lookForUpdate = useCallback(async () => {
    if (Date.now() - lastCheck.current < 6 * 3600 * 1000) return;
    lastCheck.current = Date.now();
    try {
      const u = await checkUpdate();
      setUpdate(u);
      if (!u) clearDownloads();
      else if (!(await snoozed(u))) setUpdateOpen(true);
    } catch {
      lastCheck.current = 0; // internet yoksa bir sonraki açılışta yeniden denenir
    }
  }, []);
  useEffect(() => {
    Promise.all([db.getSetting('tanitim'), db.getSetting('onay')]).then(([seen, ok]) => {
      setIntroSeen(seen === '1');
      setConsented(ok === '1');
      setIntro(seen !== '1' || ok !== '1');
    });
    lookForUpdate();
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') return;
      lookForUpdate();
      refreshCatalog();
    });
    return () => sub.remove();
  }, [lookForUpdate]);
  const manualCheck = async () => {
    try {
      const u = await checkUpdate();
      setUpdate(u);
      setSheet('none');
      if (u) {
        setUpdateNow(true);
        setUpdateOpen(true);
      } else setToast('Mihenk güncel');
    } catch {
      setSheet('none');
      setToast('Sürüm bilgisi alınamadı');
    }
  };

  const refreshConversations = useCallback(() => db.listConversations().then(setConversations), []);

  useEffect(() => {
    (async () => {
      deviceId.current = await db.getDeviceId();
      await loadCatalog();
      const saved = await db.getSetting('model');
      const known = !saved || getModel(saved).available;
      if (saved && known) setModelId(saved);
      // Liste ilk kez iniyorsa kayıtlı seçim ancak o zaman tanınır
      refreshCatalog().then(() => !known && getModel(saved).available && setModelId((m) => (m === DEFAULT_MODEL ? saved! : m)));
      const w = await db.getSetting('web');
      setWebSearch(w == null ? WEB : w === '1');
      setThinking((await db.getSetting('thinking')) === '1');
      refreshConversations();
      try {
        const s = await getStatus(deviceId.current);
        setQuota(quotaShare(s));
        if (s.maxInputChars) setMaxChars(s.maxInputChars);
      } catch {}
    })();
  }, [refreshConversations]);

  const toggleWeb = () =>
    setWebSearch((v) => {
      db.setSetting('web', v ? '0' : '1');
      return !v;
    });
  const toggleThinking = () =>
    setThinking((v) => {
      db.setSetting('thinking', v ? '0' : '1');
      return !v;
    });

  const pickModel = (id: ModelId) => {
    setModelId(id);
    db.setSetting('model', id);
    setSheet('none');
  };

  const newChat = useCallback(() => {
    abortRef.current?.abort();
    setFeedbackDoneInChat(false);
    abortRef.current = null;
    setBusyId(null);
    setStatus(null);
    feedbackCache.current.clear();
    conversationRef.current = null;
    messagesRef.current = [];
    setConversation(null);
    setMessages([]);
    setDoc(null);
    setDrawerOpen(false);
  }, []);

  const openChat = async (c: Conversation) => {
    abortRef.current?.abort();
    setFeedbackDoneInChat(false);
    abortRef.current = null;
    setBusyId(null);
    setStatus(null);
    feedbackCache.current.clear();
    conversationRef.current = c;
    setConversation(c);
    const loaded = await db.getMessages(c.id);
    if (conversationRef.current?.id !== c.id) return;
    messagesRef.current = loaded;
    setMessages(loaded);
    setDoc(await db.getConversationDoc(c.id));
    if (getModel(c.model).available) setModelId(c.model as ModelId);
    setDrawerOpen(false);
    const ratingChecks = await Promise.all(
      loaded.filter((m) => m.role === 'assistant').map((m) => db.getSetting(`rating:${m.id}`)),
    );
    if (ratingChecks.some((v) => v === '1' || v === '-1' || v === 'x')) setFeedbackDoneInChat(true);
  };

  /** Asistan yanıtını üretir; userMsg zaten veritabanında olmalı. */
  const generate = async (conv: Conversation, prior: Message[], userMsg: Message, image?: string, hooks?: AskHooks, docId?: string) => {
    const convModel = getModel(conv.model);
    const effectiveWeb = convModel.supportsWebSearch && webSearch;
    const effectiveThink = convModel.supportsThinking && thinking;
    const assistant: Message = { id: db.newId(), conversationId: conv.id, role: 'assistant', content: '', model: conv.model, createdAt: Date.now() + 1 };
    const nextList = [...prior, userMsg, assistant];
    if (conversationRef.current?.id === conv.id) {
      messagesRef.current = nextList;
      setMessages(nextList);
    }
    setBusyId(assistant.id);
    setStatus(effectiveWeb ? 'Web’de aranıyor' : effectiveThink ? 'Düşünüyor' : 'Yanıt hazırlanıyor');

    const ac = new AbortController();
    abortRef.current = ac;
    let content = '';
    let shown = '';
    let thought = '';
    let sources: Message['sources'] = null;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let paceTimer: ReturnType<typeof setInterval> | null = null;
    let reduceMotion = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        reduceMotion = v;
      })
      .catch(() => {});

    const render = (text: string) => {
      if (conversationRef.current?.id !== conv.id) return;
      setMessages((ms) => ms.map((m) => (m.id === assistant.id ? { ...m, content: text, thinking: thought || null, sources } : m)));
    };
    const safeSlice = (src: string, len: number) => {
      if (len >= src.length) return src;
      const code = src.charCodeAt(len - 1);
      // Emoji / surrogate ciftini ortadan bolme
      if (code >= 0xd800 && code <= 0xdbff) return src.slice(0, len + 1);
      return src.slice(0, len);
    };
    const stopPace = () => {
      if (paceTimer) {
        clearInterval(paceTimer);
        paceTimer = null;
      }
    };
    const flushMeta = () => {
      flushTimer = null;
      render(shown);
    };
    const scheduleMeta = () => {
      if (!flushTimer) flushTimer = setTimeout(flushMeta, 50);
    };
    const tickPace = () => {
      if (ac.signal.aborted) {
        stopPace();
        return;
      }
      if (reduceMotion) {
        shown = content;
        render(shown);
        stopPace();
        return;
      }
      const rem = content.length - shown.length;
      if (rem <= 0) {
        stopPace();
        return;
      }
      // Kucuk farklarda yumusak akis, buyuk patlamalarda gecikme birikmesin diye uyarlanir hiz
      const step = rem <= 8 ? 2 : rem <= 24 ? 3 : rem <= 80 ? Math.ceil(rem / 10) : Math.ceil(rem / 6);
      shown = safeSlice(content, shown.length + step);
      render(shown);
    };
    const scheduleText = () => {
      if (reduceMotion) {
        shown = content;
        scheduleMeta();
        return;
      }
      if (!paceTimer) {
        tickPace();
        if (shown.length < content.length) paceTimer = setInterval(tickPace, 24);
      }
    };

    const bitti = hooks ? null : uzunYanit(); // sesli sohbette yanıt zaten okunur
    let error: string | null = null;
    try {
      await streamChat(
        { model: conv.model as ModelId, text: userMsg.content, history: toHistory(prior), webSearch: effectiveWeb, thinking: effectiveThink, image, docId, pdf: !hooks },
        {
          // Sayaç Magibu içindir; işlemci modellerinin ayrı sınırı var
          onStart: (d) => d.remaining != null && convModel.backend === 'magibu' && setQuota(quotaShare(d)),
          onQueue: (p) => setStatus(`Sırada ${p}. kişisiniz`),
          onDoc: (d) => setStatus(d.partial ? 'Belgenin ilgili bölümleri okunuyor' : 'Belge okunuyor'),
          onSearch: (tool) => setStatus(tool || 'Web’de aranıyor'),
          onSources: (s) => {
            if (s.length) sources = s;
            setStatus('Yanıt yazılıyor');
            scheduleMeta();
          },
          onThinking: (x) => {
            thought += x;
            setStatus('Düşünüyor');
            scheduleMeta();
          },
          onToken: (x) => {
            content += x;
            hooks?.onToken(x);
            scheduleText();
          },
          // Sayaç Magibu içindir; işlemci modellerinin ayrı sınırı var
          onDone: (d) => d.remaining != null && convModel.backend === 'magibu' && setQuota(quotaShare(d)),
        },
        deviceId.current,
        ac.signal,
      );
    } catch (e) {
      error = e instanceof ApiError ? e.message : 'Beklenmeyen bir hata oluştu.';
      // Sunucu PDF'i 1 saat kullanılmayınca siler: kaydı da bırakırız, kullanıcı yeniden ekler
      if (e instanceof ApiError && e.code === 'pdf_expired') {
        if (conversationRef.current?.id === conv.id) setDoc(null);
        db.setConversationDoc(conv.id, null).catch(() => {});
      }
    }
    if (flushTimer) clearTimeout(flushTimer);
    stopPace();
    // Normal bitiste son kalan birkaç karakteri hizlica akit (en fazla ~180ms)
    if (!ac.signal.aborted && !error && !reduceMotion && shown.length < content.length) {
      for (let i = 0; i < 8 && shown.length < content.length && !ac.signal.aborted; i++) {
        await new Promise((r) => setTimeout(r, 22));
        if (ac.signal.aborted) break;
        const rem = content.length - shown.length;
        const step = Math.max(4, Math.ceil(rem / (8 - i)));
        shown = safeSlice(content, shown.length + step);
        render(shown);
      }
    }
    if (ac.signal.aborted && !content) error = error ?? 'Yanıt durduruldu.';
    hooks?.onEnd(error && !(ac.signal.aborted && hooks) ? error : null);
    if (!error) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

    const final: Message = { ...assistant, content, thinking: thought || null, sources, error };
    if (conversationRef.current?.id === conv.id) {
      setMessages((ms) => ms.map((m) => (m.id === assistant.id ? final : m)));
    }
    await db.saveMessage(final);
    bitti?.(ac.signal.aborted ? null : error ? 'hata' : /<pdf>/i.test(content) ? 'pdf' : 'yanit');
    await db.touchConversation(conv.id, conv.model);
    refreshConversations();
    if (abortRef.current === ac) {
      abortRef.current = null;
      setBusyId(null);
      setStatus(null);
    }
  };

  /** PDF yalnızca Magibu (görsel destekli) modelle kullanılır; işlemci modelleri belgeyi görmez. */
  const activeDoc = getModel(modelId).supportsImage ? doc : null;

  const pickPdf = async (birakilan?: File) => {
    if (docProgress != null) return;
    let src: ReturnType<typeof secilen> | null = null;
    try {
      // Seçici dosyayı önbelleğe kopyalar ve gerçek adını verir
      const res = birakilan ? null : await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
      const asset = birakilan ? { name: birakilan.name, size: birakilan.size, file: birakilan, uri: '', lastModified: birakilan.lastModified } : res?.assets?.[0];
      if (!asset) return;
      const name = asset.name || 'belge';
      const f = (src = secilen(asset));
      const size = f.size;
      if (size > 20 * 1024 * 1024) return setToast('Dosya en fazla 20 MB olabilir.');
      setDocProgress(0);
      const ref = await uploadPdf(
        { name, size, upload: f.upload, arrayBuffer: f.arrayBuffer },
        deviceId.current,
        (x) => setDocProgress(x),
      );
      setDoc(ref);
      if (conversation) await db.setConversationDoc(conversation.id, ref);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e) {
      if (!(e instanceof ApiError)) console.warn('pdf pick failed', String(e));
      setToast(e instanceof ApiError ? e.message : 'Dosya eklenemedi.');
    } finally {
      src?.sil();
      setDocProgress(null);
    }
  };

  const clearDoc = () => {
    setDoc(null);
    if (conversation) db.setConversationDoc(conversation.id, null).catch(() => {});
  };

  const send = async (text: string, image?: Attachment, hooks?: AskHooks) => {
    if (abortRef.current) return;
    const d = activeDoc;
    if (!text && d) text = 'Bu belgeyi özetle.';
    if (!text && image) text = 'Bu görselde ne var? Soruysa çöz.';
    if (!text) return;
    if (WEB && !consented) {
      setConsented(true); // bildirim yazma kutusunun altında duruyordu
      db.setSetting('onay', '1');
    }
    let conv = conversationRef.current;
    const prior = messagesRef.current;
    if (!conv) {
      conv = await db.createConversation(text.replace(/\s+/g, ' ').slice(0, 48), modelId);
      conversationRef.current = conv;
      setConversation(conv);
      if (d) await db.setConversationDoc(conv.id, d);
    } else if (conv.model !== modelId) {
      conv = { ...conv, model: modelId };
      conversationRef.current = conv;
      setConversation(conv);
    }
    const userMsg: Message = {
      id: db.newId(),
      conversationId: conv.id,
      role: 'user',
      content: text,
      imageUri: image?.uri ?? null,
      docName: d?.name ?? null,
      createdAt: Date.now(),
    };
    await db.saveMessage(userMsg);
    await generate(conv, prior, userMsg, image?.dataUrl, hooks, d?.id);
  };

  const retry = async (assistantId: string) => {
    const conv = conversationRef.current;
    const currentMsgs = messagesRef.current;
    if (!conv || busyId || abortRef.current) return;
    const idx = currentMsgs.findIndex((m) => m.id === assistantId);
    const userMsg = currentMsgs[idx - 1];
    if (idx < 1 || userMsg?.role !== 'user') return;
    await db.deleteMessage(assistantId);
    // Görseller yeniden gönderilmez; yeniden oluşturma yalnızca metinle yapılır.
    await generate({ ...conv, model: modelId }, currentMsgs.slice(0, idx - 1), userMsg, undefined, undefined, userMsg.docName ? activeDoc?.id : undefined);
  };
  const retryRef = useRef(retry);
  retryRef.current = retry;
  const onRetry = useCallback((id: string) => {
    retryRef.current(id);
  }, []);

  /** Mihenk: aynı soruyu, aynı geçmişle başka bir modele sorar; cevap ilkinin altında durur. */
  const compare = async (messageId: string, target: ModelId) => {
    const currentMsgs = messagesRef.current;
    const convId = conversationRef.current?.id;
    const idx = currentMsgs.findIndex((m) => m.id === messageId);
    const userMsg = currentMsgs[idx - 1];
    if (busyId || abortRef.current || idx < 1 || userMsg?.role !== 'user') return;
    const others = (currentMsgs[idx].comparisons ?? []).filter((c) => c.model !== target);
    const id = db.newId();
    let content = '';
    let thought = '';
    let error: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const list = (): db.Comparison[] => [...others, { id, model: target, content, thinking: thought || null, error }];
    const flush = () => {
      timer = null;
      if (conversationRef.current?.id !== convId) return;
      setMessages((ms) => ms.map((m) => (m.id === messageId ? { ...m, comparisons: list() } : m)));
    };
    const ac = new AbortController();
    abortRef.current = ac;
    setBusyId(id);
    setStatus('Yanıt hazırlanıyor');
    flush();
    const bitti = uzunYanit();
    const onUsage = (d: Quota) => {
      if (d.remaining != null && getModel(target).backend === 'magibu') setQuota(quotaShare(d));
    };
    try {
      // Karşılaştırma cevabı modelin kendi bilgisiyle yazılır: web araması ve düşünme kapalı
      await streamChat(
        { model: target, text: userMsg.content, history: toHistory(currentMsgs.slice(0, idx - 1)), webSearch: false, thinking: false },
        {
          onStart: onUsage,
          onDone: onUsage,
          onQueue: (n) => setStatus(`Sırada ${n}. kişisiniz`),
          onThinking: (x) => {
            thought += x;
            setStatus('Düşünüyor');
            if (!timer) timer = setTimeout(flush, 50);
          },
          onToken: (x) => {
            content += x;
            if (!timer) timer = setTimeout(flush, 50);
          },
        },
        deviceId.current,
        ac.signal,
      );
    } catch (e) {
      error = e instanceof ApiError ? e.message : 'Beklenmeyen bir hata oluştu.';
    }
    if (timer) clearTimeout(timer);
    if (!content && !error) error = ac.signal.aborted ? 'Yanıt durduruldu.' : 'Model boş yanıt verdi.';
    flush();
    if (!error) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    await db.saveComparisons(messageId, list()).catch(() => {});
    bitti(ac.signal.aborted ? null : error ? 'hata' : 'yanit');
    // Bu sırada yeni bir yanıt başladıysa onun durumuna dokunmayız
    if (abortRef.current === ac) {
      abortRef.current = null;
      setBusyId(null);
      setStatus(null);
    }
  };
  const compareRef = useRef(compare);
  compareRef.current = compare;
  const onCompare = useCallback((id: string, target: ModelId) => {
    compareRef.current(id, target);
  }, []);

  const stop = () => abortRef.current?.abort();

  const reversed = useMemo(() => [...messages].reverse(), [messages]);
  const lastAssistantId = reversed.find((m) => m.role === 'assistant')?.id;
  const empty = messages.length === 0;

  return (
    <Drawer
      open={drawerOpen}
      onOpenChange={setDrawerOpen}
      drawer={
        <DrawerContent
          items={conversations}
          currentId={conversation?.id ?? null}
          onOpen={openChat}
          onNew={newChat}
          onDelete={async (c) => {
            await db.deleteConversation(c.id);
            if (c.id === conversation?.id) newChat();
            refreshConversations();
          }}
          {...(WEB ? { quota } : null)}
          onSettings={() => {
            setDrawerOpen(false);
            setSheet('settings');
          }}
        />
      }
    >
      <View style={[styles.header, { paddingTop: insets.top + 4 }, WEB && { height: 52, paddingTop: 0, paddingBottom: 0, paddingLeft: 56, paddingRight: 14 }]}>
        {WEB ? null : (
        <PressableScale
          onPress={() => {
            Keyboard.dismiss();
            setDrawerOpen(true);
          }}
          hitSlop={6}
          activeScale={0.94}
          style={({ pressed }) => [styles.headerBtn, pressed && { backgroundColor: t.hover }]}
          accessibilityLabel="Sohbetler"
        >
          <Ionicons name="reorder-two-outline" size={28} color={t.text} />
        </PressableScale>
        )}
        {!empty ? (
          <Text numberOfLines={1} style={[styles.headerTitle, { color: t.text }, WEB && { textAlign: 'left', fontSize: 15 }]}>
            {conversation?.title ?? ''}
          </Text>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        <PressableScale
          onPress={newChat}
          disabled={empty}
          hitSlop={6}
          activeScale={0.94}
          style={({ pressed }) => [styles.headerBtn, WEB && ekranW >= 900 && { display: 'none' as const }, { opacity: empty ? 0 : 1 }, pressed && { backgroundColor: t.hover }]}
          accessibilityLabel="Yeni sohbet"
        >
          <Feather name="edit" size={20} color={t.text} />
        </PressableScale>
      </View>

      <OverlayContext.Provider value={overlayApi}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <View style={{ flex: 1 }}>
            {empty ? (
              <ScrollView
                key="empty"
                style={{ flex: 1 }}
                contentContainerStyle={[styles.empty, keyboardOpen && styles.emptyKb, WEB && styles.webBas]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                bounces={false}
              >
                <BrandMark size={WEB ? 38 : keyboardOpen ? 40 : 52} />
                <Text style={[styles.hello, { color: t.text }, keyboardOpen && { fontSize: 24, lineHeight: 31 }, WEB && { fontSize: ekranW < 600 ? 27 : 38, lineHeight: ekranW < 600 ? 34 : 48, letterSpacing: -0.8 }]}>{hello}</Text>
                {suggestionsMounted && !WEB ? (
                  <Animated.View
                    pointerEvents={!keyboardOpen ? 'auto' : 'none'}
                    style={[styles.suggestions, suggestionsStyle]}
                  >
                    {SUGGESTIONS.map((s) => (
                      <Pressable
                        key={s.text}
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          if (s.text.endsWith(':')) {
                            composerRef.current?.setText(s.text + ' ');
                            composerRef.current?.focus();
                          } else send(s.text);
                        }}
                        disabled={!model.available || !!busyId}
                        style={({ pressed }) => [
                          styles.suggestion,
                          { borderColor: t.border, backgroundColor: pressed ? t.hover : t.surface },
                        ]}
                      >
                        <Ionicons name={s.icon} size={18} color={t.accent} />
                        <Text style={[styles.suggestionText, { color: t.text }]} numberOfLines={2}>
                          {s.text}
                        </Text>
                      </Pressable>
                    ))}
                  </Animated.View>
                ) : null}
              </ScrollView>
            ) : (
              <FlatList
                key="list"
                inverted
                data={reversed}
                keyExtractor={(m) => m.id}
                contentContainerStyle={styles.list}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="interactive"
                renderItem={({ item, index }) => {
                  const comparing = !!busyId && !!item.comparisons?.some((c) => c.id === busyId);
                  const question = reversed[index + 1];
                  // Görselli sorular yalnız Magibu'da çalışır; onlarda karşılaştırma yok
                  const comparable = item.role === 'assistant' && question?.role === 'user' && !question.imageUri && !question.docName;
                  return (
                  <MessageBubble
                    message={item}
                    streaming={item.id === busyId}
                    status={item.id === busyId || comparing ? status : null}
                    onRetry={item.role === 'assistant' && item.id === lastAssistantId && !busyId ? onRetry : undefined}
                    feedback={item.role === 'assistant' && !item.error && item.id !== busyId ? feedbackFor(item) : undefined}
                    onFeedbackInteracted={onFeedbackInteracted}
                    onCompare={comparable ? onCompare : undefined}
                    compareDisabled={!!busyId}
                    compareBusyId={comparing ? busyId : null}
                    question={question?.content}
                  />
                  );
                }}
              />
            )}

            {toastMounted && lastToastRef.current ? (
              <Animated.View
                pointerEvents="none"
                style={[styles.toast, { backgroundColor: t.text }, toastStyle]}
              >
                <Text style={{ color: t.bg, fontFamily: fonts.sansMedium }}>{toast ?? lastToastRef.current}</Text>
              </Animated.View>
            ) : null}

            <View style={[styles.kolon, { paddingBottom: keyboardOpen ? 2 : Math.max(insets.bottom, 6) }]}>
              <Composer
                ref={composerRef}
                model={model}
                busy={!!busyId}
                maxChars={model.backend === 'cpu' ? Math.min(maxChars, 2000) : maxChars}
                webSearch={webSearch}
                thinking={thinking}
                onToggleWeb={toggleWeb}
                onToggleThinking={toggleThinking}
                onPickModel={pickModel}
                onSend={send}
                doc={doc}
                docProgress={docProgress}
                onPickPdf={() => pickPdf()}
                onDropFile={pickPdf}
                onClearDoc={clearDoc}
                onStop={stop}
                onError={setToast}
                onVoice={() => {
                  Keyboard.dismiss();
                  setVoiceOpen(true);
                }}
              />
              {!keyboardOpen && !(WEB && empty) ? (
                <Text style={[styles.disclaimer, { color: t.faint }]}>Yapay zekâ hata yapabilir. Önemli bilgileri doğrulayın.</Text>
              ) : null}
            </View>
            {WEB && empty ? (
              <WebOneriler
                onaylandi={consented}
                disabled={!model.available || !!busyId}
                onPick={(metin, gonder) => {
                  if (gonder) return void send(metin);
                  composerRef.current?.setText(metin);
                  composerRef.current?.focus();
                }}
              />
            ) : null}
            {/* Ekran içi katman: + menüsü ve model paneli burada, klavyenin hemen üstünde açılır */}
            <View ref={hostRef} style={StyleSheet.absoluteFill} pointerEvents="box-none" collapsable={false}>
              {overlayNode}
            </View>
          </View>
        </KeyboardAvoidingView>
      </OverlayContext.Provider>

      <VoiceMode
        visible={voiceOpen}
        modelName={model.name}
        onClose={() => {
          stop();
          setVoiceOpen(false);
        }}
        ask={(text, hooks) => {
          send(text, undefined, hooks);
        }}
        stopAnswer={stop}
      />
      <SettingsSheet
        visible={sheet === 'settings'}
        themePref={themePref}
        onTheme={onTheme}
        quota={quota}
        onDeleteAll={async () => {
          await db.deleteAllConversations();
          newChat();
          refreshConversations();
        }}
        updateAvailable={update?.version ?? null}
        onCheckUpdate={manualCheck}
        onShowIntro={() => {
          setSheet('none');
          setIntro(true);
        }}
        onClose={() => setSheet('none')}
      />
      <UpdateSheet
        update={update}
        visible={updateOpen && !intro && !voiceOpen}
        autoStart={updateNow}
        onLater={() => {
          setUpdateOpen(false);
          setUpdateNow(false);
          if (update) snooze(update);
        }}
      />
      <Intro
        visible={intro}
        consented={consented}
        consentOnly={introSeen && !consented}
        onDone={() => {
          setIntro(false);
          setIntroSeen(true);
          setConsented(true);
          db.setSetting('tanitim', '1');
          db.setSetting('onay', '1');
        }}
      />
    </Drawer>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 8 },
  headerBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 16.5, lineHeight: 22, fontFamily: fonts.sansSemi, letterSpacing: -0.1 },
  // inverted liste: Android scale:-1 ve iOS scaleY:-1 nedeniyle justifyContent:'flex-end' kisa sohbeti ustten baslatir.
  list: { ...(Platform.OS === 'web' ? { width: '100%', maxWidth: 768, alignSelf: 'center' } : null), flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 18 },
  /** Tarayıcıda geniş ekranda satırlar uzamasın */
  kolon: Platform.OS === 'web' ? { width: '100%', maxWidth: 768, alignSelf: 'center' } : {},
  webBas: { justifyContent: 'center', flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-end', gap: 14, paddingBottom: 26 },
  empty: { ...(Platform.OS === 'web' ? { width: '100%', maxWidth: 768, alignSelf: 'center' } : null), flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 16, gap: 16 },
  emptyKb: { paddingVertical: 12, gap: 12 },
  hello: { fontSize: 29, lineHeight: 37, textAlign: 'center', fontFamily: fonts.serif, letterSpacing: -0.3 },
  suggestions: { alignSelf: 'stretch', gap: 8, marginTop: 14 },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  suggestionText: { flex: 1, fontSize: 15, fontFamily: fonts.sans },
  disclaimer: { fontSize: 11.5, lineHeight: 16, letterSpacing: 0.1, textAlign: 'center', fontFamily: fonts.sans, marginBottom: 4 },
  toast: { alignSelf: 'center', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, marginBottom: 8 },
});
