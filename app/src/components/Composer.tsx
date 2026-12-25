import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ComponentRef } from 'react';
import { Image, Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  ZoomIn,
  ZoomOut,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { MODELS, type ModelId, type ModelInfo } from '../models';
import { ease, fonts, useTheme } from '../theme';
import { PlusMenu, type PlusItem } from './PlusMenu';
import { useOverlay } from './Overlay';
import { useDictation } from '../useDictation';
import { useYapistir } from '../yapistir';
import type { DocRef } from '../api';

export type Attachment = { uri: string; dataUrl: string };

export type ComposerHandle = { focus: () => void; setText: (s: string) => void };

type Props = {
  model: ModelInfo;
  busy: boolean;
  maxChars: number;
  webSearch: boolean;
  thinking: boolean;
  onToggleWeb: () => void;
  onToggleThinking: () => void;
  onPickModel: (id: ModelId) => void;
  onSend: (text: string, image?: Attachment) => void;
  /** Sohbete bağlı PDF (yalnız görsel destekleyen Magibu modelinde kullanılır) */
  doc: DocRef | null;
  /** PDF yüklenirken 0–1 arası ilerleme; yükleme yoksa null */
  docProgress: number | null;
  onPickPdf: () => void;
  /** Tarayıcıda yapıştırılan ya da bırakılan belge */
  onDropFile: (f: File) => void;
  onClearDoc: () => void;
  onStop: () => void;
  onError: (msg: string) => void;
  onVoice: () => void;
};

async function toAttachment(res: ImagePicker.ImagePickerResult): Promise<Attachment | null> {
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  const ctx = ImageManipulator.manipulate(a.uri);
  if ((a.width || 0) > 1280) ctx.resize({ width: 1280 });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ compress: 0.8, format: SaveFormat.JPEG, base64: true });
  if (!out.base64) return null;
  return { uri: out.uri, dataUrl: `data:image/jpeg;base64,${out.base64}` };
}

const WEB = Platform.OS === 'web';
const layout = WEB ? undefined : LinearTransition.duration(220).easing(ease);

