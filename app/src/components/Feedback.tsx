import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import Animated, { LinearTransition, useAnimatedStyle } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as db from '../db';
import { sendFeedback } from '../api';
import { easeOut, fonts, useTheme } from '../theme';
import { PressableScale, usePresence } from './Motion';

const CARD_LAYOUT = LinearTransition.duration(200).easing(easeOut);

export type FeedbackInfo = {
  /** Bu cevap için "Beğendiniz mi?" kartını göster (eşik karşılandığında tek yanıtta) */
  ask: boolean;
  model: string;
  prompt: string;
};

const REASONS = ['Yanlış bilgi', 'Türkçesi bozuk', 'Soruyu anlamadı', 'Çok uzun', 'Çok kısa'];

type Stage = 'idle' | 'form' | 'thanks' | 'sent' | 'dismissed';
type CardKind = 'ask' | 'form' | 'thanks';

/**
 * Cevap altındaki eylem satırı (Kopyala / Yeniden + 👍👎) ve değerlendirme formu.
 * Puan dokunur dokunmaz gönderilir; ayrıntılar (neden, yorum, soru-cevabı paylaşma) isteğe bağlıdır.
 * Soru ve cevap yalnız kullanıcı anahtarı açarsa gönderilir.
 */
export function Feedback({
  messageId,
  response,
  info,
  left,
  onInteracted,
  children,
}: {
  messageId: string;
  response: string;
  info: FeedbackInfo;
  left: ReactNode;
  /** Kullanıcı puan verdiğinde veya kartı kapattığında (sohbet içi bastırma için) */
  onInteracted?: () => void;
  /** Eylem satırı ile değerlendirme kartı arasında gösterilir (karşılaştırma) */
  children?: ReactNode;
}) {
  const t = useTheme();
  const [rating, setRating] = useState<1 | -1 | null>(null);
  const [stage, setStage] = useState<Stage>('idle');
  const [reasons, setReasons] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [share, setShare] = useState(false);
  const thanksTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fid = `fb-${messageId}`;

  useEffect(() => {
    let active = true;
    db.getSetting(`rating:${messageId}`).then((v) => {
      if (!active) return;
      if (v === '1' || v === '-1') {
        setRating(Number(v) as 1 | -1);
        setStage('sent');
      } else if (v === 'x') setStage('dismissed');
    });
    return () => {
      active = false;
      if (thanksTimerRef.current) clearTimeout(thanksTimerRef.current);
    };
  }, [messageId]);

  const rate = (r: 1 | -1) => {
    Haptics.selectionAsync().catch(() => {});
    setRating(r);
    setStage('form');
    onInteracted?.();
    db.setSetting(`rating:${messageId}`, String(r));
    sendFeedback({ fid, model: info.model, rating: r });
  };

  const submit = () => {
    if (!rating) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    const text = [reasons.join(', '), comment.trim()].filter(Boolean).join(' - ');
    sendFeedback({ fid, model: info.model, rating, comment: text || undefined, share, prompt: share ? info.prompt : undefined, response: share ? response : undefined });
    setStage('thanks');
    if (thanksTimerRef.current) clearTimeout(thanksTimerRef.current);
    thanksTimerRef.current = setTimeout(() => setStage((s) => (s === 'thanks' ? 'sent' : s)), 2500);
  };

  const dismiss = () => {
    setStage('dismissed');
    onInteracted?.();
    db.setSetting(`rating:${messageId}`, 'x');
  };

  const wantCard: CardKind | null =
    info.ask && stage === 'idle' && rating == null
      ? 'ask'
      : stage === 'form' && rating != null
        ? 'form'
        : stage === 'thanks'
          ? 'thanks'
          : null;
  const lastCardRef = useRef<CardKind | null>(wantCard);
  if (wantCard) lastCardRef.current = wantCard;
  const { mounted: cardMounted, progress: cardProgress } = usePresence(wantCard !== null, {
    enterDuration: wantCard === 'ask' ? 240 : 200,
    exitDuration: wantCard === 'ask' ? 180 : 155,
    enterDelay: wantCard === 'ask' ? 280 : 0,
  });
  const cardStyle = useAnimatedStyle(() => ({
    opacity: cardProgress.get(),
    transform: [{ translateY: (1 - cardProgress.get()) * -6 }, { scale: 0.97 + cardProgress.get() * 0.03 }],
  }));
  const shownCard = wantCard ?? lastCardRef.current;

  const Thumb = ({ r }: { r: 1 | -1 }) => {
    const on = rating === r;
    const icon = r === 1 ? (on ? 'thumbs-up' : 'thumbs-up-outline') : on ? 'thumbs-down' : 'thumbs-down-outline';
    return (
      <PressableScale
        onPress={() => rate(r)}
        hitSlop={8}
        activeScale={0.94}
        style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: t.hover }]}
        accessibilityRole="button"
        accessibilityLabel={r === 1 ? 'Beğendim' : 'Beğenmedim'}
        accessibilityState={{ selected: on }}
      >
        <Ionicons name={icon} size={18} color={on ? t.accent : t.muted} />
      </PressableScale>
    );
  };

  return (
    <Animated.View layout={CARD_LAYOUT}>
      <View style={styles.row}>
        {left}
        <View style={{ flex: 1 }} />
        <Thumb r={1} />
        <Thumb r={-1} />
      </View>
      {children}

      {cardMounted && shownCard === 'ask' ? (
        <Animated.View pointerEvents={wantCard === 'ask' ? 'auto' : 'none'} style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }, cardStyle]}>
          <View style={styles.askRow}>
            <Text style={[styles.askText, { color: t.text }]}>Bu cevabı beğendiniz mi?</Text>
            <PressableScale
              onPress={dismiss}
              hitSlop={10}
              activeScale={0.94}
              style={({ pressed }) => [styles.closeBtn, pressed && { backgroundColor: t.hover }]}
              accessibilityRole="button"
              accessibilityLabel="Şimdi değil"
            >
              <Ionicons name="close" size={18} color={t.faint} />
            </PressableScale>
          </View>
          <Text style={[styles.hint, { color: t.muted }]}>Değerlendirmeniz modelleri geliştirmemize yardımcı olur.</Text>
          <View style={styles.bigRow}>
            {([1, -1] as const).map((r) => (
              <PressableScale
                key={r}
                scaleStyle={{ flex: 1 }}
                onPress={() => rate(r)}
                style={({ pressed }) => [styles.big, { borderColor: t.border, backgroundColor: pressed ? t.hover : t.surface2 }]}
              >
                <Ionicons name={r === 1 ? 'thumbs-up-outline' : 'thumbs-down-outline'} size={18} color={t.text} />
                <Text style={[styles.bigText, { color: t.text }]}>{r === 1 ? 'Evet' : 'Hayır'}</Text>
              </PressableScale>
            ))}
          </View>
        </Animated.View>
      ) : null}

      {cardMounted && shownCard === 'form' && rating != null ? (
        <Animated.View pointerEvents={wantCard === 'form' ? 'auto' : 'none'} style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }, cardStyle]}>
          <View style={styles.askRow}>
            <Text style={[styles.askText, { color: t.text }]}>{rating === 1 ? 'Teşekkürler! Eklemek istediğiniz var mı?' : 'Neyi beğenmediniz?'}</Text>
            <PressableScale
              onPress={() => setStage('sent')}
              hitSlop={10}
              activeScale={0.94}
              style={({ pressed }) => [styles.closeBtn, pressed && { backgroundColor: t.hover }]}
              accessibilityRole="button"
              accessibilityLabel="Kapat"
            >
              <Ionicons name="close" size={18} color={t.faint} />
            </PressableScale>
          </View>
          {rating === -1 ? (
            <View style={styles.chips}>
              {REASONS.map((r) => {
                const on = reasons.includes(r);
                return (
                  <Pressable
                    key={r}
                    onPress={() => setReasons((x) => (on ? x.filter((y) => y !== r) : [...x, r]))}
                    style={[styles.chip, { borderColor: on ? t.accent : t.border, backgroundColor: on ? t.accentSoft : 'transparent' }]}
                  >
                    <Text style={[styles.chipText, { color: on ? t.accent : t.text }]}>{r}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <TextInput
            value={comment}
            onChangeText={setComment}
            placeholder="Yorumunuz (isteğe bağlı)"
            placeholderTextColor={t.faint}
            multiline
            maxLength={500}
            cursorColor={t.accent}
            style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.bg }]}
          />
          <Pressable onPress={() => setShare((s) => !s)} style={styles.shareRow} accessibilityRole="switch" accessibilityState={{ checked: share }}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.shareText, { color: t.text }]}>Soru ve cevabı da gönder</Text>
              <Text style={[styles.hint, { color: t.muted, marginTop: 1 }]}>
                İsteğe bağlı. Kişisel bilgi içeriyorsa açmayın; yalnız modelleri geliştirmek için okunur.
              </Text>
            </View>
            <Switch value={share} onValueChange={setShare} trackColor={{ true: t.accent, false: t.surface2 }} thumbColor="#fff" />
          </Pressable>
          <PressableScale
            scaleStyle={{ alignSelf: 'flex-end' }}
            onPress={submit}
            style={({ pressed }) => [styles.send, { backgroundColor: pressed ? t.accentPressed : t.accent }]}
          >
            <Text style={[styles.sendText, { color: t.accentText }]}>Gönder</Text>
          </PressableScale>
        </Animated.View>
      ) : null}

      {cardMounted && shownCard === 'thanks' ? (
        <Animated.View pointerEvents="none" style={[styles.thanks, cardStyle]}>
          <Ionicons name="checkmark-circle" size={17} color={t.accent} />
          <Text style={[styles.hint, { color: t.muted, marginTop: 0 }]}>Teşekkürler, değerlendirmeniz iletildi.</Text>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  thanks: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, marginHorizontal: -7 },
  iconBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  closeBtn: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 14, marginTop: 12, gap: 10 },
  askRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  askText: { flex: 1, fontSize: 15.5, fontFamily: fonts.sansSemi },
  hint: { fontSize: 13, fontFamily: fonts.sans, lineHeight: 18, marginTop: -6 },
  bigRow: { flexDirection: 'row', gap: 10 },
  big: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 11, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth },
  bigText: { fontSize: 15, fontFamily: fonts.sansMedium },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { fontSize: 14, fontFamily: fonts.sans },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, minHeight: 44, maxHeight: 110, fontSize: 15, fontFamily: fonts.sans, textAlignVertical: 'top' },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  shareText: { fontSize: 15, fontFamily: fonts.sansMedium },
  send: { paddingHorizontal: 22, paddingVertical: 10, borderRadius: 999 },
  sendText: { fontSize: 15, fontFamily: fonts.sansSemi },
});
