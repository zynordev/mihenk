import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { easeInOut, easeOut, useTheme } from '../theme';
import { useSystemReducedMotion } from './Motion';

const STREAKS = [
  { len: 0.3, off: -0.02 },
  { len: 0.44, off: 0.04 },
  { len: 0.22, off: 0.1 },
];

/** Mihenk işareti: üzerinde sürtme izleri olan bir mihenk taşı. "pulse" açıkken izler sırayla parlar. */
export function BrandMark({ size = 40, pulse = false }: { size?: number; pulse?: boolean }) {
  const t = useTheme();
  const reduced = useSystemReducedMotion();
  const s = useSharedValue(1);

  useEffect(() => {
    cancelAnimation(s);
    if (pulse && !reduced) {
      s.set(
        withRepeat(
          withSequence(withTiming(0.88, { duration: 560, easing: easeInOut }), withTiming(1, { duration: 560, easing: easeInOut })),
          -1,
        ),
      );
    } else {
      s.set(reduced ? 1 : withTiming(1, { duration: 180, easing: easeOut }));
    }
    return () => cancelAnimation(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulse, reduced]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }, { rotate: '-10deg' }] }));

  const w = size;
  const h = size * 0.8;
  const bar = Math.max(2, w * 0.075);
  const gap = w * 0.15;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Mihenk">
      <Animated.View style={[{ width: w, height: h, borderRadius: h * 0.46, backgroundColor: t.text }, styles.center, style]}>
        {STREAKS.map((st, i) => (
          <View
            key={i}
            style={{
              position: 'absolute',
              width: w * st.len,
              height: bar,
              borderRadius: bar / 2,
              backgroundColor: t.accent,
              left: w / 2 + w * st.off - (w * st.len) / 2,
              top: h / 2 + (i - 1) * gap - bar / 2 + h * 0.02,
            }}
          />
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({ center: { alignItems: 'center', justifyContent: 'center' } });
