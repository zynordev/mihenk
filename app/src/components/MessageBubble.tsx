import { useEffect, memo, useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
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
import type { ModelId } from '../models';
import { easeInOut, fonts, useTheme } from '../theme';

type Props = {
  message: Message;
  streaming?: boolean;
  status?: string | null;
  onRetry?: () => void;
  /** Yalnız tamamlanmış asistan cevaplarında: değerlendirme */
  feedback?: FeedbackInfo;
  onFeedbackInteracted?: () => void;
  /** Verilirse cevabın altında "… ile karşılaştır" düğmesi çıkar */
  onCompare?: (messageId: string, model: ModelId) => void;
  compareDisabled?: boolean;
  /** Şu an yazılan karşılaştırma cevabının kimliği */
  compareBusyId?: string | null;
};

function MessageBubbleImpl({ message, streaming, status, onRetry, feedback, onFeedbackInteracted, onCompare, compareDisabled, compareBusyId }: Props) {
  const t = useTheme();
  const [showThinking, setShowThinking] = useState(false);
  const [copied, setCopied] = useState(false);
  const markdownStyles = useMemo(() => mdStyles(t), [t]);
  const markdownRules = useMemo(() => mdRules(t), [t]);

  const openLink = (url: string) => {
    WebBrowser.openBrowserAsync(url).catch(() => {});
    return false;
  };

  const copy = async () => {
    await Clipboard.setStringAsync(message.content);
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
      {onRetry ? (
        <PressableScale
          onPress={onRetry}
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
          {showThinking ? <Text style={[styles.thinkText, { color: t.muted }]}>{message.thinking}</Text> : null}
        </Pressable>
      ) : null}

      {streaming && (!message.content || status === 'Düşünüyor') ? (
        <View style={[styles.inline, { paddingVertical: 6 }]}>
          <BrandMark size={22} pulse />
          <Text style={[styles.small, { color: t.muted }]}>{status || 'Yanıt hazırlanıyor'}…</Text>
        </View>
      ) : null}

      {message.comparisons?.length && feedback ? <ModelLabel model={feedback.model} /> : null}
      {message.content ? (
        <Markdown style={markdownStyles} rules={markdownRules} onLinkPress={openLink}>
          {message.content}
        </Markdown>
      ) : null}
      {streaming && message.content ? <StreamingDot color={t.accent} /> : null}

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

      {message.error ? (
        <View style={[styles.errorBox, { borderColor: t.danger }]}>
          <Text style={{ color: t.danger, flex: 1 }}>{message.error}</Text>
          {onRetry ? (
            <Pressable onPress={onRetry} hitSlop={8} accessibilityLabel="Tekrar dene">
              <Ionicons name="refresh" size={20} color={t.danger} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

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
    </View>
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
  userRow: { alignItems: 'flex-end', marginVertical: 8, gap: 6 },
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
});
