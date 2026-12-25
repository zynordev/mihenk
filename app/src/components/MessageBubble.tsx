import { memo, useState } from 'react';
import { Platform, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Markdown from 'react-native-markdown-display';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import type { Message } from '../db';
import Animated, { FadeIn, FadeInDown, LinearTransition } from 'react-native-reanimated';
import { BrandMark } from './BrandMark';
import { Feedback, type FeedbackInfo } from './Feedback';
import { mdStyles } from './mdStyles';
import { CompareButton, ComparisonCard, ModelLabel } from './Compare';
import { getModel, useModels, type ModelId } from '../models';
import { PdfCard, usePdfViewer } from './PdfCard';
import { splitPdf } from '../pdf';
import { Grafik } from './Grafik';
import { Cizim } from './Cizim';
import { cizimMi } from '../cizim';
import { matematik } from '../metin';
import { Gorseller, gorselAyir } from './Gorseller';
import { ease, fonts, useTheme } from '../theme';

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
  /** Verilirse cevabın altında "… ile karşılaştır" düğmesi çıkar */
  onCompare?: (messageId: string, model: ModelId) => void;
  compareDisabled?: boolean;
  /** Yanıtın sorusu (PDF başlığı için) */
  question?: string;
  /** Şu an yazılan karşılaştırma cevabının kimliği */
  compareBusyId?: string | null;
};

function MessageBubbleImpl({ message, streaming, status, onRetry, feedback, onCompare, compareDisabled, compareBusyId, question }: Props) {
  const t = useTheme();
  const [showThinking, setShowThinking] = useState(false);
  const [copied, setCopied] = useState(false);

  const ayrik = gorselAyir(message.role === 'assistant' ? message.content : '');
  const { text, doc, writing } = splitPdf(ayrik.metin);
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
    await Clipboard.setStringAsync((message.role === 'assistant' ? cizimsiz(ayrik.metin) : message.content).replace(/<\/?pdf>\s*/gi, '').trim());
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const actionButtons = (
    <>
      <Pressable onPress={copy} hitSlop={8} style={styles.inline} accessibilityLabel="Kopyala">
        <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={16} color={t.muted} />
        {WEB ? null : <Text style={[styles.small, { color: t.muted }]}>{copied ? 'Kopyalandı' : 'Kopyala'}</Text>}
      </Pressable>
      {!doc && message.role === 'assistant' ? (
        <Pressable onPress={pdfView.show} hitSlop={8} style={styles.inline} accessibilityLabel="PDF olarak görüntüle">
          <Ionicons name="document-text-outline" size={16} color={t.muted} />
          {WEB ? null : <Text style={[styles.small, { color: t.muted }]}>PDF</Text>}
        </Pressable>
      ) : null}
      {onRetry ? (
        <Pressable onPress={() => onRetry(message.id)} hitSlop={8} style={styles.inline} accessibilityLabel="Yeniden oluştur">
          <Ionicons name="refresh" size={16} color={t.muted} />
          {WEB ? null : <Text style={[styles.small, { color: t.muted }]}>Yeniden</Text>}
        </Pressable>
      ) : null}
    </>
  );

  if (message.role === 'user') {
    return (
      <Animated.View entering={FadeInDown.duration(240).easing(ease)} style={styles.userRow}>
        {message.imageUri ? <Image source={{ uri: message.imageUri }} style={styles.userImage} /> : null}
        {message.docName ? (
          <View style={styles.userDoc}>
            <Ionicons name="document-text-outline" size={14} color={t.muted} />
            <Text numberOfLines={1} style={{ color: t.muted, fontSize: 13, fontFamily: fonts.sans, flexShrink: 1 }}>
              {message.docName}
            </Text>
          </View>
        ) : null}
        <Pressable onLongPress={copy} style={[styles.userBubble, { backgroundColor: t.userBubble }]}>
          <Text selectable style={{ color: t.userText, fontSize: 16.5, lineHeight: 24, fontFamily: fonts.sans }}>
            {message.content}
          </Text>
        </Pressable>
      </Animated.View>
    );
  }

  return (
    <Animated.View entering={FadeIn.duration(220)} layout={LinearTransition.duration(180).easing(ease)} style={styles.assistantRow}>
      {message.thinking ? (
        <Pressable onPress={() => setShowThinking((v) => !v)} style={[styles.thinkBox, { borderColor: t.border }]}>
          <View style={styles.inline}>
            <Ionicons name="bulb-outline" size={14} color={t.muted} />
            <Text style={[styles.small, { color: t.muted }]}>{streaming && !message.content ? 'Düşünüyor…' : 'Düşünme süreci'}</Text>
            <Ionicons name={showThinking ? 'chevron-up' : 'chevron-down'} size={14} color={t.muted} />
          </View>
          {showThinking ? <Text style={[styles.thinkText, { color: t.muted }]}>{message.thinking}</Text> : null}
        </Pressable>
      ) : null}

      {streaming && (!message.content || status === 'Düşünüyor') ? (
        <Animated.View entering={FadeIn.duration(200)} style={[styles.inline, { paddingVertical: 6 }]}>
          <BrandMark size={22} pulse />
          <Text style={[styles.small, { color: t.muted }]}>{status || 'Yanıt hazırlanıyor'}…</Text>
        </Animated.View>
      ) : null}

      {message.comparisons?.length && feedback ? <ModelLabel model={feedback.model} /> : null}
      {text ? (
        parcala(text).map((p, i) =>
          p.grafik != null ? (
            <Grafik key={i} json={p.grafik} bitti={!streaming || p.kapali} />
          ) : p.cizim != null ? (
            <Cizim key={i} json={p.cizim} bitti={!streaming || p.kapali} />
          ) : (
            <Markdown key={i} style={mdStyles(t)} onLinkPress={openLink}>
              {matematik(p.metin)}
            </Markdown>
          ),
        )
      ) : null}
      {streaming && writing ? (
        <View style={[styles.inline, { paddingVertical: 6 }]}>
          <BrandMark size={22} pulse />
          <Text style={[styles.small, { color: t.muted }]}>PDF yazılıyor…</Text>
        </View>
      ) : null}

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
          <Feedback messageId={message.id} response={message.content} info={feedback} left={actionButtons}>
            {message.comparisons?.map((c) => (
              <ComparisonCard key={c.id} item={c} streaming={c.id === compareBusyId} status={status ?? null} prompt={feedback.prompt} />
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
    </Animated.View>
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

const styles = StyleSheet.create({
  userRow: { ...(WEB ? { marginTop: 18 } : null), alignItems: 'flex-end', marginVertical: 6, gap: 6 },
  userBubble: { maxWidth: '85%', borderRadius: 22, borderBottomRightRadius: 8, paddingHorizontal: 16, paddingVertical: 11 },
  userImage: { width: 180, height: 180, borderRadius: 14 },
  userDoc: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '80%' },
  assistantRow: { marginVertical: 8 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  small: { fontSize: 13.5, fontFamily: fonts.sans },
  thinkBox: { borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 8 },
  thinkText: { marginTop: 8, fontSize: 13, lineHeight: 19 },
  sources: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  sourceChip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, padding: 10, marginTop: 4 },
  actions: { flexDirection: 'row', gap: 18, marginTop: 2 },
  writtenBy: { fontSize: 12.5, fontFamily: fonts.sans, marginTop: 2, marginBottom: 8 },
});
