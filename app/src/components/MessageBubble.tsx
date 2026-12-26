import { useEffect, memo, useMemo, useState } from 'react';
import { Platform, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Markdown from 'react-native-markdown-display';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import type { Message } from '../db';
import { BrandMark } from './BrandMark';
import { Feedback, type FeedbackInfo } from './Feedback';
import { mdRules, mdStyles } from './mdStyles';
import { CompareButton, ComparisonCard, ModelLabel } from './Compare';
import { PressableScale, useSystemReducedMotion } from './Motion';
import { getModel, useModels, type ModelId } from '../models';
import { PdfCard, usePdfViewer } from './PdfCard';
import { splitPdf } from '../pdf';
import { Grafik } from './Grafik';
import { Cizim } from './Cizim';
import { cizimMi } from '../cizim';
import { matematik, parcalaMatematik } from '../metin';
import { MathSvg } from './MathSvg';
import { Sheet } from './Sheet';
import { Gorseller, gorselAyir } from './Gorseller';
import { easeInOut, fonts, useTheme } from '../theme';

const WEB = Platform.OS === 'web';

/** Metni ```grafik ve ```cizim bloklarından ayırır; akış sürerken kapanmamış blok da blok sayılır. */
function parcala(s: string): { metin: string; grafik?: string; cizim?: string; kapali: boolean }[] {
  const o: { metin: string; grafik?: string; cizim?: string; kapali: boolean }[] = [];
  const re = /```(grafik|cizim)\s*\n([\s\S]*?)(```|$)/g;
  let son = 0;
  for (let m; (m = re.exec(s)); ) {
    if (m.index > son) o.push({ metin: s.slice(son, m.index), kapali: true });
    o.push({ metin: '', [m[1] === 'cizim' || cizimMi(m[2]) ? 'cizim' : 'grafik']: m[2].trim(), kapali: !!m[3] });
    son = m.index + m[0].length;
    if (!m[3]) break;
  }
  if (son < s.length) o.push({ metin: s.slice(son), kapali: true });
  return o.filter((p) => p.grafik != null || p.cizim != null || p.metin.trim());
}

/** Çizim tanımı PDF'te ve kopyalanan metinde ham JSON olarak görünmesin */
const cizimsiz = (s: string) => s.replace(/```cizim\s*\n[\s\S]*?(```|$)\s*/g, '');

type Props = {
  message: Message;
  streaming?: boolean;
  status?: string | null;
  onRetry?: (messageId: string) => void;
  /** Yalnız tamamlanmış asistan cevaplarında: değerlendirme */
  feedback?: FeedbackInfo;
  onFeedbackInteracted?: () => void;
  /** Verilirse cevabın altında "… ile karşılaştır" düğmesi çıkar */
  onCompare?: (messageId: string, model: ModelId) => void;
  compareDisabled?: boolean;
  /** Yanıtın sorusu (PDF başlığı için) */
  question?: string;
  /** Şu an yazılan karşılaştırma cevabının kimliği */
  compareBusyId?: string | null;
};

