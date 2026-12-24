import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Keyboard, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { scheduleOnRN } from 'react-native-worklets';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ease, fonts, spring, useTheme } from '../theme';
import { useSystemReducedMotion } from './Motion';

type Props = {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** true: ayrı pencere açmadan ekran içi katmanda açılır (klavye açık kalır, panel klavyenin üstünde durur) */
  inline?: boolean;
};

/** Alttan yaylanarak açılan, aşağı çekilince kapanan sayfa. */
export function Sheet({ visible, title, onClose, children, inline }: Props) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduced = useSystemReducedMotion();
  const [mounted, setMounted] = useState(visible);
  const y = useSharedValue(visible ? 0 : height);
  const fade = useSharedValue(visible ? 1 : 0);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const mountedRef = useRef(mounted);
  mountedRef.current = mounted;
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => {
    clearCloseTimer();
    const finishClose = () => {
      clearCloseTimer();
      if (visibleRef.current || !mountedRef.current) return;
      mountedRef.current = false;
      setMounted(false);
    };

    if (visible) {
      if (!mountedRef.current) {
        mountedRef.current = true;
        setMounted(true);
      }
      if (reduced) {
        y.value = 0;
        fade.value = 1;
      } else {
        y.value = height;
        y.value = withSpring(0, spring);
        fade.value = withTiming(1, { duration: 210, easing: ease });
      }
    } else if (mountedRef.current) {
      if (reduced) {
        fade.value = 0;
        y.value = height;
        finishClose();
      } else {
        fade.value = withTiming(0, { duration: 190, easing: ease });
        y.value = withTiming(Math.max(height * 0.72, 420), { duration: 210, easing: ease }, (done) => {
          if (done) scheduleOnRN(finishClose);
        });
        // Android'de animasyon kapaliysa veya callback atlanirsa sheet ekranda kilitli kalmasin
        closeTimerRef.current = setTimeout(finishClose, 280);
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
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [inline, visible, onClose]);

  const pan = Gesture.Pan()
    .activeOffsetY(8)
    .onChange((e) => {
      y.value = Math.max(0, y.value + e.changeY);
    })
    .onEnd((e) => {
      if (y.value > 120 || e.velocityY > 900) scheduleOnRN(onClose);
      else y.value = withSpring(0, spring);
    });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: fade.value }));

  if (!mounted) return null;

  const body = (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.backdrop }, backdropStyle]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Kapat" />
      </Animated.View>
      <View style={styles.bottom} pointerEvents="box-none">
        <Animated.View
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
                <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Kapat" style={styles.close}>
                  <Ionicons name="close" size={24} color={t.text} />
                </Pressable>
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
  close: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontFamily: fonts.sansSemi },
});
