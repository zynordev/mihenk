import { useEffect, type ReactNode } from 'react';
import { BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { ease, spring, useTheme } from '../theme';
import { useSystemReducedMotion } from './Motion';

type Props = { open: boolean; onOpenChange: (open: boolean) => void; drawer: ReactNode; children: ReactNode };

/** Soldan açılan, içeriği sağa iten çekmece. Parmakla sürüklenerek de açılıp kapanır. */
export function Drawer({ open, onOpenChange, drawer, children }: Props) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const reduced = useSystemReducedMotion();
  const W = Math.min(width * 0.84, 360);
  const x = useSharedValue(open ? W : 0);
  const start = useSharedValue(0);

  useEffect(() => {
    if (reduced) x.value = open ? W : 0;
    else if (open) x.value = withSpring(W, { ...spring, overshootClamping: true });
    else x.value = withTiming(0, { duration: 220, easing: ease });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, W, reduced]);

  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onOpenChange(false);
      return true;
    });
    return () => sub.remove();
  }, [open, onOpenChange]);

  const pan = Gesture.Pan()
    .activeOffsetX([-14, 14])
    .failOffsetY([-14, 14])
    .onStart(() => {
      start.value = x.value;
    })
    .onChange((e) => {
      x.value = Math.min(W, Math.max(0, start.value + e.translationX));
    })
    .onEnd((e) => {
      const shouldOpen = e.velocityX > 500 || (e.velocityX > -500 && x.value > W / 2);
      x.value = withSpring(shouldOpen ? W : 0, { ...spring, overshootClamping: true, velocity: e.velocityX });
      scheduleOnRN(onOpenChange, shouldOpen);
    });

  const mainStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }],
    borderRadius: interpolate(x.value, [0, W], [0, 22]),
  }));
  const dimStyle = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [0, W], [0, 1]) }));
  const drawerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(x.value, [0, W], [-W * 0.25, 0]) }],
    opacity: interpolate(x.value, [0, W * 0.4, W], [0, 0.8, 1]),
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