export const Composer = forwardRef<ComposerHandle, Props>(function Composer(p, ref) {
  const t = useTheme();
  const { height: winH, width: winW } = useWindowDimensions();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const plusRef = useRef<ComponentRef<typeof View>>(null);
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [image, setImage] = useState<Attachment | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; maxH: number; kind: 'plus' | 'model' } | null>(null);
  const modelRef = useRef<ComponentRef<typeof View>>(null);

  useImperativeHandle(ref, () => ({
    focus: () => inputRef.current?.focus(),
    setText: (s: string) => setText(s),
  }));

  // Klavye geri tuşuyla kapatılınca odak kalkmaz; kutuyu küçültmek için odağı biz kaldırırız.
  useEffect(() => {
    // Menü açıkken klavye inerse ya da yeniden açılırsa menü de kapanır
    const subs = [
      Keyboard.addListener('keyboardDidHide', () => {
        setMenu(null);
        inputRef.current?.blur();
      }),
      Keyboard.addListener('keyboardDidShow', () => setMenu(null)),
    ];
    return () => subs.forEach((x) => x.remove());
  }, []);

  // Web: kutu yazdıkça büyür, ekranın üçte birinden sonra kendi içinde kayar
  useEffect(() => {
    if (!WEB) return;
    const e = inputRef.current as unknown as HTMLTextAreaElement | null;
    if (!e) return;
    const enCok = Math.max(140, winH * 0.36);
    e.style.height = 'auto';
    const h = e.scrollHeight;
    e.style.height = `${Math.min(h, enCok)}px`;
    e.style.overflowY = h > enCok ? 'auto' : 'hidden';
  }, [text, winH]);
  useEffect(() => {
    if (!WEB) return;
    // Rehber sayfalarındaki örnekler kutuyu doldurur, göndermeyi kullanıcı yapar
    const soru = new URLSearchParams(location.search).get('soru');
    if (soru) {
      setText(soru.slice(0, 1000));
      history.replaceState(null, '', location.pathname);
    }
    if (soru || matchMedia('(pointer: fine)').matches) inputRef.current?.focus();
  }, []);

  const textRef = useRef(text);
  textRef.current = text;
  const dict = useDictation({ getText: () => textRef.current, setText, onError: p.onError });
  const dictating = dict.state !== 'idle';

  const uploading = p.docProgress != null;
  const doc = p.model.supportsImage ? p.doc : null;
  const expanded = Platform.OS === 'web' || (focused || text.length > 0 || !!image || dictating || !!doc || uploading); // web: kutu küçülüp büyürse liste kayar, ilk tıklama boşa gider
  const canSend = !p.busy && !uploading && (text.trim().length > 0 || !!doc || !!image) && p.model.available;
  const tap = () => Haptics.selectionAsync().catch(() => {});

  const send = () => {
    if (!canSend) return;
    dict.cancel();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    p.onSend(text.trim(), image ?? undefined);
    setText('');
    setImage(null);
  };

  const birakiliyor = useYapistir({
    acik: p.model.supportsImage,
    gorsel: (a) => {
      setImage(a);
      inputRef.current?.focus();
    },
    dosya: p.onDropFile,
    hata: p.onError,
  });

  const overlay = useOverlay();

  const openMenu = (kind: 'plus' | 'model') => {
    tap();
    // Klavyeyi kapatmadan, katmana göre konumlarız: menü düğmenin hemen üstünde açılır.
    const host = overlay.hostRef.current;
    const btn = kind === 'plus' ? plusRef.current : modelRef.current;
    if (!host || !btn) return;
    host.measureInWindow((hx: number, hy: number, _hw: number, hh: number) => {
      // Menü yalnızca düğmenin üstündeki boşluğa sığar (klavye açıkken katman küçülür)
      btn.measureInWindow((x: number, y: number) => setMenu({ x: x - hx, y: hy + hh - y + 8, maxH: Math.max(160, y - hy - 70), kind }));
    });
  };

  const pick = async (key: string) => {
    if (key === 'web' || key === 'think') {
      // Açma-kapama: menü açık kalır, işaret hemen değişir
      tap();
      if (key === 'web') p.onToggleWeb();
      else p.onToggleThinking();
      return;
    }
    if (key.startsWith('model:')) {
      setMenu(null);
      p.onPickModel(key.slice(6) as ModelId);
      return;
    }
    setMenu(null);
    if (key === 'pdf') {
      p.onPickPdf();
      return;
    }
    try {
      if (key === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return p.onError('Kamera izni verilmedi.');
        const a = await toAttachment(await ImagePicker.launchCameraAsync({ quality: 1 }));
        if (a) setImage(a);
      } else if (key === 'photos') {
        const a = await toAttachment(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 }));
        if (a) setImage(a);
      }
    } catch {
      p.onError('Görsel eklenemedi.');
    }
  };

  // + menüsü her modelde açılır. Görseli desteklemeyen modelde seçenekler soluk görünür ve
  // Magibu Melez'e geçiş önerilir (önceden menü boş kalınca düğme sessizce devre dışı kalıyordu).
  const imageModel = MODELS.find((m) => m.supportsImage && m.available);
  const noImage = !p.model.supportsImage;
  const items: PlusItem[] = [
    { key: 'camera', icon: 'camera-outline', label: 'Kamera', disabled: noImage, sub: noImage && imageModel ? `${imageModel.name} ile` : undefined },
    { key: 'photos', icon: 'image-outline', label: 'Fotoğraflar', disabled: noImage, sub: noImage && imageModel ? `${imageModel.name} ile` : undefined },
    {
      key: 'pdf',
      icon: 'document-text-outline',
      label: 'Dosya',
      disabled: noImage || uploading,
      sub: noImage && imageModel ? `${imageModel.name} ile` : 'PDF, Word, Excel, sunum, CSV…',
    },
    ...(noImage && imageModel
      ? [{ key: `model:${imageModel.id}`, icon: 'swap-horizontal-outline', label: `${imageModel.name}'e geç`, sub: 'Görsel, dosya ve web araması için', divider: true } as PlusItem]
      : []),
  ];

  const toggles: PlusItem[] = [
    ...(p.model.supportsWebSearch
      ? [{ key: 'web', icon: 'globe-outline', label: 'Web araması', checked: p.webSearch, divider: true } as PlusItem]
      : []),
    ...(p.model.supportsThinking
      ? [
          {
            key: 'think',
            icon: 'bulb-outline',
            label: 'Düşünme kipi',
            checked: p.thinking,
            divider: !p.model.supportsWebSearch,
          } as PlusItem,
        ]
      : []),
  ];
  const modelItems: PlusItem[] = [];
  let lastGroup = '';
  for (const m of MODELS) {
    if (m.group !== lastGroup) {
      modelItems.push({ key: `group:${m.group}`, label: m.group.toLocaleUpperCase('tr-TR'), header: true, divider: !!lastGroup });
      lastGroup = m.group;
    }
    modelItems.push({
      key: `model:${m.id}`,
      label: m.name,
      sub: `${m.maker} · ${m.size}`,
      badge: m.available ? undefined : 'Yakında',
      selected: m.id === p.model.id,
      disabled: !m.available,
    });
  }
  if (!WEB) modelItems.push(...toggles); // web'de + menüsünde ve kutunun üstünde

  // Menü, ekran içi katmanda gösterilir (Modal klavyeyi kapatırdı)
  useEffect(() => {
    overlay.show(
      menu ? (
        <PlusMenu visible anchor={menu} items={menu.kind === 'plus' ? (WEB ? [...items, ...toggles] : items) : modelItems} onPick={pick} onClose={() => setMenu(null)} />
      ) : null,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, p.webSearch, p.thinking, p.model.id]);
  useEffect(() => () => overlay.show(null), [overlay]);

  const PlusBtn = (
    <Pressable
      ref={plusRef}
      onPress={() => openMenu('plus')}
      hitSlop={6}
      style={({ pressed }) => [styles.round, { borderColor: t.border, backgroundColor: pressed ? t.hover : 'transparent' }]}
      accessibilityLabel="Ekle"
    >
      <Ionicons name="add" size={22} color={t.text} />
    </Pressable>
  );

  const SendBtn = p.busy ? (
    <Animated.View entering={ZoomIn.duration(160)} exiting={ZoomOut.duration(120)} key="stop">
      <Pressable onPress={p.onStop} style={[styles.send, { backgroundColor: t.text }]} accessibilityLabel="Durdur">
        <Ionicons name="stop" size={16} color={t.bg} />
      </Pressable>
    </Animated.View>
  ) : !text.trim() && !image && !doc && !uploading && p.model.available && !dictating ? (
    <Animated.View entering={ZoomIn.duration(160)} key="voice">
      <Pressable
        onPress={() => {
          tap();
          p.onVoice();
        }}
        style={({ pressed }) => [styles.send, { backgroundColor: pressed ? t.accentPressed : t.accent }]}
        accessibilityLabel="Sesli sohbet"
      >
        <Waveform color={t.accentText} />
      </Pressable>
    </Animated.View>
  ) : (
    <Animated.View entering={ZoomIn.duration(160)} key="send">
      <Pressable
        onPress={send}
        disabled={!canSend}
        style={({ pressed }) => [styles.send, { backgroundColor: canSend ? (pressed ? t.accentPressed : t.accent) : t.surface2 }]}
        accessibilityLabel="Gönder"
      >
        <Ionicons name="arrow-up" size={20} color={canSend ? t.accentText : t.faint} />
      </Pressable>
    </Animated.View>
  );

  const MicBtn =
    p.busy || !p.model.available ? null : (
      <Pressable
        onPress={() => {
          tap();
          if (dict.state === 'listening') dict.stop();
          else if (dict.state === 'idle') dict.start();
        }}
        disabled={dict.state === 'transcribing'}
        hitSlop={6}
        style={styles.mic}
        accessibilityLabel={dictating ? 'Dinlemeyi bitir' : 'Sesle yaz'}
      >
        {dictating ? <ListeningDot color={t.accent} busy={dict.state === 'transcribing'} /> : null}
        <Ionicons name={dictating ? 'mic' : 'mic-outline'} size={22} color={dictating ? t.accentText : t.muted} />
      </Pressable>
    );

  const placeholder = birakiliyor
    ? 'Buraya bırakın…'
    : !p.model.available
    ? `${p.model.name} şu an kullanılamıyor`
    : dict.state === 'listening'
      ? 'Dinliyorum…'
      : dict.state === 'transcribing'
        ? 'Yazıya çevriliyor…'
        : 'Bir şey sorun…';

  const Input = (
    <TextInput
      ref={inputRef}
      value={text}
      onChangeText={(v) => {
        setText(v);
        setMenu(null); // klavyeden yazmaya başlayınca açık menü kapanır
      }}
      onKeyPress={(e) => {
        setMenu(null);
        // Tarayıcıda Enter gönderir, Shift+Enter alt satıra geçer (dokunmatik klavyede Enter alt satırdır)
        const k = e.nativeEvent as unknown as KeyboardEvent;
        if (Platform.OS === 'web' && k.key === 'Enter' && !k.shiftKey && !k.isComposing && matchMedia('(pointer: fine)').matches) {
          e.preventDefault();
          send();
        }
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      placeholder={placeholder}
      placeholderTextColor={t.faint}
      multiline
      {...(WEB ? { rows: 1 } : null)}
      maxLength={p.maxChars}
      editable={p.model.available}
      cursorColor={t.accent}
      selectionColor={t.accentSoft}
      style={[styles.input, { color: t.text }, expanded ? styles.inputExpanded : styles.inputCollapsed, WEB && styles.webGiris]}
    />
  );

  const activeTools = [!WEB && p.webSearch && p.model.supportsWebSearch && 'Web', p.thinking && p.model.supportsThinking && 'Düşünme'].filter(
    Boolean,
  );

  return (
    <>
      <Animated.View
        layout={layout}
        style={[
          styles.wrap,
          { borderColor: birakiliyor ? t.accent : WEB && focused ? t.faint : t.border, backgroundColor: t.surface, shadowColor: t.shadow },
          expanded ? styles.wrapExpanded : styles.wrapCollapsed,
          WEB && styles.webKutu,
        ]}
      >
        {doc || uploading ? (
          <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)} style={[styles.docChip, { borderColor: t.border }]}>
            <Ionicons name="document-text-outline" size={18} color={t.muted} />
            <Text numberOfLines={1} style={[styles.docText, { color: uploading ? t.muted : t.text }]}>
              {uploading
                ? (p.docProgress ?? 0) < 0.99
                  ? `Dosya yükleniyor %${Math.round((p.docProgress ?? 0) * 100)}`
                  : 'Dosya okunuyor…'
                : `${doc!.name} · ${doc!.label ?? `${doc!.pages} sayfa`}`}
            </Text>
            {!uploading ? (
              <Pressable onPress={p.onClearDoc} hitSlop={10} style={[styles.docRemove, { backgroundColor: t.surface2 }]} accessibilityLabel="Dosyayı kaldır">
                <Ionicons name="close" size={14} color={t.text} />
              </Pressable>
            ) : null}
          </Animated.View>
        ) : null}
        {image ? (
          <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)} style={styles.preview}>
            <Image source={{ uri: image.uri }} style={styles.previewImg} />
            <Pressable
              onPress={() => setImage(null)}
              style={[styles.removeImg, { backgroundColor: t.text }]}
              accessibilityLabel="Görseli kaldır"
            >
              <Ionicons name="close" size={13} color={t.bg} />
            </Pressable>
          </Animated.View>
        ) : null}

        <View style={styles.collapsedRow}>
          {!expanded ? (
            <Animated.View key="plus" entering={FadeIn.duration(160)}>
              {PlusBtn}
            </Animated.View>
          ) : null}
          <Pressable key="input" style={{ flex: 1 }} onPress={() => inputRef.current?.focus()}>
            {Input}
          </Pressable>
          {!expanded ? (
            <View key="send" style={styles.endBtns}>
              {MicBtn}
              {SendBtn}
            </View>
          ) : null}
        </View>
        {expanded ? (
          <Animated.View key="tools" entering={FadeIn.duration(200).delay(40)} style={styles.toolRow}>
            {PlusBtn}
            <Pressable
              ref={modelRef}
              onPress={() => openMenu('model')}
              style={({ pressed }) => [styles.modelChip, { backgroundColor: pressed ? t.hover : t.surface2 }]}
              accessibilityLabel="Model seç"
            >
              <Text numberOfLines={1} style={[styles.modelChipText, { color: t.text }]}>
                {p.model.name}
                {activeTools.length ? <Text style={{ color: t.muted }}> · {activeTools.join(', ')}</Text> : null}
              </Text>
              <Ionicons name="chevron-down" size={14} color={t.muted} />
            </Pressable>
            {WEB && p.model.supportsWebSearch ? (
              <Pressable
                onPress={() => pick('web')}
                style={(s) => [styles.modelChip, { backgroundColor: p.webSearch ? t.accentSoft : (s as { hovered?: boolean }).hovered ? t.hover : 'transparent' }]}
                accessibilityRole="switch"
                accessibilityState={{ checked: p.webSearch }}
                accessibilityLabel="Web araması"
              >
                <Ionicons name="globe-outline" size={16} color={p.webSearch ? t.accent : t.muted} />
                {winW >= 520 ? <Text style={[styles.modelChipText, { color: p.webSearch ? t.accent : t.muted }]}>Web</Text> : null}
              </Pressable>
            ) : null}
            <View style={{ flex: 1 }} />
            {text.length > p.maxChars * 0.8 ? (
              <Text style={{ color: t.muted, fontSize: 12, fontFamily: fonts.mono }}>
                {text.length}/{p.maxChars}
              </Text>
            ) : null}
            {MicBtn}
            {SendBtn}
          </Animated.View>
        ) : null}
      </Animated.View>
    </>
  );
});

