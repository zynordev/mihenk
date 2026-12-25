import { forwardRef, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { duration, easeOut } from '../theme';

/**
 * Parmak birakildiginda ogenin hangi noktaya kadar akacagini kestirir.
 * emilkowalski/skills animate-expo RECIPES.md (ustel sonumleme formu).
 */
export function project(velocity: number, decelerationRate = 0.998) {
  'worklet';
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Sinir otesine cekildiginde sert duvar yerine artan direnc (rubber-band) uygular.
 * emilkowalski/skills animate-expo RECIPES.md.
 */
export function rubberband(overshoot: number, dimension: number, constant = 0.55) {
  'worklet';
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/**
 * Android'de "Animasyonlari kaldir" ayari uygulama acikken degisebilir.
 * Reanimated baslangic degerini bir kez okudugu icin AccessibilityInfo ile birlestirilir.
 */
export function useSystemReducedMotion() {
  const staticReduced = useReducedMotion();
  const [reduced, setReduced] = useState(staticReduced);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (active) setReduced(staticReduced || v);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => {
      if (active) setReduced(staticReduced || v);
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [staticReduced]);

  return reduced;
}

type PresenceOptions = {
  enterDuration?: number;
  exitDuration?: number;
  enterDelay?: number;
  onExited?: () => void;
};

/**
 * Acilis ve kapanis animasyonlarini kesilebilir (interruptible) ve guvenli sekilde yonetir:
 * - Mevcut progress degerinden devam eder (yeniden tetiklendiginde basa atlamaz).
 * - Kapanirken bileseni cikis animasyonu bitene kadar ekranda tutar; cikis giristen daha kisadir.
 * - Android'de animasyonlar kapaliyken veya completion callback tetiklenmezse
 *   fallback zamanlayici ile gorunurluk ve unmount islemini tamamlar.
 */
export function usePresence(visible: boolean, opts?: PresenceOptions) {
  const enterDuration = opts?.enterDuration ?? duration.enter;
  const exitDuration = opts?.exitDuration ?? duration.exit;
  const enterDelay = opts?.enterDelay ?? 0;
  const reduced = useSystemReducedMotion();

  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(visible ? 1 : 0);

  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const mountedRef = useRef(mounted);
  mountedRef.current = mounted;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onExitedRef = useRef(opts?.onExited);
  onExitedRef.current = opts?.onExited;

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    clearTimer();
    cancelAnimation(progress);

    const finishExit = () => {
      clearTimer();
      if (visibleRef.current || !mountedRef.current) return;
      mountedRef.current = false;
      setMounted(false);
      onExitedRef.current?.();
    };

    if (visible) {
      if (!mountedRef.current) {
        mountedRef.current = true;
        setMounted(true);
      }
      if (reduced) {
        progress.set(1);
      } else {
        const anim = withTiming(1, { duration: enterDuration, easing: easeOut });
        progress.set(enterDelay > 0 ? withDelay(enterDelay, anim) : anim);
        timerRef.current = setTimeout(() => {
          if (visibleRef.current) progress.set(1);
        }, enterDelay + enterDuration + 80);
      }
    } else if (mountedRef.current) {
      if (reduced) {
        progress.set(0);
        finishExit();
      } else {
        progress.set(
          withTiming(0, { duration: exitDuration, easing: easeOut }, (done) => {
            if (done) scheduleOnRN(finishExit);
          }),
        );
        timerRef.current = setTimeout(finishExit, exitDuration + 80);
      }
    }

    return () => {
      clearTimer();
      cancelAnimation(progress);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reduced, enterDuration, exitDuration, enterDelay]);

  return { mounted, progress, reduced };
}

type PressableScaleProps = Omit<PressableProps, 'style' | 'children'> & {
  style?: PressableProps['style'];
  scaleStyle?: StyleProp<ViewStyle>;
  /** Dokunma aninda uygulanacak hafif kuculme orani (0.95-0.98 arasi onerilir). */
  activeScale?: number;
  children: ReactNode | ((state: { pressed: boolean }) => ReactNode);
};

/**
 * Parmak degdigi anda tepki veren hafif olcekli buton sarmalayicisi.
 * emilkowalski/skills press feedback (120ms, ease-out, UI thread).
 * Reduced-motion acikken olcekleme yapmaz, sadece standart pressed gorunumunu korur.
 */
export const PressableScale = forwardRef<ComponentRef<typeof Pressable>, PressableScaleProps>(function PressableScale(
  { activeScale = 0.97, onPressIn, onPressOut, scaleStyle, pressRetentionOffset = 12, disabled, style, children, ...rest },
  ref,
) {
  const reduced = useSystemReducedMotion();
  const scale = useSharedValue(1);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  useEffect(() => {
    if (disabled || reduced) {
      cancelAnimation(scale);
      scale.set(1);
    }
    return () => {
      cancelAnimation(scale);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled, reduced]);

  return (
    <Animated.View style={[scaleStyle, animStyle]}>
      <Pressable
        ref={ref}
        disabled={disabled}
        pressRetentionOffset={pressRetentionOffset}
        style={style}
        onPressIn={(e) => {
          if (!disabled && !reduced) {
            cancelAnimation(scale);
            scale.set(withTiming(activeScale, { duration: duration.press, easing: easeOut }));
          }
          onPressIn?.(e);
        }}
        onPressOut={(e) => {
          if (!reduced) {
            cancelAnimation(scale);
            scale.set(withTiming(1, { duration: duration.press, easing: easeOut }));
          }
          onPressOut?.(e);
        }}
        {...rest}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
});
