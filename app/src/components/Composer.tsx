import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ComponentRef } from 'react';
import { Image, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  cancelAnimation,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { MODELS, type ModelId, type ModelInfo } from '../models';
import { easeInOut, easeOut, fonts, useTheme } from '../theme';
import { PlusMenu, type PlusItem } from './PlusMenu';
import { useOverlay } from './Overlay';
import { PressableScale, usePresence, useSystemReducedMotion } from './Motion';
import { useDictation } from '../useDictation';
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

const layout = LinearTransition.duration(200).easing(easeOut);

export const Composer = forwardRef<ComposerHandle, Props>(function Composer(p, ref) {
  const t = useTheme();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const plusRef = useRef<ComponentRef<typeof View>>(null);
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [image, setImage] = useState<Attachment | null>(null);
  const { show: showOverlay, hostRef } = useOverlay();
  const [menu, setMenu] = useState<{ x: number; y: number; maxH: number; kind: 'plus' | 'model' } | null>(null);
  const overlayActiveRef = useRef(false);
  const lastMenuKindRef = useRef<'plus' | 'model'>('plus');
  if (menu) lastMenuKindRef.current = menu.kind;
  const modelRef = useRef<ComponentRef<typeof View>>(null);
  const clearOverlay = useCallback(() => {
    overlayActiveRef.current = false;
    showOverlay(null);
  }, [showOverlay]);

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

  const textRef = useRef(text);
  textRef.current = text;
  const dict = useDictation({ getText: () => textRef.current, setText, onError: p.onError });
  const dictating = dict.state !== 'idle';

  const uploading = p.docProgress != null;
  const doc = p.model.supportsImage ? p.doc : null;
  const lastDocRef = useRef<DocRef | null>(doc);
  if (doc) lastDocRef.current = doc;
  const lastImageRef = useRef<Attachment | null>(image);
  if (image) lastImageRef.current = image;
  const docVisible = !!doc || uploading;
  const { mounted: docMounted, progress: docPresence } = usePresence(docVisible, { enterDuration: 180, exitDuration: 140 });
  const docStyle = useAnimatedStyle(() => ({
    opacity: docPresence.get(),
    transform: [{ scale: 0.96 + docPresence.get() * 0.04 }],
  }));
  const { mounted: imgMounted, progress: imgPresence } = usePresence(!!image, { enterDuration: 180, exitDuration: 140 });
  const imgStyle = useAnimatedStyle(() => ({
    opacity: imgPresence.get(),
    transform: [{ scale: 0.95 + imgPresence.get() * 0.05 }],
  }));
  const shownDoc = doc ?? lastDocRef.current;
  const shownImage = image ?? lastImageRef.current;
  const expanded = focused || text.length > 0 || !!image || dictating || !!doc || uploading;
  const canSend = !p.busy && !uploading && (text.trim().length > 0 || !!doc) && p.model.available;
  const tap = () => Haptics.selectionAsync().catch(() => {});

  const send = () => {
    if (!canSend) return;
    dict.cancel();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    p.onSend(text.trim(), image ?? undefined);
    setText('');
    setImage(null);
  };

  const openMenu = (kind: 'plus' | 'model') => {
    tap();
    // Klavyeyi kapatmadan, katmana göre konumlarız: menü düğmenin hemen üstünde açılır.
    const host = hostRef.current;
    const btn = kind === 'plus' ? plusRef.current : modelRef.current;
    if (!host || !btn) return;
    host.measureInWindow((_hx: number, hy: number, _hw: number, hh: number) => {
      // Menü yalnızca düğmenin üstündeki boşluğa sığar (klavye açıkken katman küçülür)
      btn.measureInWindow((x: number, y: number) => setMenu({ x, y: hy + hh - y + 8, maxH: Math.max(160, y - hy - 70), kind }));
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
      label: 'PDF belge',
      disabled: noImage || uploading,
      sub: noImage && imageModel ? `${imageModel.name} ile` : 'En çok 20 sayfa',
    },
    ...(noImage && imageModel
      ? [{ key: `model:${imageModel.id}`, icon: 'swap-horizontal-outline', label: `${imageModel.name}'e geç`, sub: 'Görsel, PDF ve web araması için', divider: true } as PlusItem]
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
  modelItems.push(...toggles);

  // Menü, ekran içi katmanda gösterilir (Modal klavyeyi kapatırdı); kapanış bitince overlay temizlenir
  useEffect(() => {
    if (menu) {
      overlayActiveRef.current = true;
      showOverlay(
        <PlusMenu
          visible
          anchor={menu}
          items={menu.kind === 'plus' ? items : modelItems}
          onPick={pick}
          onClose={() => setMenu(null)}
          onExited={clearOverlay}
        />,
      );
    } else if (overlayActiveRef.current) {
      showOverlay(
        <PlusMenu
          visible={false}
          anchor={null}
          items={lastMenuKindRef.current === 'plus' ? items : modelItems}
          onPick={pick}
          onClose={() => setMenu(null)}
          onExited={clearOverlay}
        />,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, p.webSearch, p.thinking, p.model.id]);
  useEffect(() => () => showOverlay(null), [showOverlay]);

  const PlusBtn = (
    <PressableScale
      ref={plusRef}
      onPress={() => openMenu('plus')}
      hitSlop={6}
      activeScale={0.95}
      style={({ pressed }) => [styles.round, { borderColor: t.border, backgroundColor: pressed ? t.hover : 'transparent' }]}
      accessibilityLabel="Ekle"
    >
      <Ionicons name="add" size={22} color={t.text} />
    </PressableScale>
  );

  const SendBtn = p.busy ? (
    <View key="stop">
      <PressableScale onPress={p.onStop} hitSlop={6} activeScale={0.94} style={[styles.send, { backgroundColor: t.text }]} accessibilityLabel="Durdur">
        <Ionicons name="stop" size={16} color={t.bg} />
      </PressableScale>
    </View>
  ) : !text.trim() && !image && !doc && !uploading && p.model.available && !dictating ? (
    <View key="voice">
      <PressableScale
        onPress={() => {
          tap();
          p.onVoice();
        }}
        hitSlop={6}
        activeScale={0.94}
        style={({ pressed }) => [styles.send, { backgroundColor: pressed ? t.accentPressed : t.accent }]}
        accessibilityLabel="Sesli sohbet"
      >
        <Waveform color={t.accentText} />
      </PressableScale>
    </View>
  ) : (
    <View key="send">
      <PressableScale
        onPress={send}
        disabled={!canSend}
        hitSlop={6}
        activeScale={0.94}
        style={({ pressed }) => [styles.send, { backgroundColor: canSend ? (pressed ? t.accentPressed : t.accent) : t.surface2 }]}
        accessibilityLabel="Gönder"
      >
        <Ionicons name="arrow-up" size={20} color={canSend ? t.accentText : t.faint} />
      </PressableScale>
    </View>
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

  const placeholder = !p.model.available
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
      onKeyPress={() => setMenu(null)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      placeholder={placeholder}
      placeholderTextColor={t.faint}
      multiline
      maxLength={p.maxChars}
      editable={p.model.available}
      cursorColor={t.accent}
      selectionColor={t.selection}
      style={[styles.input, { color: t.text }, expanded ? styles.inputExpanded : styles.inputCollapsed]}
    />
  );

  const activeTools = [p.webSearch && p.model.supportsWebSearch && 'Web', p.thinking && p.model.supportsThinking && 'Düşünme'].filter(
    Boolean,
  );

  return (
    <>
      <Animated.View
        layout={layout}
        style={[
          styles.wrap,
          { borderColor: t.border, backgroundColor: t.surface, shadowColor: t.shadow },
          expanded ? styles.wrapExpanded : styles.wrapCollapsed,
        ]}
      >
        {docMounted && (shownDoc || uploading) ? (
          <Animated.View pointerEvents={docVisible ? 'auto' : 'none'} style={[styles.docChip, { borderColor: t.border }, docStyle]}>
            <Ionicons name="document-text-outline" size={18} color={t.muted} />
            <Text numberOfLines={1} style={[styles.docText, { color: uploading ? t.muted : t.text }]}>
              {uploading
                ? (p.docProgress ?? 0) < 0.99
                  ? `PDF yükleniyor %${Math.round((p.docProgress ?? 0) * 100)}`
                  : 'PDF okunuyor…'
                : `${shownDoc!.name} · ${shownDoc!.pages} sayfa`}
            </Text>
            {!uploading ? (
              <Pressable onPress={p.onClearDoc} hitSlop={10} style={[styles.docRemove, { backgroundColor: t.surface2 }]} accessibilityLabel="PDF'i kaldır">
                <Ionicons name="close" size={14} color={t.text} />
              </Pressable>
            ) : null}
          </Animated.View>
        ) : null}
        {imgMounted && shownImage ? (
          <Animated.View pointerEvents={image ? 'auto' : 'none'} style={[styles.preview, imgStyle]}>
            <Image source={{ uri: shownImage.uri }} style={styles.previewImg} />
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
          {!expanded ? <View key="plus">{PlusBtn}</View> : null}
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
          <View key="tools" style={styles.toolRow}>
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
            <View style={{ flex: 1 }} />
            {text.length > p.maxChars * 0.8 ? (
              <Text style={{ color: t.muted, fontSize: 12, fontFamily: fonts.mono, fontVariant: ['tabular-nums'] }}>
                {text.length}/{p.maxChars}
              </Text>
            ) : null}
            {MicBtn}
            {SendBtn}
          </View>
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
  const reduced = useSystemReducedMotion();
  const s = useSharedValue(1);
  useEffect(() => {
    cancelAnimation(s);
    if (reduced) s.set(1);
    else s.set(withRepeat(withTiming(busy ? 0.92 : 1.12, { duration: busy ? 420 : 700, easing: easeInOut }), -1, true));
    return () => cancelAnimation(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, reduced]);
  const st = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  return <Animated.View style={[StyleSheet.absoluteFill, styles.micDot, { backgroundColor: color, opacity: busy ? 0.6 : 1 }, st]} />;
}

const styles = StyleSheet.create({
  wave: { flexDirection: 'row', alignItems: 'center', gap: 2.5, height: 20 },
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
  wrapCollapsed: { borderRadius: 30, paddingHorizontal: 9, paddingVertical: 8 },
  wrapExpanded: { borderRadius: 26, paddingHorizontal: 13, paddingTop: 11, paddingBottom: 10 },
  collapsedRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  toolRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  input: { fontSize: 16.5, lineHeight: 23, fontFamily: fonts.sans, textAlignVertical: 'top', paddingHorizontal: 4 },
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
  docText: { fontSize: 14, fontFamily: fonts.sans, fontVariant: ['tabular-nums'], flexShrink: 1 },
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
