import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Markdown from 'react-native-markdown-display';
import Animated, { LinearTransition, useAnimatedStyle } from 'react-native-reanimated';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import type { Comparison } from '../db';
import { getModel, MODELS, type ModelId } from '../models';
import { easeOut, fonts, useTheme } from '../theme';
import { BrandMark } from './BrandMark';
import { Feedback } from './Feedback';
import { mdRules, mdStyles } from './mdStyles';
import { parcalaMatematik } from '../metin';
import { MathSvg } from './MathSvg';
import { PressableScale, usePresence } from './Motion';

const COMPARE_LAYOUT = LinearTransition.duration(180).easing(easeOut);

/** Bu cevapla henüz karşılaştırılmamış modeller (hata verenler yeniden denenebilir). */
export function compareTargets(ownModel: string, done: Comparison[]) {
  return MODELS.filter((m) => m.available && m.id !== ownModel && !done.some((c) => c.model === m.id && !c.error));
}

/** Cevabın altındaki küçük düğme: tek dokunuşla sıradaki modele sorar, ok ile başka model seçilir. */
export function CompareButton({
  ownModel,
  done,
  disabled,
  onCompare,
}: {
  ownModel: string;
  done: Comparison[];
  disabled: boolean;
  onCompare: (model: ModelId) => void;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const targets = compareTargets(ownModel, done);
  const { mounted: chipsMounted, progress: chipsProgress } = usePresence(open && !disabled && targets.length > 1, {
    enterDuration: 180,
    exitDuration: 140,
  });
  const chipsStyle = useAnimatedStyle(() => ({
    opacity: chipsProgress.get(),
    transform: [{ translateY: (1 - chipsProgress.get()) * -6 }],
  }));
  if (!targets.length) return null;

  const pick = (id: ModelId) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setOpen(false);
    onCompare(id);
  };

  return (
    <View style={[styles.wrap, disabled && { opacity: 0.45 }]}>
      <View style={[styles.pill, { borderColor: t.border, backgroundColor: t.surface }]}>
        <Pressable
          onPress={() => pick(targets[0].id)}
          disabled={disabled}
          style={({ pressed }) => [styles.main, pressed && { backgroundColor: t.hover }]}
          accessibilityLabel={`Aynı soruyu ${targets[0].name} modeline sor ve karşılaştır`}
        >
          <Ionicons name="git-compare-outline" size={16} color={t.accent} />
          <Text numberOfLines={1} style={[styles.label, { color: t.text }]}>
            {targets[0].name} ile karşılaştır
          </Text>
        </Pressable>
        {targets.length > 1 ? (
          <Pressable
            onPress={() => setOpen((v) => !v)}
            disabled={disabled}
            style={({ pressed }) => [styles.more, { borderColor: t.border }, pressed && { backgroundColor: t.hover }]}
            accessibilityLabel="Karşılaştırılacak modeli seç"
            accessibilityState={{ expanded: open }}
          >
            <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={t.muted} />
          </Pressable>
        ) : null}
      </View>
      {chipsMounted ? (
        <Animated.View pointerEvents={open && !disabled ? 'auto' : 'none'} style={[styles.chips, chipsStyle]}>
          {targets.slice(1).map((m) => (
            <Pressable
              key={m.id}
              onPress={() => pick(m.id)}
              style={({ pressed }) => [styles.chip, { borderColor: t.border, backgroundColor: pressed ? t.hover : 'transparent' }]}
            >
              <Text style={[styles.label, { color: t.text }]}>{m.name}</Text>
            </Pressable>
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}

/** Aynı soruya başka bir modelin verdiği cevap. */
export function ComparisonCard({
  item,
  streaming,
  status,
  prompt,
  onInteracted,
}: {
  item: Comparison;
  streaming: boolean;
  status: string | null;
  prompt: string;
  onInteracted?: () => void;
}) {
  const t = useTheme();
  const [copied, setCopied] = useState(false);
  const [showThinking, setShowThinking] = useState(false);
  const m = getModel(item.model);
  const markdownStyles = useMemo(() => mdStyles(t), [t]);
  const markdownRules = useMemo(() => mdRules(t), [t]);

  const copy = async () => {
    await Clipboard.setStringAsync(item.content);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <Animated.View
      layout={COMPARE_LAYOUT}
      style={[styles.card, { borderColor: t.border, backgroundColor: t.surface }]}
    >
      <ModelLabel model={item.model} />
      {item.thinking ? (
        <Pressable onPress={() => setShowThinking((v) => !v)} style={[styles.thinkBox, { borderColor: t.border }]}>
          <View style={styles.wait}>
            <Ionicons name="bulb-outline" size={14} color={t.muted} />
            <Text style={[styles.label, { color: t.muted }]}>{streaming && !item.content ? 'Düşünüyor…' : 'Düşünme süreci'}</Text>
            <Ionicons name={showThinking ? 'chevron-up' : 'chevron-down'} size={14} color={t.muted} />
          </View>
          {showThinking ? <Text selectable selectionColor={t.selection} style={[styles.thinkText, { color: t.muted }]}>{item.thinking}</Text> : null}
        </Pressable>
      ) : null}
      {streaming && (!item.content || status === 'Düşünüyor') ? (
        <View style={styles.wait}>
          <BrandMark size={20} pulse />
          <Text style={[styles.label, { color: t.muted }]}>{status || 'Yanıt hazırlanıyor'}…</Text>
        </View>
      ) : null}
      {item.content
        ? parcalaMatematik(item.content).map((seg, i) =>
            seg.kind === 'math' ? (
              <MathSvg key={i} tex={seg.tex} display={seg.display} />
            ) : (
              <Markdown
                key={i}
                style={markdownStyles}
                rules={markdownRules}
                onLinkPress={(url) => {
                  WebBrowser.openBrowserAsync(url).catch(() => {});
                  return false;
                }}
              >
                {seg.text}
              </Markdown>
            ),
          )
        : null}
      {item.error ? <Text style={[styles.label, { color: t.danger }]}>{item.error}</Text> : null}
      {!streaming && item.content && !item.error ? (
        <Feedback
          messageId={item.id}
          response={item.content}
          info={{ ask: false, model: m.id, prompt }}
          onInteracted={onInteracted}
          left={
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
          }
        />
      ) : null}
    </Animated.View>
  );
}

export function ModelLabel({ model }: { model: string }) {
  const t = useTheme();
  const m = getModel(model);
  return (
    <Text style={[styles.name, { color: t.accent }]} numberOfLines={1}>
      {m.name}
      <Text style={{ color: t.muted, fontFamily: fonts.sans }}> · {m.size}</Text>
    </Text>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 12, gap: 8 },
  pill: { alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, overflow: 'hidden' },
  main: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: 13, paddingRight: 11, paddingVertical: 8, flexShrink: 1 },
  more: { justifyContent: 'center', paddingLeft: 9, paddingRight: 12, borderLeftWidth: StyleSheet.hairlineWidth },
  label: { fontSize: 13.5, fontFamily: fonts.sans, flexShrink: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 15, marginTop: 14 },
  name: { fontSize: 13.5, lineHeight: 18, fontFamily: fonts.sansSemi, letterSpacing: 0.1, marginBottom: 8 },
  wait: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  iconBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  thinkBox: { borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 8 },
  thinkText: { marginTop: 8, fontSize: 13, lineHeight: 19 },
});
