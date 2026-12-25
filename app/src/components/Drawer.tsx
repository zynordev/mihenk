import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { duration, easeSheet, springs, useTheme } from '../theme';
import { project, rubberband, useSystemReducedMotion } from './Motion';

type Props = { open: boolean; onOpenChange: (open: boolean) => void; drawer: ReactNode; children: ReactNode };

/**
 * Soldan acilan, icerigi saga iten cekmece.
 * Surukleme birakildiginda hiz yaya aktarilir; dugmeyle acma/kapama sifir bounce ile easeSheet kullanir.
 */
export function Drawer({ open, onOpenChange, drawer, children }: Props) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const reduced = useSystemReducedMotion();
  const W = Math.min(width * 0.84, 360);
  const x = useSharedValue(open ? W : 0);
  const start = useSharedValue(0);
  const gestureDrivenRef = useRef(false);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const emitOpenChange = useCallback((v: boolean) => onOpenChangeRef.current(v), []);

  useEffect(() => {
    if (gestureDrivenRef.current) {
      gestureDrivenRef.current = false;
      return;
    }
    cancelAnimation(x);
    if (reduced) x.set(open ? W : 0);
    else {
      x.set(
        withTiming(open ? W : 0, {
          duration: open ? duration.sheetEnter : duration.sheetExit,
          easing: easeSheet,
        }),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, W, reduced]);

  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onOpenChangeRef.current(false);
      return true;
    });
    return () => sub.remove();
  }, [open]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-14, 14])
        .failOffsetY([-14, 14])
        .onStart(() => {
          cancelAnimation(x);
          start.set(x.get());
        })
        .onUpdate((e) => {
          const next = start.get() + e.translationX;
          if (next < 0) x.set(0);
          else if (next > W) x.set(W + rubberband(next - W, 120));
          else x.set(next);
        })
        .onEnd((e) => {
          const projected = x.get() + project(e.velocityX);
          const shouldOpen = projected > W / 2;
          gestureDrivenRef.current = true;
          x.set(withSpring(shouldOpen ? W : 0, { ...springs.sheet, velocity: e.velocityX }));
          scheduleOnRN(emitOpenChange, shouldOpen);
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [W],
  );

  const mainStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }],
    borderRadius: interpolate(x.get(), [0, W], [0, 22], Extrapolation.CLAMP),
  }));
  const dimStyle = useAnimatedStyle(() => ({ opacity: interpolate(x.get(), [0, W], [0, 1], Extrapolation.CLAMP) }));
  const drawerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(x.get(), [0, W], [-W * 0.25, 0], Extrapolation.CLAMP) }],
    opacity: interpolate(x.get(), [0, W * 0.4, W], [0, 0.8, 1], Extrapolation.CLAMP),
  }));

  return (
    <View style={[styles.root, { backgroundColor: t.side }]}>
      <Animated.View style={[styles.drawer, { width: W }, drawerStyle]}>{drawer}</Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.main, { backgroundColor: t.bg }, mainStyle]}>
          {children}
          <Animated.View
            pointerEvents={open ? 'auto' : 'none'}
            style={[StyleSheet.absoluteFill, { backgroundColor: t.backdrop }, dimStyle]}
          >
            <Pressable style={{ flex: 1 }} onPress={() => onOpenChange(false)} accessibilityLabel="Çekmeceyi kapat" />
          </Animated.View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  drawer: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  main: { flex: 1, overflow: 'hidden' },
});