/** Sesli sohbet simgesi: dört çubuklu dalga */
function Waveform({ color }: { color: string }) {
  return (
    <View style={styles.wave}>
      {[8, 15, 19, 11].map((h, i) => (
        <View key={i} style={{ width: 3, height: h, borderRadius: 2, backgroundColor: color }} />
      ))}
    </View>
  );
}

/** Dinlerken mikrofonun arkasında nefes alan kırmızı daire */
function ListeningDot({ color, busy }: { color: string; busy: boolean }) {
  const s = useSharedValue(1);
  useEffect(() => {
    s.value = withRepeat(withTiming(busy ? 0.9 : 1.12, { duration: busy ? 420 : 700, easing: ease }), -1, true);
  }, [busy, s]);
  const st = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return <Animated.View style={[StyleSheet.absoluteFill, styles.micDot, { backgroundColor: color, opacity: busy ? 0.6 : 1 }, st]} />;
}

const styles = StyleSheet.create({
  wave: { flexDirection: 'row', alignItems: 'center', gap: 2.5, height: 20 },
  webKutu: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 10, marginHorizontal: 16, shadowOpacity: 0.07, shadowRadius: 22, shadowOffset: { width: 0, height: 6 }, ...(WEB ? ({ transitionProperty: 'border-color', transitionDuration: '.18s' } as object) : null) },
  webGiris: { fontSize: 16, lineHeight: 24, minHeight: 28, maxHeight: undefined, paddingVertical: 2, paddingHorizontal: 6, ...(WEB ? ({ resize: 'none' } as object) : null) },
  mic: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  micDot: { borderRadius: 19 },
  endBtns: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  wrap: {
    borderWidth: StyleSheet.hairlineWidth,
    marginHorizontal: 12,
    marginBottom: 8,
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  wrapCollapsed: { borderRadius: 30, paddingHorizontal: 8, paddingVertical: 8 },
  wrapExpanded: { borderRadius: 26, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 10 },
  collapsedRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  toolRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  input: { ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null), fontSize: 17, fontFamily: fonts.sans, textAlignVertical: 'top', paddingHorizontal: 4 },
  inputCollapsed: { maxHeight: 44, paddingVertical: 8 },
  inputExpanded: { minHeight: 44, maxHeight: 170, paddingVertical: 6 },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  modelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxWidth: 230,
  },
  modelChipText: { fontSize: 14, fontFamily: fonts.sansMedium, flexShrink: 1 },
  send: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  preview: { flexDirection: 'row', paddingBottom: 8 },
  docChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingLeft: 10,
    paddingRight: 6,
    paddingVertical: 6,
    marginBottom: 8,
  },
  docText: { fontSize: 14, fontFamily: fonts.sans, flexShrink: 1 },
  docRemove: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  previewImg: { width: 68, height: 68, borderRadius: 14 },
  removeImg: {
    position: 'absolute',
    left: 56,
    top: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