function MessageBubbleImpl({ message, streaming, status, onRetry, feedback, onFeedbackInteracted, onCompare, compareDisabled, compareBusyId, question }: Props) {
  const t = useTheme();
  const [showThinking, setShowThinking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [selectOpen, setSelectOpen] = useState(false);
  const markdownStyles = useMemo(() => mdStyles(t), [t]);
  const markdownRules = useMemo(() => mdRules(t), [t]);

  const ayrik = gorselAyir(message.role === 'assistant' ? message.content : '');
  const { text, doc, writing } = splitPdf(ayrik.metin);
  const plainCopy = (message.role === 'assistant' ? cizimsiz(ayrik.metin) : message.content).replace(/<\/?pdf>\s*/gi, '').trim();
  const pdfSource =
    message.role === 'assistant' && message.content
      ? { content: cizimsiz(doc || ayrik.metin), prompt: question, model: message.model ? getModel(message.model).name : undefined, sources: message.sources }
      : null;
  const pdfView = usePdfViewer(pdfSource);

  const openLink = (url: string) => {
    WebBrowser.openBrowserAsync(url).catch(() => {});
    return false;
  };

  const copy = async () => {
    await Clipboard.setStringAsync(plainCopy);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const actionButtons = (
    <>
      <PressableScale
        onPress={copy}
        hitSlop={8}
        activeScale={0.94}
        style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: t.hover }]}
        accessibilityRole="button"
        accessibilityLabel={copied ? 'Kopyalandı' : 'Kopyala'}
        accessibilityState={{ selected: copied }}
      >
        <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={18} color={copied ? t.ok : t.muted} />
      </PressableScale>
      {message.role === 'assistant' ? (
        <PressableScale
          onPress={() => setSelectOpen(true)}
          hitSlop={8}
          activeScale={0.94}
          style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: t.hover }]}
          accessibilityRole="button"
          accessibilityLabel="Metni seç"
        >
          <Ionicons name="text-outline" size={18} color={t.muted} />
        </PressableScale>
      ) : null}
      {!doc && message.role === 'assistant' ? (
        <PressableScale
          onPress={pdfView.show}
          hitSlop={8}
          activeScale={0.94}
          style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: t.hover }]}
          accessibilityRole="button"
          accessibilityLabel="PDF olarak görüntüle"
        >
          <Ionicons name="document-text-outline" size={18} color={t.muted} />
        </PressableScale>
      ) : null}
      {onRetry ? (
        <PressableScale
          onPress={() => onRetry(message.id)}
          hitSlop={8}
          activeScale={0.94}
          style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: t.hover }]}
          accessibilityRole="button"
          accessibilityLabel="Yeniden oluştur"
        >
          <Ionicons name="refresh" size={18} color={t.muted} />
        </PressableScale>
      ) : null}
    </>
  );

  if (message.role === 'user') {
    return (
      <View style={styles.userRow}>
        {message.imageUri ? <Image source={{ uri: message.imageUri }} style={styles.userImage} /> : null}
        {message.docName ? (
          <View style={styles.userDoc}>
            <Ionicons name="document-text-outline" size={14} color={t.muted} />
            <Text numberOfLines={1} style={{ color: t.muted, fontSize: 13, fontFamily: fonts.sans, flexShrink: 1 }}>
              {message.docName}
            </Text>
          </View>
        ) : null}
        <View style={[styles.userBubble, { backgroundColor: t.userBubble }]}>
          <Text selectable selectionColor={t.selection} style={{ color: t.userText, fontSize: 17, lineHeight: 25, fontFamily: fonts.sans }}>
            {message.content}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.assistantRow}>
      {message.thinking ? (
        <Pressable onPress={() => setShowThinking((v) => !v)} style={[styles.thinkBox, { borderColor: t.border }]}>
          <View style={styles.inline}>
            <Ionicons name="bulb-outline" size={14} color={t.muted} />
            <Text style={[styles.small, { color: t.muted }]}>{streaming && !message.content ? 'Düşünüyor…' : 'Düşünme süreci'}</Text>
            <Ionicons name={showThinking ? 'chevron-up' : 'chevron-down'} size={14} color={t.muted} />
          </View>
          {showThinking ? <Text selectable selectionColor={t.selection} style={[styles.thinkText, { color: t.muted }]}>{message.thinking}</Text> : null}
        </Pressable>
      ) : null}

      {streaming && (!message.content || status === 'Düşünüyor') ? (
        <View style={[styles.inline, { paddingVertical: 6 }]}>
          <BrandMark size={22} pulse />
          <Text style={[styles.small, { color: t.muted }]}>{status || 'Yanıt hazırlanıyor'}…</Text>
        </View>
      ) : null}

      {message.comparisons?.length && feedback ? <ModelLabel model={feedback.model} /> : null}
      {text ? (
        parcala(text).map((p, i) =>
          p.grafik != null ? (
            <Grafik key={i} json={p.grafik} bitti={!streaming || p.kapali} />
          ) : p.cizim != null ? (
            <Cizim key={i} json={p.cizim} bitti={!streaming || p.kapali} />
          ) : (
            parcalaMatematik(p.metin).map((seg, j) =>
              seg.kind === 'math' ? (
                <MathSvg key={`${i}-${j}`} tex={seg.tex} display={seg.display} />
              ) : (
                <Markdown key={`${i}-${j}`} style={markdownStyles} rules={markdownRules} onLinkPress={openLink}>
                  {seg.text}
                </Markdown>
              ),
            )
          ),
        )
      ) : null}
      {streaming && writing ? (
        <View style={[styles.inline, { paddingVertical: 6 }]}>
          <BrandMark size={22} pulse />
          <Text style={[styles.small, { color: t.muted }]}>PDF yazılıyor…</Text>
        </View>
      ) : null}
      {streaming && message.content ? <StreamingDot color={t.accent} /> : null}

      {ayrik.konu && !doc && !/```(cizim|grafik)/.test(text) ? <Gorseller konu={ayrik.konu} /> : null}
      {message.sources && message.sources.length > 0 ? (
        <View style={styles.sources}>
          {message.sources.slice(0, 6).map((s, i) => (
            <Pressable
              key={i}
              disabled={!s.url}
              onPress={() => s.url && openLink(s.url)}
              style={[styles.sourceChip, { backgroundColor: t.surface, borderColor: t.border }]}
            >
              <Text numberOfLines={1} style={[styles.small, { color: t.text, maxWidth: 220 }]}>
                {i + 1}. {s.domain || s.title}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {!streaming && doc && pdfSource ? <PdfCard source={pdfSource} onPress={pdfView.show} /> : null}
      {pdfView.viewer}

      {message.error ? (
        <View style={[styles.errorBox, { borderColor: t.danger }]}>
          <Text style={{ color: t.danger, flex: 1 }}>{message.error}</Text>
          {onRetry ? (
            <Pressable onPress={() => onRetry(message.id)} hitSlop={8} accessibilityLabel="Tekrar dene">
              <Ionicons name="refresh" size={20} color={t.danger} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Karşılaştırma varken adı zaten üstte yazar */}
      {!streaming && message.content && message.model && !message.comparisons?.length ? <WrittenBy model={message.model} /> : null}

      {!streaming && message.content ? (
        feedback ? (
          <Feedback messageId={message.id} response={message.content} info={feedback} onInteracted={onFeedbackInteracted} left={actionButtons}>
            {message.comparisons?.map((c) => (
              <ComparisonCard
                key={c.id}
                item={c}
                streaming={c.id === compareBusyId}
                status={status ?? null}
                prompt={feedback.prompt}
                onInteracted={onFeedbackInteracted}
              />
            ))}
            {onCompare ? (
              <CompareButton
                ownModel={feedback.model}
                done={message.comparisons ?? []}
                disabled={!!compareDisabled}
                onCompare={(m) => onCompare(message.id, m)}
              />
            ) : null}
          </Feedback>
        ) : (
          <View style={styles.actions}>{actionButtons}</View>
        )
      ) : null}
      <Sheet visible={selectOpen} title="Metni seç" onClose={() => setSelectOpen(false)}>
        <ScrollView style={styles.selectScroll} contentContainerStyle={styles.selectContent}>
          <Text selectable selectionColor={t.selection} style={[styles.selectText, { color: t.body }]}>
            {matematik(plainCopy)}
          </Text>
        </ScrollView>
      </Sheet>
    </View>
  );
}

/** Cevabı hangi modelin yazdığı. Model kaydı olmayan eski cevaplarda gösterilmez. */
function WrittenBy({ model }: { model: string }) {
  const t = useTheme();
  useModels();
  const m = getModel(model);
  return (
    <Text numberOfLines={1} accessibilityLabel={`Yanıtlayan model: ${m.name}`} style={[styles.writtenBy, { color: t.muted }]}>
      {[m.name, m.size].filter(Boolean).join(' · ')}
    </Text>
  );
}

export const MessageBubble = memo(MessageBubbleImpl);

/** Akis sirasinda metnin altinda yumusak sekilde nefes alan kirmizi nokta. */
function StreamingDot({ color }: { color: string }) {
  const reduced = useSystemReducedMotion();
  const v = useSharedValue(1);

  useEffect(() => {
    cancelAnimation(v);
    if (reduced) v.set(0.85);
    else {
      v.set(
        withRepeat(
          withSequence(withTiming(0.28, { duration: 480, easing: easeInOut }), withTiming(1, { duration: 480, easing: easeInOut })),
          -1,
        ),
      );
    }
    return () => cancelAnimation(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  const st = useAnimatedStyle(() => ({
    opacity: v.get(),
    transform: [{ scale: 0.85 + v.get() * 0.15 }],
  }));

  return <Animated.View style={[styles.streamDot, { backgroundColor: color }, st]} accessibilityLabel="Yazıyor" />;
}

const styles = StyleSheet.create({
  userRow: { ...(WEB ? { marginTop: 18 } : null), alignItems: 'flex-end', marginVertical: 8, gap: 6 },
  userBubble: { maxWidth: '84%', borderRadius: 22, borderBottomRightRadius: 8, paddingHorizontal: 17, paddingVertical: 12 },
  userImage: { width: 180, height: 180, borderRadius: 14 },
  userDoc: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '80%' },
  assistantRow: { marginVertical: 10 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  small: { fontSize: 13.5, lineHeight: 19, fontFamily: fonts.sans },
  thinkBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10 },
  thinkText: { marginTop: 8, fontSize: 14, lineHeight: 21, fontFamily: fonts.sans },
  sources: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  sourceChip: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 6 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, marginLeft: -7 },
  iconBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  streamDot: { width: 9, height: 9, borderRadius: 4.5, marginTop: -2, marginBottom: 4 },
  writtenBy: { fontSize: 12.5, fontFamily: fonts.sans, marginTop: 2, marginBottom: 8 },
  selectScroll: { maxHeight: 420 },
  selectContent: { paddingLeft: 14, paddingRight: 20, paddingBottom: 16 },
  selectText: { fontSize: 16.5, lineHeight: 26, fontFamily: fonts.sans },
});
