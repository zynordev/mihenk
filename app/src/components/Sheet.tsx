import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Keyboard, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { scheduleOnRN } from 'react-native-worklets';
import Animated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { duration, easeSheet, fonts, springs, useTheme } from '../theme';
import { PressableScale, project, rubberband, useSystemReducedMotion } from './Motion';

type Props = {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** true: ayrı pencere açmadan ekran içi katmanda açılır (klavye açık kalır, panel klavyenin üstünde durur) */
  inline?: boolean;
};

/**
 * Alttan acilan, parmakla asagi cekilince kapanan sayfa.
 * - Surukleme hizi yaya aktarilir, ust sinirda rubber-band direnc uygulanir.
 * - Dugmeyle kapatmada yaylanma (bounce) yoktur; arka plan opakligi y ile birebir baglidir.
 */
export function Sheet({ visible, title, onClose, children, inline }: Props) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduced = useSystemReducedMotion();
  const [mounted, setMounted] = useState(visible);
  const [measuredH, setMeasuredH] = useState(0);
  const travel = Math.max(measuredH || Math.round(height * 0.72), 360);

  const y = useSharedValue(visible ? 0 : travel);
  const context = useSharedValue(0);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const mountedRef = useRef(mounted);
  mountedRef.current = mounted;
  const gestureDismissRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const clearCloseTimer = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const finishClose = useCallback(() => {
    clearCloseTimer();
    gestureDismissRef.current = false;
    if (visibleRef.current || !mountedRef.current) return;
    mountedRef.current = false;
    setMounted(false);
  }, []);
  const emitClose = useCallback(() => onCloseRef.current(), []);
  const emitSnapHaptic = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }, []);

  useEffect(() => {
    clearCloseTimer();

    if (visible) {
      const wasMounted = mountedRef.current;
      gestureDismissRef.current = false;
      if (!wasMounted) {
        mountedRef.current = true;
        setMounted(true);
      }
      cancelAnimation(y);
      if (reduced) {
        y.set(0);
      } else {
        // Kapanma ortasinda yeniden acilirsa basa isinlanmaz; bulundugu yerden devam eder.
        if (!wasMounted) y.set(travel);
        y.set(withTiming(0, { duration: duration.sheetEnter, easing: easeSheet }));
      }
    } else if (mountedRef.current) {
      if (gestureDismissRef.current) {
        closeTimerRef.current = setTimeout(finishClose, duration.sheetExit + 140);
      } else {
        cancelAnimation(y);
        if (reduced) {
          y.set(travel);
          finishClose();
        } else {
          // Dugme/arka plan dokunusuyla kapanista momentum yoktur: sifir bounce ile iner.
          y.set(
            withTiming(travel, { duration: duration.sheetExit, easing: easeSheet }, (done) => {
              if (done) scheduleOnRN(finishClose);
            }),
          );
          // Android'de animasyon kapaliysa veya callback atlanirsa sheet ekranda kilitli kalmasin
          closeTimerRef.current = setTimeout(finishClose, duration.sheetExit + 90);
        }
      }
    }
    return clearCloseTimer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reduced]);

  const [kb, setKb] = useState(Keyboard.isVisible());
  useEffect(() => {
    if (!inline) return;
    const a = Keyboard.addListener('keyboardDidShow', () => setKb(true));
    const b = Keyboard.addListener('keyboardDidHide', () => setKb(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, [inline]);

  useEffect(() => {
    if (!inline || !visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [inline, visible]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-10, 10])
        .onStart(() => {
          cancelAnimation(y);
          context.set(y.get());
        })
        .onUpdate((e) => {
          const next = context.get() + e.translationY;
          y.set(next >= 0 ? next : rubberband(next, Math.max(travel * 0.5, 220)));
        })
        .onEnd((e) => {
          const projected = y.get() + project(e.velocityY);
          if (projected > travel * 0.4) {
            gestureDismissRef.current = true;
            y.set(
              withSpring(travel, { ...springs.dismiss, velocity: e.velocityY }, (done) => {
                if (done) scheduleOnRN(finishClose);
              }),
            );
            scheduleOnRN(emitClose);
          } else {
            y.set(withSpring(0, { ...springs.snap, velocity: e.velocityY }));
            scheduleOnRN(emitSnapHaptic);
          }
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [travel],
  );

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.get(), [0, travel], [1, 0], Extrapolation.CLAMP),
  }));

  if (!mounted) return null;

  const body = (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.backdrop }, backdropStyle]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Kapat" />
      </Animated.View>
      <View style={styles.bottom} pointerEvents="box-none">
        <Animated.View
          onLayout={(e) => {
            const h = Math.round(e.nativeEvent.layout.height);
            if (h > 0 && Math.abs(h - measuredH) > 4) setMeasuredH(h);
          }}
          style={[
            styles.sheet,
            {
              backgroundColor: t.bg,
              paddingBottom: inline && kb ? 10 : insets.bottom + 14,
              borderColor: t.border,
              maxHeight: inline ? '92%' : height * 0.88,
            },
            sheetStyle,
          ]}
        >
          <GestureDetector gesture={pan}>
            <View>
              <View style={[styles.grabber, { backgroundColor: t.border }]} />
              <View style={styles.header}>
                <PressableScale
                  onPress={onClose}
                  hitSlop={10}
                  pressRetentionOffset={16}
                  activeScale={0.95}
                  accessibilityLabel="Kapat"
                  style={({ pressed }) => [styles.close, pressed && { backgroundColor: t.hover }]}
                >
                  <Ionicons name="close" size={24} color={t.text} />
                </PressableScale>
                <Text style={[styles.title, { color: t.text }]}>{title}</Text>
                <View style={styles.close} />
              </View>
            </View>
          </GestureDetector>
          {children}
        </Animated.View>
      </View>
    </>
  );

  if (inline) {
    return (
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        {body}
      </View>
    );
  }
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1 }}>{body}</GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bottom: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
  },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, marginTop: 8 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12 },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontFamily: fonts.sansSemi },
});
